"""Independent checks for regional mode counts and capacity witnesses.
Run from the repository root with python3 -B scripts/verify-region.py.
"""
from collections import Counter
from itertools import product
import json
from pathlib import Path
from runpy import run_path
from subprocess import run

BRIDGE = r"""
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {regionalGrid}=j("./src/domain/studio/examples/regional-grid");
const {compute:study}=j("./src/domain/studio/modes/study");
const {compute}=j("./src/domain/studio/scale/study");
const a=assemble(regionalGrid(2,1));
const plan=compute(a);
const tested=[];
let start="0";
do{
  const s=study(a,{start,readings:[]});
  for(const r of s.rows)tested.push([r.id,r.status,r.normal?.misses,r.normal?.capacity]);
  start=s.summary.next;
}while(start);
const large=assemble(regionalGrid());
const scale=compute(large);
const subset=x=>compute(large,{observed:{"zone1.site1.alpha.east.load":x}});
const partial=subset(19),outside=subset(100),upgrade=compute(large,{budget:20});
console.log(JSON.stringify({plan,tested,scale,partial,outside,upgrade}));
"""

def polynomial(district, power):
    """Coefficient of x^k counts the assignments with exactly k grid demand."""
    coef = Counter({0: 1})
    for _ in range(power):
        out = Counter()
        for a, x in coef.items():
            for b, y in district.items():
                out[a+b] += x*y
        coef = out
    return coef


def simultaneous(cases, sizes, num):
    """Take successive differences of the count at each reserve limit."""
    district = Counter(map(sum, product(cases, repeat=sizes)))
    prev, cumulative, cells = Counter(), Counter(), {}
    for demand in sorted(district):
        cumulative[demand] = district[demand]
        now = polynomial(cumulative, num)
        for power, count in (now-prev).items():
            cells[(power, demand)] = count
        prev = now
    return cells


def filter_first(loads, reading):
    """Apply the first yard reading before forming its district polynomial."""
    initial = [sum(case) for case in loads if reading is None or abs(case[1]-reading) <= 5]
    all_loads = [sum(case) for case in loads]
    raw = [x+y for x in initial for y in all_loads]
    first = [x for x in raw if x <= 135]
    other = [x+y for x in all_loads for y in all_loads if x+y <= 135]
    district = Counter(map(sum, product(other, repeat=3)))
    custom = Counter(map(sum, product(first, other, other)))
    cells, previous = Counter(), Counter()
    for limit in sorted(district):
        rest = polynomial({v: n for v, n in district.items() if v <= limit}, 3)
        cumulative = Counter()
        for x, a in custom.items():
            if x <= limit:
                for y, b in rest.items():
                    cumulative[x+y] += a*b
        for power, count in (cumulative-previous).items():
            cells[(power, limit)] = count
        previous = cumulative
    assert sum(cells.values()) == len(first)*len(other)**11
    return cells, len(raw)*36**11, custom, district, len(first), len(raw)


def coverage(cells, grid, reserve):
    return sum(n for (x, y), n in cells.items() if x <= grid and y <= reserve)


def purchases(cells, budget, price=(1, 1)):
    """Scan every affordable integer amount, including non-improving choices."""
    plans = []
    for grid in range(budget//price[0]+1):
        for reserve in range((budget-price[0]*grid)//price[1]+1):
            cost = grid*price[0]+reserve*price[1]
            limits = [1488+grid, 378+reserve]
            plans.append((cost, -coverage(cells, *limits), limits))
    best = -1
    frontier = []
    for cost, negative, limits in sorted(plans):
        if -negative > best:
            best = -negative
            frontier.append(dict(limits=limits, cost=cost, fit=str(best)))
    return frontier, len(plans)


def compare(report, loads, reading, limits):
    cells, total, *_ = filter_first(loads, reading)
    root = report["root"]
    assert total == int(root["selected"])
    assert sum(cells.values()) == int(root["eligible"])
    assert coverage(cells, *limits) == int(root["fit"]["count"])
    assert len(cells) == len(report["buckets"])
    assert {tuple(b["values"]): int(b["count"]) for b in report["buckets"]} == cells
    if "investment" in report:
        frontier, tried = purchases(cells, 20)
        assert frontier == report["investment"]["frontier"]
        assert frontier[-1] == report["investment"]["selected"]
        print(dict(full_price_search=tried, attained=report["investment"]["enumerated"],
                   steps=len(frontier), best=frontier[-1]))
    print(dict(reading=reading, selected=total, eligible=sum(cells.values()), fit=coverage(cells, *limits)))


def values(index, n, k, raw):
    picks = []
    for _ in range(n*k):
        index, s = divmod(index, len(raw))
        picks.insert(0, raw[s])
    assert index == 0
    district = [sum(picks[i:i+k]) for i in range(0, n*k, k)]
    return sum(district), max(district), sum(x > 135 for x in picks)


def validate(r, n, k, raw):
    valid = [s for s in raw if s <= 135]
    table = simultaneous(valid, k, n)
    assert sum(table.values()) == 30**(n*k)
    assert len(table) == len(r["buckets"])
    for s in r["buckets"]:
        key = tuple(s["values"])
        assert values(int(s["first"]), n, k, raw) == (*key, 0)
        assert table[key] == int(s["count"])
    limits = n*k*124, k*126
    passed = sum(t for (x, y), t in table.items() if x <= limits[0] and y <= limits[1])
    local = 36**(n*k) - 30**(n*k)
    miss = 30**(n*k) - passed
    assert int(r["root"]["fit"]["count"]) == passed
    assert int(r["root"]["local"]["count"]) == local
    assert int(r["root"]["held"]["count"]) == miss
    assert int(r["root"]["unknown"]["count"]) == 0
    for i, row in enumerate(r["pools"]):
        o = sum(t for v, t in table.items() if v[i] > limits[i] and v[1-i] <= limits[1-i])
        assert int(row["only"]) == o
        assert int(row["excess"]) == sum(t for v, t in table.items() if v[i] > limits[i])
    for key in ("fit", "held", "local"):
        a, b, count = values(int(r["root"][key]["first"]), n, k, raw)
        assert key == ("local" if count else "held" if a > limits[0] or b > limits[1] else "fit")
    print(dict(sites=n*k, total=36**(n*k), local=local, fits=passed, held=miss, signatures=len(table)))


def main():
    m = run_path(str(Path(__file__).with_name("verify-installed.py")))
    raw = list(map(sum, product(map(sum, m["LOADS"]), repeat=2)))
    result = run(["node", "--input-type=module", "-e", BRIDGE], stdout=-1, text=True, check=True)
    d = json.loads(result.stdout)
    assert len(d["tested"]) == 1296
    for i, (key, outcome, local, claims) in enumerate(d["tested"]):
        power, reserve, failed = values(i, 2, 1, raw)
        shortage = (power > 248) + (reserve > 126)
        assert int(key) == i and local == failed and claims == shortage, (key, outcome, local, claims)
        assert outcome == ("miss" if failed + shortage else "pass")
    validate(d["plan"], 2, 1, raw)
    validate(d["scale"], 4, 3, raw)
    compare(d["partial"], m["LOADS"], 19, (1488, 378))
    compare(d["outside"], m["LOADS"], 100, (1488, 378))
    compare(d["upgrade"], m["LOADS"], None, (1497, 388))


if __name__ == "__main__":
    main()
