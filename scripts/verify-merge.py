"""Independently check Fabric1's three-source review.

Use Python 3.10+ and Node 22+ with the project's packages. This tests
decision logic, ordering, event-language exploration and sampled
comparisons. Generation is deterministic. The system simulator supplies
the raw numerical series, not the comparison results used as the oracle.
"""
from collections import Counter
from heapq import heappop, heappush
from itertools import combinations, permutations, product
import json
from random import Random
from subprocess import check_output

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {compareLanguage}=j("./src/domain/studio/merge/language");
const {combinedOrder}=j("./src/domain/studio/merge/order");
const {relation}=j("./src/domain/studio/merge/samples");
const {scan}=j("./src/domain/studio/merge/review");
const {reviewDrafts}=j("./src/domain/studio/merge/sample");
const {assemble}=j("./src/domain/studio/assemble");
const {example}=j("./src/domain/studio/examples");
const {evaluate}=j("./src/domain/studio/evaluate");
const {cases,orders,values}=JSON.parse(readFileSync(0,"utf8"));
function convert(net){
  if(!net)return {};
  const states=net.terminal.map(terminal=>({terminal}));
  const actions=Object.entries(net.actions).map(([id,[external,dest]])=>({
    id,external,blocks:[],when:[],
    moves:[{region:0,edges:new Map(dest.flatMap((to,i)=>to<0?[]:[[i,{to,when:[]}]]))}]
  }));
  return {network:{regions:[{states}],actions,initial:new Uint8Array([net.start])}};
}
const books=cases.map(versions=>versions.map(convert));
const checks=books.map(models=>compareLanguage(models));
const limited=books.map((models,i)=>compareLanguage(models,{transitions:1+i%8}));
const base=assemble(example("research"));
const {left,right}=reviewDrafts(base);
const {candidate,outcome}=await scan([base,left,right]);
const grids=outcome.replay.grids.map((grid,k)=>{
  const raw=[base,left,right,candidate].map(a=>evaluate(a,{},!!k,false).run);
  return {signals:grid.signals,times:raw[0].times,series:raw.map(x=>x.series)};
});
const result={checks,limited,grids,
  orders:orders.map(([a,b,c])=>combinedOrder([a,b,c])),
  values:values.map(relation)};
process.stdout.write(JSON.stringify(result));
"""


def legal(point):
    """Test the three implications directly on one observation."""
    base, left, right, result = point
    return ((left == base or left == result)
            and (right == base or right == result)
            and (left != base or right != base or result == base))


def diagnosis(values):
    o, l, r, m = values
    if legal(values):
        return "same" if o == l == r else "preserved"
    if o == l == r:
        return "unexpected"
    if len({o, l, r}) == 3:
        return "disagreement"
    return "dropped"


def generate(rng):
    n = rng.randrange(1, 5)
    return dict(start=rng.randrange(n), terminal=[rng.random() < .3 for _ in range(n)],
                actions={symbol: (rng.choice((False, True)),
                                  [rng.randrange(-1, n) for _ in range(n)])
                         for symbol in "abcd" if rng.random() < .78})


def versions(rng, i):
    a, b, c, d = (generate(rng) for _ in range(4))
    if i % 8 == 0:
        return a, b, a, b
    if i % 8 == 1:
        return a, b, b, b
    if i % 8 == 2:
        return a, a, a, d
    if i % 8 == 3:
        return None, a, b, c
    if i % 8 == 4:
        return a, None, a, None
    return a, b, c, d


def alphabet(group):
    return sorted(set().union(*(set(m["actions"]) for m in group if m)))


def observe(m, word):
    """Replay from the beginning in one machine. -1 is the rejecting sink."""
    if not m:
        return (-1 if word else 0, not word, False, False)
    pos, role = m["start"], False
    for e in word:
        if e not in m["actions"]:
            return -1, False, False, False
        role, edges = m["actions"][e]
        pos = edges[pos]
        if pos < 0:
            return -1, False, False, False
    return pos, True, m["terminal"][pos], role


def reference(group):
    """Enumerate shortlex words, retaining only distinct viable residuals."""
    todo, visited, found = [(0, "")], set(), {}
    names = alphabet(group)
    while todo:
        size, word = heappop(todo)
        row = list(zip(*(observe(m, word) for m in group)))
        for key, values in zip(("admission", "completion", "external"), row[1:]):
            if not legal(values):
                found.setdefault((key, values), word)
        if not any(row[1]) or row[0] in visited:
            continue
        visited.add(row[0])
        for name in names:
            heappush(todo, (size + 1, word + name))
    return len(visited), found


def validate(group, report, answers, limited=False):
    states, found = answers
    if report["closed"]:
        assert report["states"] == report["expanded"] == states
        assert report["transitions"] == states * len(alphabet(group))
        assert len(report["witnesses"]) == len(found)
    else:
        assert limited and report["limit"] == "transitions"
    actual = set()
    for witness in report["witnesses"]:
        values = tuple(witness["actual"])
        index = witness["check"], values
        assert index not in actual and not legal(values)
        actual.add(index)
        assert "".join(witness["events"]) == found[index]
        assert legal(values[:3] + (witness["expected"],))
    assert report["status"] == ("different" if actual else "preserved" if report["closed"] else "unknown")


def reference_order(sides):
    """Try every candidate order on the small universes used by this test."""
    keys = sorted(set().union(*sides))
    rules = set()
    for a, b in combinations(keys, 2):
        o, l, r = [(s.index(a) < s.index(b) if a in s and b in s else None) for s in sides]
        changed = {v for v in (l, r) if v is not None and v != o}
        if not changed and o is not None:
            changed.add(o)
        for v in changed:
            rules.add((a, b) if v else (b, a))
    for order in permutations(keys):
        if all(order.index(x) < order.index(y) for x, y in rules):
            return list(order)
    return None


def check_samples(grids, counts):
    for grid in grids:
        times = grid["times"]
        paths = set().union(*(set(d) for d in grid["series"]))
        assert {row["path"] for row in grid["signals"]} == paths
        for row in grid["signals"]:
            path = row["path"]
            columns = [raw.get(path, [None] * len(times)) for raw in grid["series"]]
            problems, changes = [], 0
            bins = [0] * min(len(times), 28)
            for i, point in enumerate(zip(*columns, strict=True)):
                changes += int(len(set(point[:3])) > 1)
                if not legal(point):
                    problems.append((i, point))
                    bins[i * len(bins) // len(times)] += 1
                counts["samples"] += 1
            assert row["samples"] == len(times)
            assert row["edits"] == changes and row["differences"] == len(problems)
            if problems:
                counts["differences"] += len(problems)
                i, readings = problems[0]
                assert row["first"] == dict(at=times[i], values=list(readings), reason=diagnosis(readings))
                assert bins == row["bands"]
                gap = max(abs(m - v) for _, (o, l, r, m) in problems
                          for v in ({l, r} - {o} or {o}))
                assert row["gap"] == gap
            else:
                assert "first" not in row and "bands" not in row


def main():
    rng = Random(80398)
    cases = [versions(rng, i) for i in range(768)]
    values = list(product((None, 0, 1, -3, 2.5), repeat=4))
    words = [list(w) for size in range(4) for w in permutations("abc", size)]
    orders = list(product(words, repeat=3))
    orders += [[rng.sample(list("abcde"), rng.randrange(6)) for _ in range(3)] for _ in range(256)]
    data = dict(cases=cases, values=values, orders=orders)
    results = json.loads(check_output(["node", "--input-type=module", "-e", RUN],
                                      input=json.dumps(data).encode()))
    counts = Counter(orders=len(orders), observations=len(values), products=len(cases))
    for sides, order in zip(orders, results["orders"], strict=True):
        assert order == reference_order(sides), (sides, order, reference_order(sides))
    for values, result in zip(values, results["values"], strict=True):
        assert diagnosis(values) == result
    for group, report, partial in zip(cases, results["checks"], results["limited"], strict=True):
        ref = reference(group)
        validate(group, report, ref)
        validate(group, partial, ref, True)
        counts["states"] += ref[0]
        counts["witnesses"] += len(ref[1])
        counts["transitions"] += report["transitions"]
        counts["cutoffs"] += int(not partial["closed"])
    check_samples(results["grids"], counts)
    print(json.dumps(dict(counts), sort_keys=True))


if __name__ == "__main__":
    main()
