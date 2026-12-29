"""Check prescribed experiment menus against closed-form desk trajectories.

Requires Node 22+, npm dependencies and mpmath. The synthetic desk is
piecewise triangular. Independent high-precision integration uses scalar
exponentials. A separate complete subset search pays station fees once.
"""

from collections import Counter
from itertools import combinations
import json
from subprocess import check_output

import mpmath as mp

GENERATE = r"""
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {rotatingDispatch}=j("./src/domain/studio/examples/handoff");
const {dispatchTests}=j("./src/domain/studio/diagnosis/sample");
const {analyze}=j("./src/domain/studio/diagnosis/model");
const {verifyOptimum}=j("./src/domain/studio/diagnosis/verify");
const {classify,investigate}=j("./src/domain/studio/diagnosis/evidence");
const {indices}=j("./src/domain/studio/diagnosis/choose");
const a=assemble(rotatingDispatch());
let seed=3497;
const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/2**32)};
const path=()=>rnd(2)?"east.backlog.offset":"east.pool.offset";
function create(){
 const tests=Array.from({length:2+rnd(10)},(_,i)=>{
  const staff=rnd(2);
  return {
    id:"t"+i,station:"station"+rnd(6),cost:rnd(10),input:path(),reading:path(),
    pulse:[.5,1,-.25,-1,2][rnd(5)],tolerance:[.00005,.01,.02,.04,.05,.3][rnd(6)],
    visits:Array.from({length:1+rnd(4)},(_,j)=>({
      mode:(staff+j)%2?"staff":"work",duration:1+rnd(13)/8
    }))
  };
 });
 const designs=Array.from({length:2+rnd(7)},(_,i)=>({
   id:"d"+i,group:"g"+(i<2?i:rnd(4)),
   install:rnd(3)?{"east.pool":rnd(2)?"metered":"slower"}:{},
   settings:{"east.gain":(1+rnd(40))/8}
 }));
 const fees=Object.fromEntries(tests.map(t=>[t.station,rnd(4)]));
 return {tests,designs,fees,budget:rnd(65),missing:rnd(3),faulty:rnd(2)};
}
for(let x=0;x<168;x++){
 const source=x<8?{...dispatchTests(),faulty:Math.floor(x/4),missing:x%4,budget:50}:create();
 const r=analyze(a,source);
 verifyOptimum(r);
 const idx=indices(r.study.choice.set);
 const reports=[];
 for(let i=0;i<r.plan.designs.length;i++){
  const stations=[...new Set(idx.map(k=>r.plan.tests[k].station))];
  for(let j=0;j<=stations.length;j++){
    const obs={};
    for(const k of idx){
      const t=r.plan.tests[k],slot=stations.indexOf(t.station);
      if(j<stations.length&&r.plan.missing&&slot===(j+1)%stations.length)continue;
      obs[t.id]=r.plan.faulty&&slot===j?10000:r.predictions[i][k].estimate;
    }
    const answer=classify(r,obs);
    reports.push({i,obs,groups:answer.groups,status:answer.status});
  }
 }
 const gaps=r.study.rows.map((_,i)=>investigate(r,i,true)).map(g=>({
   outcome:g.outcome,actions:g.actions.map(q=>[q.station,q.action])
 }));
 console.log(JSON.stringify({r,reports,gaps}));
}
"""

mp.mp.dps = 90
unit = 2**112
count = Counter()


def value(d, test):
    gain = mp.mpf(str(d["settings"].get("east.gain", 4)))
    tau = 2 if d["install"].get("east.pool") == "slower" else 1
    pulse = mp.mpf(str(test["pulse"]))
    q, p = (pulse, 0) if "backlog" in test["input"] else (0, pulse)
    for visit in test["visits"]:
        t = mp.mpf(str(visit["duration"]))
        u, v = mp.exp(-t), mp.exp(-t/tau)
        transfer = (v-u)/(1-1/tau) if tau == 2 else t*u
        if visit["mode"] == "staff":
            q, p = u*q, v*p + transfer*gain*q/tau
        else:
            q, p = u*q - transfer*gain*p, v*p
    return q if "backlog" in test["reading"] else p


def compare(r, reports, gaps):
    plan, outcome = r["plan"], r["study"]
    designs, tests, fees = plan["designs"], plan["tests"], plan["fees"]
    need = 1+2*plan["faulty"]+plan["missing"]
    pred = [[value(d,t) for t in tests] for d in designs]
    for row,raw in zip(pred,r["predictions"],strict=True):
        for x,box in zip(row,raw,strict=True):
            assert int(box["lo"]) <= x*unit <= int(box["hi"])
            count["enclosures"] += 1
    pairs = [(i,j) for i,j in combinations(range(len(designs)),2)
             if designs[i]["group"] != designs[j]["group"]]
    split = [{k for k,t in enumerate(tests)
              if abs(pred[i][k]-pred[j][k]) > 2*mp.mpf(str(t["tolerance"]))}
             for i,j in pairs]

    def stations(keys):
        return {tests[k]["station"] for k in keys}

    count["cross_group"] += len(pairs)
    for gap, yes in zip(gaps,split,strict=True):
        sep = stations(yes)
        if len(sep) >= need:
            assert gap["outcome"] == "distinct"
            continue
        assert gap["outcome"] == "confusable"
        actions = dict(gap["actions"])
        assert {k for k,v in actions.items() if v != "common"} == sep
        assert list(actions.values()).count("missing") <= plan["missing"]
        for s in ["left","right"]:
            assert list(actions.values()).count(s) <= plan["faulty"]
        count["ambiguities"] += 1

    best, full, prices = None, None, {}
    for size in range(len(tests)+1):
        for choice in combinations(range(len(tests)),size):
            count["subsets"] += 1
            keys = set(choice)
            cost = sum(tests[k]["cost"] for k in choice) + sum(fees.get(j,0) for j in stations(keys))
            distances = [len(stations(keys & s)) for s in split]
            covered = sum(z >= need for z in distances)
            prices[covered] = min(cost,prices.get(covered,cost))
            if covered == len(pairs):
                full = cost if full is None else min(cost,full)
            if cost > plan["budget"]:
                continue
            rank = (-covered,-sum(min(d,need) for d in distances),cost,size,sum(2**k for k in keys))
            if best is None or rank < best:
                best = rank
    assert best is not None
    pick = outcome["choice"]
    assert best == (-pick["pairs"],-pick["credits"],pick["cost"],pick["size"],pick["set"])
    assert outcome.get("full",{}).get("cost") == full
    assert outcome.get("lower",{}).get("cost") == full
    curve = [(n,c) for n,c in sorted(prices.items())
             if not any(x > n and y <= c for x,y in prices.items())]
    assert curve == [(v["pairs"],v["cost"]) for v in outcome["curve"]]
    status = "impossible" if full is None else "ready" if full <= plan["budget"] else "over budget"
    assert outcome["status"] == status
    count[status] += 1
    for report in reports:
        groups = set()
        for d,row in zip(designs,pred,strict=True):
            disagree = {t["station"] for k,t in enumerate(tests) if t["id"] in report["obs"]
                        and abs(row[k]-mp.mpf(str(report["obs"][t["id"]]))) > mp.mpf(str(t["tolerance"]))}
            if len(disagree) <= plan["faulty"]:
                groups.add(d["group"])
        assert groups == set(report["groups"])
        assert designs[report["i"]]["group"] in groups
        if status == "ready":
            assert len(groups) == 1 and report["status"] == "identified"
        count["reports"] += 1


if __name__ == "__main__":
    cases = check_output(["node","--input-type=module","-e",GENERATE]).splitlines()
    assert len(cases) == 168
    for case in cases:
        compare(**json.loads(case))
    print(json.dumps(dict(count, menus=len(cases)),sort_keys=True))
