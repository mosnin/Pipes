"""Cross-check a load trace and a minimum measurement panel.

Run python3 -B scripts/verify-measurements.py from a checkout with dependencies.
For the small example enumerate every original start, ambiguous pair and sensor
subset. For the region take products over the independent district states.
The region's necessity witnesses have disjoint sets of possible measurements.
"""
from collections import Counter
from itertools import product, combinations
from pathlib import Path
from runpy import run_path
from subprocess import run
import json

HERE = Path(__file__).parent
LOADS = run_path(str(HERE / "verify-installed.py"))["LOADS"]
DRAW = list(map(sum, LOADS))
BRIDGE = """
import {createJiti} from 'jiti';
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {regionalGrid}=j("./src/domain/studio/examples/regional-grid");
const {study,witness}=j("./src/domain/studio/scale/receipt");
const selectors=[{id:"shift",definition:"yard",count:24,states:["day","day","night","night","night","night"]},
 ...[1,2,3,4].map(i=>({id:"district"+i,definition:"yard",under:"zone"+i,count:6,states:["low","high","high","low","low","high"]}))];
const reports={};
for(const [key,scope,trace] of [
 ["small",{}, "held"],["local",{}, "local"],["missing",{selectors},"held"],
 ["touch",{selectors},"held"],["trial",{selectors},"held"]
]){
 const a=assemble(scope.selectors?regionalGrid():regionalGrid(2,1));
 const panel=["touch","trial"].includes(key)?{probes:[
   {definition:"yard",count:24,path:"east.load",tolerance:key==="touch"?2.5:2,cost:3}
 ]}:{};
 const s=await study(a,{...scope,trace,panel});
 const p=s.trace.panel;
 const ids=new Set([p.id,p.fit,...(p.selected??[]).map(r=>r.without)].filter(Boolean));
 const flags={};
 for(const id of ids)flags[id]=(await witness(a,s,id)).flag;
 reports[key]={trace:s.trace,flags};
}
console.log(JSON.stringify(reports))
"""


def digits(i, n):
    return [(int(i) // 6**k) % 6 for k in reversed(range(n))]


def outcome(row):
    loads = list(map(DRAW.__getitem__, row))
    if any(sum(loads[i:i+2]) > 135 for i in range(0, len(row), 2)):
        return "local"
    width = 2 if len(row) == 4 else 6
    peaks = [sum(loads[i:i+width]) for i in range(0, len(row), width)]
    return "held" if sum(loads) > 62*len(row) or max(peaks) > 63*width else "fit"


def compatible(a, b, channel, tolerance=5):
    return abs(LOADS[a][channel]-LOADS[b][channel]) <= 2*tolerance


def small(data, target):
    trace = data["trace"]
    raw = list(product(range(6), repeat=4))
    labels = list(map(outcome, raw))
    passes = [i for i, f in enumerate(labels) if f == "fit"]
    bad = [i for i, f in enumerate(labels) if f == target]
    pairs = len(passes)*len(bad)
    assert int(trace["pairs"]) == pairs
    signals = [
        (f"zone{z}.site1.{part}.{side}.load", 2*(z-1)+n, axis)
        for z in (1, 2) for n, part in enumerate(("alpha", "beta"))
        for side, axis in (("east", 1), ("west", 2))
    ]
    for i, unit in enumerate(trace["installed"]):
        for load, r in enumerate(unit["loads"]):
            for key in ("fit", "local", "held", "unknown"):
                subset = [j for j in range(len(raw)) if raw[j][i] == load and labels[j] == key]
                assert r[key]["count"] == str(len(subset))
                assert r[key].get("first") == (str(subset[0]) if subset else None)
    scores = []
    for path, i, axis in signals:
        match = lambda a, b: compatible(raw[a][i], raw[b][i], axis)
        ambiguous = sum(match(a, b) for a in bad for b in passes)
        def count(at):
            return Counter(labels[j] for j, row in enumerate(raw)
                           if abs(at-LOADS[row[i]][axis]) <= 5)
        readings = [count(x/2) for x in range(0, 82)]
        worst = max(r[target]*r["fit"] for r in readings)
        scores.append((ambiguous, worst, path))
        resp = next(r for r in trace["readings"] if r["path"] == path)
        for opt in resp["options"]:
            counts = count(opt["reading"])
            assert all(opt[k]["count"] == str(counts[k]) for k in ("fit", "local", "held", "unknown"))
    assert sorted(scores) == [(int(s["ambiguous"]), int(s["worst"]), s["path"]) for s in trace["readings"]]
    panels = []
    for n in range(9):
        for choice in combinations(signals, n):
            if all(any(not compatible(raw[bad[0]][i], raw[b][i], axis)
                       for _, i, axis in choice) for b in passes):
                panels.append([s[0] for s in choice])
    panel = trace["panel"]
    if panels:
        assert panel["status"] == "optimal"
        assert panels[0] == [r["path"] for r in panel["selected"]]
        assert panel["cost"] == len(panels[0])
    else:
        assert panel["status"] == "overlap"
    print(json.dumps(dict(target=target, starts=len(raw), panels=256, pairs=pairs,
                          ambiguous=scores[0][0], best=min(scores), possible=len(panels))))


def region(data, key):
    trace = data["trace"]
    p = trace["panel"]
    assert trace["pairs"] == "17850625" and p["id"] == str(6**24-1)
    assert data["flags"][p["id"]] == "held"
    # Local high-night pairs must both use case 5. Each low-night district
    # permits six independent choices of 3 or 4. Only the all-high night fails.
    assert 65**4-1+1 == 17850625
    west = trace["readings"][0]
    assert int(west["ambiguous"]) == (1+2**5)*65**3-1
    if key in ("missing", "touch"):
        assert p["status"] == "overlap" and p["channels"] == (48 if key == "missing" else 72)
        other = digits(p["fit"], 24)
        assert data["flags"][p["fit"]] == outcome(other) == "fit"
        indices = {r["path"]: i for i, r in enumerate(trace["installed"])}
        assert len(p["common"]) == p["channels"]
        for obs in p["common"]:
            prefix, side, _ = obs["path"].rsplit(".", 2)
            axis = 1 if side == "east" else 2
            for load in (5, other[indices[prefix]]):
                assert abs(obs["reading"]-LOADS[load][axis]) <= (2.5 if obs["proposed"] else 5)
        print(json.dumps(dict(test=key, shared=p["channels"], witness=p["fit"])))
        return
    assert p["status"] == "optimal" and p["cost"] == 12
    selected = p["selected"]
    assert len(selected) == 4 and {r["path"].split(".")[0] for r in selected} == {"zone"+str(i) for i in range(1, 5)}
    for r in selected:
        assert r["proposed"] and r["path"].endswith(".east.load") and r["cost"] == 3
        assert [r["low"], r["high"]] == [7, 11]
        # A passing case isolated by this measurement alone must return
        # when it is removed, even if all old signals remain available.
        other = digits(r["without"], 24)
        assert outcome(other) == data["flags"][r["without"]] == "fit"
        i = int(r["path"][4])-1
        assert other == [5]*(i*6)+[4]*6+[5]*((3-i)*6)
    # A cheaper panel cannot work. For each disjoint district the all-4
    # replacement defeats every installed measurement and every off-site probe.
    assert all(compatible(4, 5, k) for k in (1, 2))
    assert not compatible(4, 5, 1, 2)
    # Conversely, for a fixed shift and demand each admissible district must
    # use a load consistent with the matching east measurement at its first yard.
    choices = []
    for shift in ((0, 1), (2, 3, 4, 5)):
        for state in ((0, 3, 4), (1, 2, 5)):
            available = sorted(set(shift) & set(state))
            for row in product(available, repeat=6):
                if compatible(row[0], 5, 1, 2) and all(DRAW[row[i]]+DRAW[row[i+1]] <= 135 for i in (0, 2, 4)):
                    choices.append(row)
    assert choices == [(5,)*6]
    print(json.dumps(dict(test=key, disjoint=4, minimum=p["cost"], passing_lookalikes=0)))


def main():
    reports=json.loads(run(["node","--input-type=module","-e",BRIDGE],check=True,stdout=-1,text=True).stdout)
    for task, target in (("small","held"),("local","local")):
        small(reports[task],target)
    for key in ("missing", "touch", "trial"):
        region(reports[key],key)


if __name__ == "__main__":
    main()
