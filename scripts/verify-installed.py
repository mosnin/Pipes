"""Cross-check repeated startup plans with independent combinations and RK4.
Run python3 -B scripts/verify-installed.py in a checkout with npm dependencies.
No network services, external solver or database required.
"""
from itertools import permutations, product
import json
from math import isclose
from pathlib import Path
from runpy import run_path
from subprocess import run

BRIDGE = r"""
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {twinYards}=j("./src/domain/studio/examples/twin-yards");
const {book,component,mount}=j("./src/domain/studio/examples/helpers");
const {study}=j("./src/domain/studio/modes/receipt");
const {match,sample}=j("./src/domain/studio/modes/study");
const v=twinYards();
const parent=component("region","Region","Two sites.",[mount("one","One","campus"),mount("two","Two","campus")]);
const region=book(3,.05,"hour",parent,...v.definitions);
for(const model of [v,region]){
  const a=assemble(model);
  let start="0";
  do{
    const s=await study(a,{start});
    const {summary,readings,rows,source}=s;
    const opinion=match(s,sample(s,rows[0])).status;
    console.log(JSON.stringify({summary,source,opinion,readings:readings.map(v=>v.path),
      rows:rows.map(v=>[v.id,v.cases,v.status,v.data,v.misses,v.localFailures,v.otherFailures,v.confidence])}));
    start=summary.next;
  }while(start);
}
"""

LOADS = [(35, 14, 9), (35, 24, 9), (35, 14, 24), (14, 35, 9), (9, 14, 35), (19, 9, 35)]
RANKS = [22, 22, 14, 35, 27, 27]


def local():
    m = run_path(str(Path(__file__).with_name("verify-wiring.py")))
    options = list(product(permutations(range(3)), repeat=2))
    results = []
    for rank, load in zip(RANKS, LOADS):
        commands, sensors = options[rank]
        mapping = [(sensors[i], m["GAINS"][i]) for i in commands]
        paths = [m["integrate"](mapping, load, n) for n in (60, 120)]
        assert all(min(row) >= -1e-9 and max(row) <= 10 for path in paths for row in path)
        temps = list(zip(*[[max(row) for row in path] for path in paths]))
        results.append(dict(power=(sum(load),)*2, peak=tuple(map(max, *temps)),
                            north=temps[0], east=temps[1], west=temps[2]))
    return results


def limits(cases):
    return sum(sum(LOADS[a]) + sum(LOADS[b]) > 135 for a, b in zip(cases[::2], cases[1::2]))


def intersects(a, b):
    return all(abs(LOADS[i][k] - LOADS[j][k]) <= 10 for i, j in zip(a, b) for k in (1, 2))


def grid(ids, yards):
    result = {}
    for k, (left, right) in enumerate(zip(ids[::2], ids[1::2])):
        prefix = ("one.", "two.")[k] if len(ids) == 4 else ""
        a, b = yards[left], yards[right]
        result[prefix+"demand"] = tuple(x+y for x, y in zip(a["power"], b["power"]))
        result[prefix+"highest"] = tuple(map(max, a["peak"], b["peak"]))
        for copy, t in (("alpha", a), ("beta", b)):
            result[prefix+copy+".peak"] = t["peak"]
            for side in ("north", "east", "west"):
                result[prefix+copy+"."+side+".mass.rise"] = t[side]
    return result


def main():
    result = run(["node", "--input-type=module", "-e", BRIDGE], stdout=-1, text=True, check=True)
    pages = list(map(json.loads, result.stdout.splitlines()))
    yards = local()
    for n in (2, 4):
        cases = list(product(range(6), repeat=n))
        tested = passed = measured = count = 0
        digests = set()
        while tested < len(cases):
            p = pages.pop(0)
            s = p["summary"]
            count += 1
            digests.add(p["source"])
            assert s["instances"] == n and s["definitions"] == 1
            assert s["total"] == str(len(cases)) and s["start"] == str(tested)
            assert 0 < s["tested"] == len(p["rows"]) <= 128 and 0 < s["work"] <= 6_000_000
            assert s["complete"] == (n == 2)
            assert (p["opinion"] == "partial") == (n == 4)
            for key, ids, result, values, misses, flags, other, confidence in p["rows"]:
                assert key == str(tested) and tuple(ids) == cases[tested]
                expected = grid(ids, yards)
                assert len(values) == len(p["readings"]) == 8
                for path, pair in zip(p["readings"], values):
                    assert len(pair) == 2
                    assert all(isclose(x, y, rel_tol=1e-11, abs_tol=1e-11)
                               for x, y in zip(pair, expected[path])), (key, path, pair, expected[path])
                    measured += 2
                failures = limits(ids)
                assert misses == other == 2*failures and flags == [0]*n
                assert result == ("miss" if failures else "pass")
                if failures:
                    assert confidence == "blocked"
                elif n == 2:
                    ambiguous = any(limits(b) and intersects(ids, b) for b in cases)
                    assert confidence == ("conditional" if ambiguous else "clear")
                else:
                    assert confidence == "partial"
                tested += 1
                passed += int(not failures)
            assert s["next"] == (str(tested) if tested < len(cases) else None)
        assert passed == 30**(n//2) and len(digests) == 1
        print(dict(yards=n, pages=count, cases=tested, passing=passed,
                   missed=tested-passed, checked_values=measured))
    assert not pages


if __name__ == "__main__":
    main()
