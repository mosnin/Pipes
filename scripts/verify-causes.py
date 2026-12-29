"""Validate shared-cause minima independently with SciPy/HiGHS.

Run python3 scripts/verify-causes.py with Node 22+, SciPy >=1.12 and NumPy.
The checks use repository examples and seeded synthetic graphs only.
"""
from collections import Counter
import json
import subprocess
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix

EXTRACT = """
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {EXAMPLES}=j("./src/domain/studio/examples");
const {indexStructure}=j("./src/domain/studio/structure/tree");
const {minimizeCauses}=j("./src/domain/studio/separation/minimize");
const {analyzeRoutes}=j("./src/domain/studio/separation/study");
const {analyzeCauses}=j("./src/domain/studio/separation/causes");
let seed=1028356;
const rng = n => {seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296)};
function emit(model,result,label){
  const {size,starts,ends,edges,events}=model;
  const graphs=edges.map(e=>[e.rank,e.from,e.to]);
  const early=minimizeCauses(model,3+rng(19));
  console.log(JSON.stringify([label,size,starts,ends,graphs,events,result,early]));
}
for(const x of EXAMPLES){
  const a=assemble(x.build());
  for(const direction of ["influence","wiring"]){
    const index=indexStructure(a,direction), top=index.items.filter(n=>n.depth===1&&n.variables);
    for(const from of top) for(const to of top) if(from!==to){
      const r=analyzeRoutes(index,"",{focus:from.path,to:to.path});
      if(r.count<2)continue;
      for(const mode of ["source","definition","system"]){
        const c=analyzeCauses(r,{mode});
        emit({size:index.items.length,starts:r.starts,ends:r.ends,edges:r.edges,events:c.events},
          c.result,[direction,x.id,from.path,to.path,r.count,mode]);
      }
    }
  }
}
for(let k=0;k<460;k++){
  const size=4+rng(20),m=4+rng(32),starts=[0,1],ends=[size-2,size-1];
  const edges=Array.from({length:10+rng(80)},(_,i)=>({rank:i*3,from:rng(size),to:rng(size)}));
  if(k%5)for(let t=0;t<5;t++)edges.push({rank:500+t,from:rng(2),to:size-1-rng(2)});
  const events=Array.from({length:m},(_,i)=>({name:"item"+i,cost:k%3?1+rng(20):1,wires:[]}));
  for(const e of edges){
    const memberships=rng(5)+(k%9?1:0);
    for(let n=0;n<memberships;++n){
      const w=events[rng(events.length)].wires;
      if(!w.includes(e.rank))w.push(e.rank);
    }
  }
  const model={size,starts,ends,edges,events};
  emit(model,minimizeCauses(model),["synthetic",k]);
}
"""


def path(nodes, starts, ends, edges, lost):
    seen = set(starts)
    for _ in range(nodes):
        for rank, u, v in edges:
            if rank not in lost and u in seen:
                seen.add(v)
    return bool(seen.intersection(ends))


def optimum(nodes, starts, ends, edges, events):
    # Side variables are 1 at all starts and 0 at all targets. Crossing
    # u -> v implies that at least one covering event is purchased.
    # Costs are paid only once, including across disconnected components.
    n = nodes + len(events)
    rows, cols, data = [], [], []
    for j, (rank, u, v) in enumerate(edges):
        rows.extend([j,j])
        cols.extend([u,v])
        data.extend([1,-1])
        for i, event in enumerate(events):
            if rank in event["wires"]:
                rows.append(j)
                cols.append(nodes+i)
                data.append(-1)
    mat = coo_matrix((data,(rows,cols)),shape=(len(edges),n)).tocsr()
    lb, ub = np.zeros(n), np.ones(n)
    lb[starts] = 1
    ub[ends] = 0
    cost = np.array([0]*nodes + [e["cost"] for e in events])
    result = milp(cost, integrality=np.ones(n), bounds=Bounds(lb,ub),
                  constraints=LinearConstraint(mat, -np.inf, 0), options={"mip_rel_gap":0.0})
    if result.status == 2:
        return None
    assert result.success and abs(round(result.fun)-result.fun)<1.e-5, result
    return round(result.fun)


def check(case, solution, opt):
    _, size, starts, ends, edges, events = case
    wires = {k:(u,v) for k,u,v in edges}
    def walk(route):
        assert wires[route[0]][0] in starts and wires[route[-1]][1] in ends
        assert all(wires[u][1]==wires[v][0] for u,v in zip(route,route[1:]))
        return {i for i,e in enumerate(events) if set(route).intersection(e["wires"])}
    if opt is None:
        assert solution["status"] == "immune" and not walk(solution["survivor"])
        return
    assert solution["lower"] <= opt <= solution["upper"]
    if solution["status"] != "bounded":
        assert opt == solution["lower"] == solution["upper"]
    chosen = [events[i] for i in solution["selected"]]
    lost = {k for e in chosen for k in e["wires"]}
    assert sorted(lost)==solution["removed"] and not path(size,starts,ends,edges,lost)
    assert sum(e["cost"] for e in chosen) == solution["upper"]
    used = Counter()
    for charge in solution["charges"]:
        for i in walk(charge["path"]):
            used[i] += charge["weight"]
    assert all(w<=events[i]["cost"] for i,w in used.items())
    packing = sum(c["weight"] for c in solution["charges"])
    assert packing <= opt and (solution["proof"]!="packing" or packing==opt)


if __name__ == "__main__":
    report = Counter()
    process = subprocess.Popen(["node","--input-type=module","-e",EXTRACT],text=True,stdout=subprocess.PIPE)
    for line in process.stdout:
        *case, solution, early = json.loads(line)
        label = case[0]
        opt = optimum(*case[1:])
        check(case,solution,opt)
        check(case,early,opt)
        report["problems"] += 1
        report["early_"+early["status"]] += 1
        report[solution["proof"]] += 1
        report["tight"] += solution["status"]=="bounded" and solution["upper"]==opt
        if label[0] != "synthetic":
            report[label[0]+"_"+label[-1]] += 1
            report[label[0]+"_"+label[-1]+"_single"] += opt==1
    assert process.wait()==0 and report["problems"]>=460
    print(json.dumps(report,sort_keys=True))
