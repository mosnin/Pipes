"""Cross-check static composition with exact arithmetic outside Fabric1.

From the repository root run python3 -B scripts/verify-port-contracts.py.
The hand-derived input polygon and transfer equations do not use a solver.
Supports are checked by substitution and nonnegative linear combination.
This tests the implementation. It is not a proof about physical equipment.
"""
from fractions import Fraction as F
from itertools import combinations, product
from random import Random
from subprocess import Popen, PIPE
from collections import Counter
import json

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {powertrain}=j("./src/domain/studio/examples/powertrain");
const {certify}=j("./src/domain/studio/contracts/proof");
const {preview}=j("./src/domain/studio/contracts/change");
for(const [i,[la,ha,lb,hb,r,s,budget,u,v,limit]] of JSON.parse(readFileSync(0,"utf8")).entries()){
  const b=powertrain(),p=b.definitions[0].portContract;
  Object.assign(p.ranges,{a:[la,ha],b:[lb,hb],shaft:[0,160],heat:[0,50]});
  p.requires=[{name:"Shared supply",terms:{a:r,b:s},max:budget}];
  p.provides=[{name:"Balance",terms:{shaft:u,heat:v},max:limit}];
  const a=assemble(b),base=await certify(a);
  const edit=base.proposals[0]?{expected:base.expected,refine:12}:undefined;
  const next=edit?(await preview(a,edit)):undefined;
  const slim=x=>({status:x.status,counts:x.counts,
    rows:x.checks.filter(c=>!c.scope||i%16===0),
    proposal:x.proposals[0],nodes:x.nodes.filter(n=>n.definition==="drive").map(n=>n.response)});
  console.log(JSON.stringify([i,slim(base),next?slim(next.proof):null,next?.track]));
}
"""


def run(cases):
    p = Popen(["node", "--input-type=module", "-e", RUN], stdin=PIPE, stdout=PIPE, text=True)
    try:
        p.stdin.write(json.dumps(cases))
        p.stdin.close()
        for line in p.stdout:
            yield json.loads(line)
        assert p.wait() == 0
    finally:
        if p.poll() is None:
            p.terminate()
            p.wait()


def vertices(case):
    la, ha, lb, hb, r, s, budget, *_ = case
    rows = [(-1, 0, -la), (1, 0, ha), (0, -1, -lb), (0, 1, hb), (r, s, budget)]
    points = set()
    for (a, b, c), (d, e, f) in combinations(rows, 2):
        det = a * e - b * d
        if det:
            x, y = F(c * e - b * f, det), F(a * f - c * d, det)
            if all(j * x + k * y <= n for j, k, n in rows):
                points.add((x, y))
    return points


def evaluate(form, point):
    return sum((F(v) * (point[k] if k else 1) for k, v in form.items()), F(0))


def assert_bound(row, bound, totals):
    point = {k: F(v) for k, v in bound["point"].items()}
    value = F(bound["value"])
    obj = bound["objective"]
    assert evaluate(obj, point) == value
    assert F(row["rule"]["max"]) - value == F(bound["margin"])
    total = F(obj.get("", "0"))
    coefficients = Counter()
    for t in bound["support"]:
        w = F(t["weight"])
        assert w > 0
        assert evaluate(t["terms"], point) == F(t["max"])
        for key, v in t["terms"].items():
            if key:
                coefficients[key] += w * F(v)
        total += w * (F(t["max"]) - F(t["terms"].get("", "0")))
        totals["constraints"] += 1
    assert total == value
    for key in (set(obj) | set(coefficients)) - {""}:
        assert F(obj.get(key, 0)) == coefficients[key]
    totals["bounds"] += 1
    return point


def references(case):
    _, _, _, _, _, _, _, u, v, limit = case
    inputs = vertices(case)
    # Inside the drives: 4/5 × 19/20 and 1/5 + 4/5 × 1/20.
    actual = F(19, 25) * u + F(6, 25) * v
    # Public outputs vary independently at fixed feeds before refinement.
    abstract = F(4, 5) * max(0, u) + F(1, 4) * max(0, v)
    local = max(actual * (x + y) for x, y in inputs)
    port = max(abstract * (x + y) for x, y in inputs)
    status = "violation" if local > F(limit) else "gap" if port > F(limit) else "verified"
    return status, port, local, actual

def verify(case, report, totals, repaired=False):
    la, ha, lb, hb, r, s, budget, u, v, limit = case
    status, port, local, actual = references(case)
    if repaired:
        status, port = "verified", local
    assert report["status"] == status, (case, status, report["status"])
    assert sum(report["counts"].values()) >= (55 if repaired else 53)
    assert len(report["nodes"]) == 2
    for response in report["nodes"]:
        assert response == {"shaft": {"supply": "19/25"}, "heat": {"supply": "6/25"}}
    for row in report["rows"]:
        for side in ("boundary", "installed", "local"):
            point = assert_bound(row, row[side], totals)
            if row["scope"] == "" or side == "installed":
                a, b = point["a"], point["b"]
                assert la <= a <= ha and lb <= b <= hb and r * a + s * b <= budget
                for prefix, feed in (("north.", a), ("south.", b)):
                    if prefix + "shaft" in point:
                        shaft, heat = point[prefix + "shaft"], point[prefix + "heat"]
                        assert 0 <= shaft <= F(4, 5) * feed and 0 <= heat <= F(1, 4) * feed
                        if repaired:
                            assert shaft * u + heat * v <= actual * feed
    row = next(x for x in report["rows"] if x["rule"]["name"] == "Balance")
    assert row["status"] == status and F(row["boundary"]["value"]) == port
    assert F(row["installed"]["value"]) == F(row["local"]["value"]) == local
    if status == "gap":
        diff = row["difference"]
        actual_here = actual * sum(F(x) for x in diff["inputs"].values())
        assert F(diff["direct"]) == actual_here
        assert sum(F(p["amount"]) for p in diff["parts"]) == port - actual_here
        assert all(F(p["seen"]) - F(p["fit"]) == F(p["amount"]) for p in diff["parts"])
        q = report["proposal"]
        assert q["definition"] == "drive" and q["copies"] == 2 and F(q["excludes"]) > 0
        terms = {k: F(x) for k, x in q["clause"]["terms"].items()}
        assert F(q["clause"]["max"]) == 0
        assert terms["shaft"] == u and terms["heat"] == v and terms.get("supply", 0) == -actual
        totals["contributions"] += len(diff["parts"])
    else:
        assert "proposal" not in report


def cases():
    rng = Random(5801)
    weights = [x for x in range(-4, 5) if x]
    for u, v in product(weights, weights):
        for i in range(8):
            la, lb = rng.randrange(0, 28), rng.randrange(0, 28)
            ha, hb = rng.randrange(31, 101), rng.randrange(31, 101)
            r, s = rng.randrange(1, 9), rng.randrange(1, 9)
            budget = rng.randrange(la * r + lb * s + 1, ha * r + hb * s)
            head = [la, ha, lb, hb, r, s, budget, u, v]
            _, port, peak, _ = references([*head, 0])
            limit = (peak, port, peak - F(1, 101), (peak + port) / 2)[i % 4]
            yield [*head, str(limit)]


def main():
    all_cases = list(cases())
    totals = Counter()
    for i, base, next_report, trace in run(all_cases):
        assert i == totals["cases"]
        case = all_cases[i]
        verify(case, base, totals)
        totals[base["status"]] += 1
        totals["cases"] += 1
        if base["status"] == "gap":
            verify(case, next_report, totals, True)
            assert trace["stop"] == "verified" and 0 < len(trace["steps"]) <= trace["limit"]
            identity = trace["start"]
            n = 53
            for step in trace["steps"]:
                assert step["source"] == identity
                assert F(step["before"]) >= F(step["after"]) and F(step["excludes"]) > 0
                identity = step["target"]
                assert step["copies"] == 2
                n += step["copies"]
                assert n == step["total"] == sum(step["counts"].values())
                totals["rules"] += 1
            assert identity == trace["finish"] and n == next_report["counts"]["verified"]
            totals["refinements"] += 1
        else:
            assert next_report is None
    assert totals["cases"] == len(all_cases)
    print(json.dumps(totals, sort_keys=True))


if __name__ == "__main__":
    main()
