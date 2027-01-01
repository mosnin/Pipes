"""Check shared conditions by enumerating external states instead of joining installations.

Run python3 -B scripts/verify-drivers.py from a checkout with npm dependencies.
Inputs are the six declared cooling-yard loads. The full two-step simulator
is used for the witnesses. This independent count checks resource allocation.
"""
from collections import Counter
from itertools import product
from math import prod
from pathlib import Path
from runpy import run_path
from subprocess import run
import json

BRIDGE = r"""
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {resolve}=j("./src/domain/studio/modes/compile");
const {regionalGrid}=j("./src/domain/studio/examples/regional-grid");
const {study,witness}=j("./src/domain/studio/scale/receipt");
const a=assemble(regionalGrid()),units=resolve(a);
const condition=(id,list,states)=>({id,members:list.map(({path})=>({path,states}))});
const shift=condition("shift",units,["day","day","night","night","night","night"]);
const entries=[shift,...Array.from({length:4},(_,i)=>condition("district"+(i+1),
  units.slice(i*6,6*i+6),["low","high","high","low","low","high"]))];
const results=[];
for(const [drivers,budget] of [[[shift],20],[entries,20],[entries,23],[entries,24],
  [[{...shift,state:"day"},...entries.slice(1)],20]]){
  const s=await study(a,{drivers,budget});
  const checked=[];
  for(const id of [s.root.local.first,s.root.fit.first,s.root.held.first]){
    if(id!==undefined){
      const w=await witness(a,s,id);
      checked.push([w.id,w.flag,w.installed.map(v=>v.load),w.pools.map(p=>p.peak)]);
    }
  }
  results.push({root:s.root,totals:s.buckets,baseline:s.baseline,plan:s.investment.selected,
    frontier:s.investment.frontier,checked,before:s.coupling.before});
}
console.log(JSON.stringify(results));
"""


def enumerate_states(draw, district, day):
    """Each assignment of external variables describes a disjoint product."""
    table = Counter()
    selected = 0
    options = ((0, 3, 4), (1, 2, 5)) if district else (tuple(range(6)),)
    for shift in (((0, 1),) if day else ((0, 1), (2, 3, 4, 5))):
        for states in product(options, repeat=4):
            local = [[draw[i] for i in shift if i in state] for state in states]
            selected += prod(len(row)**6 for row in local)
            districts = []
            for row in local:
                pairs = [a+b for a, b in product(row, repeat=2) if a+b <= 135]
                districts.append(Counter(map(sum, product(pairs, repeat=3))))
            for loads in product(*districts):
                table[sum(loads), max(loads)] += prod(count[k] for count, k in zip(districts, loads))
    return selected, table


def validate(r, draw, district, day, budget):
    selected, table = enumerate_states(draw, district, day)
    root, plan = r["root"], r["plan"]
    assert int(root["total"]) == int(r["before"]) == 6**24
    assert int(root["selected"]) == selected
    assert int(root["eligible"]) == sum(table.values())
    assert int(root["local"]["count"]) == selected - sum(table.values())
    assert root["unknown"]["count"] == "0"
    assert table == {tuple(v["values"]): int(v["count"]) for v in r["totals"]}
    purchases = run_path(str(Path(__file__).with_name("verify-region.py")))["purchases"]
    frontier, tried = purchases(table, budget)
    assert frontier == r["frontier"] and plan == frontier[-1]
    assert r["baseline"]["count"] == frontier[0]["fit"]
    assert root["fit"]["count"] == plan["fit"]
    assert int(root["held"]["count"]) == sum(table.values()) - int(plan["fit"])
    for index, flag, choices, demands in r["checked"]:
        assert [int(index) // (6**i) % 6 for i in reversed(range(24))] == choices
        assert len({i < 2 for i in choices}) == 1
        if district:
            assert all(len({v in (0, 3, 4) for v in choices[x:x+6]}) == 1 for x in range(0, 24, 6))
        loads = [draw[i] for i in choices]
        assert demands == [sum(loads), max(sum(loads[i:i+6]) for i in range(0, 24, 6))]
        miss = any(sum(loads[i:i+2]) > 135 for i in range(0, 24, 2))
        held = any(x > cap for x, cap in zip(demands, plan["limits"]))
        assert flag == ("local" if miss else "held" if held else "fit")
    print(json.dumps(dict(conditions=5 if district else 1, day=day, budget=budget, allocations=tried,
                          selected=selected, eligible=sum(table.values()), fit=plan["fit"],
                          cost=plan["cost"], limits=plan["limits"], replays=len(r["checked"]))))


def main():
    physical = run_path(str(Path(__file__).with_name("verify-installed.py")))
    draw = list(map(sum, physical["LOADS"]))
    reviews = json.loads(run(["node", "--input-type=module", "-e", BRIDGE], stdout=-1, text=True, check=True).stdout)
    plans = [(False, False, 20), (True, False, 20), (True, False, 23), (True, False, 24), (True, True, 20)]
    assert len(reviews) == len(plans)
    for info, scenario in zip(reviews, plans):
        validate(info, draw, *scenario)


if __name__ == "__main__":
    main()
