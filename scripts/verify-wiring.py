"""Independent finite and numerical checks for Fabric1 wiring.
Run with python3 -B scripts/verify-wiring.py from the repository root.
Only Python's standard library and the installed project dependencies are needed.
"""
from itertools import combinations, permutations, product
import json
from math import exp, isclose
from random import Random
from subprocess import run

RNG = Random(28413)
BRIDGE = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {space}=j("./src/domain/studio/wiring/space");
const {forcing,explain}=j("./src/domain/studio/wiring/explain");
for (const [table,share,at] of JSON.parse(readFileSync(0,"utf8"))){
  const s=space(table,share);
  const first=s.total?s.layout(at):null;
  const last=s.total?s.layout(s.total-1):null;
  console.log(JSON.stringify({total:s.total,support:s.support,shortage:s.shortage,first,last,
    index:first?s.rank(first):null,fix:first?forcing(table,share,first):null}));
}
const {assemble}=j("./src/domain/studio/assemble");
const {coolingYard}=j("./src/domain/studio/examples/cooling-yard");
const {starting,certify}=j("./src/domain/studio/wiring/record");
const {prepare}=j("./src/domain/studio/wiring/compile");
const {evaluate}=j("./src/domain/studio/evaluate");
const a=assemble(coolingYard()),request=starting(a);
const p=await certify(a,request);
console.log(JSON.stringify({p,why:explain(p,22)}));
const plan=prepare(a,request);
for(const rank of [-1,...Array.from({length:36},(_,i)=>i)]){
  const b=rank===-1?a:plan.build(rank);
  for(const settings of [{},...request.loads])for(const fine of [false,true]){
    const run=evaluate(b,settings,fine).run.series;
    console.log(JSON.stringify(["north","east","west"].map(k=>run[k+".mass.heat"])));
  }
}
"""

def enumerate_layouts(matrix, shared):
    options = [[i for i, on in enumerate(row) if on] for row in matrix]
    return [a for a in product(*options)
            if all(b or a.count(j) <= 1 for j, b in enumerate(shared))]


def finite():
    studies, answers = [], []
    for size in range(4096):
        if size < 512:
            n = m = 3
            table = [[bool(size & (1 << (3*i+j))) for j in range(3)] for i in range(3)]
            share = [False]*3
        else:
            n, m = RNG.randint(1, 6), RNG.randint(1, 6)
            density = RNG.uniform(.14, .85)
            table = [[RNG.random() < density for _ in range(n)] for _ in range(m)]
            share = [RNG.random() < .22 for _ in range(n)]
        legal = enumerate_layouts(table, share)
        at = RNG.randrange(len(legal)) if legal else 0
        studies.append((table, share, at))
        answers.append(legal)
    return studies, answers


def min_sets(n, sets):
    for k in range(n+1):
        solutions = [s for s in combinations(range(n), k) if all(set(s) & options for options in sets)]
        if solutions:
            return {"pick": list(min(solutions, key=lambda s: sum(2**i for i in s))),
                    "count": len(solutions), "required": sorted(set.intersection(*map(set, solutions)))}
    raise AssertionError("No obstruction covered")


def compare(lines, studies, answers):
    viable = 0
    for (table, share, at), legal in zip(studies, answers):
        row = next(lines)
        m, n = len(table), len(share)
        assert row["total"] == len(legal)
        support = [[0]*n for _ in range(m)]
        for a in legal:
            for i, j in enumerate(a):
                support[i][j] += 1
        assert row["support"] == support
        if legal:
            viable += 1
            assert not row["shortage"]
            assert row["first"] == list(legal[at]) and row["last"] == list(legal[-1]) and row["index"] == at
            changes = {frozenset(i for i in range(m) if a[i] != legal[at][i]) for a in legal if a != legal[at]}
            assert row["fix"] == min_sets(m, changes)
        else:
            issue = row["shortage"]
            selected = issue["targets"]
            neighborhood = [j for j in range(n) if any(table[i][j] for i in selected)]
            assert issue["sources"] == neighborhood
            assert not any(share[j] for j in neighborhood)
            assert len(selected) - len(neighborhood) == issue["missing"] > 0
            for k in range(1, len(selected)):
                for subset in combinations(table, k):
                    assert enumerate_layouts(subset, share)
    return {"problems": len(studies), "possible": viable,
            "blocked": len(studies)-viable, "layouts": sum(map(len, answers))}


GAINS = (1.5, 4.5, 2.5)
LOADS = [(35, 14, 9), (42, 14, 9), (35, 24, 9), (35, 14, 14)]


def integrate(mapping, watts, steps):
    h = 3 / steps

    def rhs(temp):
        return [w - max(0., temp[j] * g) for (j, g), w in zip(mapping, watts)]

    def add(v, w, scale):
        return [x + scale*y for x, y in zip(v, w)]

    points = [[0.]*3]
    for _ in range(steps):
        v = points[-1]
        a = rhs(v)
        b = rhs(add(v, a, h/2))
        c = rhs(add(v, b, h/2))
        d = rhs(add(v, c, h))
        points.append(add(v, [k1 + 2*k2 + 2*k3 + k4 for k1, k2, k3, k4 in zip(a, b, c, d)], h/6))
    return list(zip(*points))


def thermal(lines):
    info = next(lines)
    proof = info["p"]
    layouts = list(product(permutations(range(3)), repeat=2))
    by_rank = {c["rank"]: c for c in proof["candidates"] + [proof["original"]]}
    accepted, defects = [], []
    n = points = exact = 0
    error = convergence = 0.
    for rank in range(-1, 36):
        candidate = by_rank[rank]
        if rank < 0:
            mapping = [(i, 0.) for i in range(3)]
        else:
            commands, sensors = layouts[rank]
            mapping = [(sensors[i], GAINS[i]) for i in commands]
            assert candidate["assignment"] == [i+3 for i in commands]+list(sensors)
        worst = -1.
        failed = set()
        for case, watts in enumerate(LOADS):
            trial = candidate["runs"][case]
            previous = None
            for name, steps in (("normal", 60), ("fine", 120)):
                simulated = next(lines)
                n += 1
                temp = integrate(mapping, watts, steps)
                row = trial[name]
                maximum = max(map(max, temp))
                assert isclose(row["value"], maximum, rel_tol=1.e-11)
                worst = max(worst, maximum)
                misses = sum(max(x) > 10 for x in temp) + int(maximum > 10)
                negative = sum(min(x) < -1.e-9 for x in temp)
                assert row["negative"] == negative and row["tests"] == 4 and row["misses"] == misses
                assert not row["warnings"] and not row["capacity"]
                assert row["pass"] == (not negative and not misses)
                if negative or misses:
                    failed.add(case)
                analytic = 0.
                for i, (j, gain) in enumerate(mapping):
                    assert len(simulated[i]) == len(temp[i])
                    for tick, value in enumerate(temp[i]):
                        points += 1
                        diff = abs(simulated[i][tick] - value)
                        error = max(error, diff)
                        assert diff < 1.e-9
                        if j == i:
                            t = tick*3/steps
                            expected = watts[i]*((1-exp(-gain*t))/gain if gain else t)
                            exact += 1
                            analytic = max(analytic, abs(expected - value))
                if previous and previous > 1.e-11:
                    convergence = max(convergence, analytic/previous)
                    assert analytic/previous < .08
                previous = analytic
        assert isclose(candidate["objective"], worst, rel_tol=1.e-11)
        assert candidate["status"] == ("miss" if failed else "pass")
        if rank < 0:
            continue
        if failed:
            defects.append(failed)
        else:
            accepted.append(rank)
    assert next(lines, None) is None
    assert accepted == [22] and proof["summary"]["best"] == 22
    assert info["why"]["evidence"] == min_sets(4, defects)
    return {"simulations": n, "measurements": points, "max_error": error,
            "analytic": exact, "max_half_step_ratio": convergence, "passing": accepted,
            "minimum_cases": info["why"]["evidence"]["pick"], "study": proof["expected"]}


def main():
    inputs, answers = finite()
    out = run(["node", "--input-type=module", "-e", BRIDGE], input=json.dumps(inputs),
              check=True, capture_output=True, text=True, timeout=180)
    lines = map(json.loads, out.stdout.splitlines())
    result = compare(lines, inputs, answers)
    result.update(thermal(lines))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
