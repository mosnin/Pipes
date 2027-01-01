"""Cross-check joint protection with an independent robust flow model.

Run python3 scripts/verify-protection.py. Requires Node 22+, repository
dependencies, SciPy >=1.12 and NumPy. Inputs are examples and seeded graphs.
No files, identities or event logs from workspaces are used.
"""
from collections import Counter
from itertools import combinations
import json
import subprocess
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix

EXTRACT = """
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {example}=j("./src/domain/studio/examples");
const {indexStructure}=j("./src/domain/studio/structure/tree");
const {analyzeRoutes}=j("./src/domain/studio/separation/study");
const {analyzeCauses}=j("./src/domain/studio/separation/causes");
const {planProtection}=j("./src/domain/studio/separation/protect");
const {prepareProtection}=j("./src/domain/studio/separation/plans");
const {twinSupply}=j("./src/domain/studio/separation/twins");
let seed=959145;
const pick=n=>{seed=(Math.imul(seed,22695477)+1)>>>0;return Math.floor(seed*n/4294967296)};
const list=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
function emit(p,kind){
  const answer=planProtection(p,{probes:8192,branches:4096});
  const early=planProtection(p,{probes:2+pick(39),branches:pick(6)});
  const {size,edges,events,controls,duties}=p;
  console.log(JSON.stringify({kind,size,edges:edges.map(e=>[e.rank,e.from,e.to]),events,controls,duties,answer,early}));
}
const ix=indexStructure(assemble(example("transfers")),"influence");
const study=analyzeCauses(analyzeRoutes(ix,"",{focus:"primary",to:"loss"}),twinSupply.causes);
const twin=prepareProtection(study,twinSupply.protection).problem;
for(const limit of [0,4,7,8,9,16])for(const count of [1,2,3])for(const state of ["available","excluded","required"]){
 const p=structuredClone(twin);
 p.duties=p.duties.slice(0,count);
 for(const row of p.duties)row.tolerance=limit;
 p.controls[5].state=state;
 emit(p,"nested");
}
for(let k=0;k<300;k++){
 const size=4+pick(9);
 const edges=list(size+pick(size*2),i=>({rank:1+3*i,from:i<size-1?i:pick(size),to:i<size-1?i+1:pick(size)}));
 const events=list(2+pick(6),i=>({name:"event"+i,cost:1+pick(6),wires:edges.filter(()=>pick(4)===0).map(e=>e.rank)}));
 const controls=list(2+pick(18),i=>{
  const a=events.flatMap((_,j)=>pick(6)===0?[j]:[]);
  const b=edges.flatMap(e=>pick(12)===0?[e.rank]:[]);
  if(!a.length&&!b.length)a.push(pick(events.length));
  const state=pick(10)===0?"required":pick(9)===0?"excluded":"available";
  return {name:"option"+i,cost:1+pick(20),events:a,wires:b,state};
 });
 const duties=list(1+pick(3),i=>{
  const j=i?pick(size-1):0;
  return {starts:j>1&&pick(3)===0?[j-1,j]:[j],ends:[j+1+pick(size-j-1)],tolerance:1+pick(10)};
 });
 emit({size,edges,events,controls,duties},"seeded");
}
"""

def trials(case):
    """Every allowed loss subset is paired with every affected obligation."""
    events=case["events"]
    for duty in case["duties"]:
        for n in range(len(events)+1):
            for loss in combinations(range(len(events)),n):
                if sum(events[i]["cost"] for i in loss)<=duty["tolerance"]:
                    yield duty,loss


def price(case,scenarios):
    # The solver below has no access to minimum cuts or generated conflicts.
    # For every scenario create an independent one-unit flow with a common
    # first-stage binary vector x. If a cause would remove wire e, positive
    # flow there requires a paid control for that cause or the wire itself.
    controls, events=case["controls"],case["events"]
    size=case["size"]
    rows=[];cols=[];values=[];lo=[];hi=[]
    numbers=len(controls)

    def add(entries,left,right):
        for var,coef in entries:
            rows.append(len(lo));cols.append(var);values.append(coef)
        lo.append(left);hi.append(right)

    options={}
    for i,e in enumerate(events):
        for rank in e["wires"]:
            options[i,rank]=[(j,-1) for j,c in enumerate(controls)
                             if i in c["events"] or rank in c["wires"]]
    for duty,loss in scenarios:
        # Virtual source/sink allow either endpoint to be an entire system.
        edges=case["edges"]+[[None,size,t] for t in duty["starts"]]+[[None,f,size+1] for f in duty["ends"]]
        balances=[[] for _ in range(size+2)]
        for rank,a,b in edges:
            balances[a].append((numbers,1));balances[b].append((numbers,-1))
            for i in loss:
                if (i,rank) in options:
                    add([(numbers,1)]+options[i,rank],-np.inf,0)
            numbers+=1
        for j,balance in enumerate(balances):
            rhs=int(j==size)-int(j==size+1)
            if balance or rhs:add(balance,rhs,rhs)
    matrix=coo_matrix((values,(rows,cols)),shape=(len(lo),numbers)).tocsr()
    lower=np.zeros(numbers);upper=np.ones(numbers)
    objective=np.zeros(numbers);integer=np.zeros(numbers)
    for j,c in enumerate(controls):
        integer[j]=1;objective[j]=c["cost"]
        if c["state"]=="required":lower[j]=1
        if c["state"]=="excluded":upper[j]=0
    reply=milp(objective,integrality=integer,bounds=Bounds(lower,upper),
               constraints=LinearConstraint(matrix,lo,hi),options={"mip_rel_gap":0.0})
    if reply.status==2:return None
    assert reply.success and abs(reply.fun-round(reply.fun))<1.e-5,reply.message
    return int(round(reply.fun))

def check(case,scenarios,result,opt):
    if result["status"]=="impossible":
        assert opt is None
        assert any(not row["options"] for row in result["obstacles"])
    if result["status"]=="optimal":
        assert opt is not None and result["lower"]==result["upper"]==opt
    if opt is not None:
        assert result["lower"] is not None and result["lower"]<=opt
    if result["upper"] is None:
        assert not result["selected"]
        return
    assert opt is not None and result["upper"]>=opt
    controls=case["controls"]
    plan=set(result["selected"])
    assert sum(controls[j]["cost"] for j in plan)==result["upper"]
    assert all(c["state"]!="required" or i in plan for i,c in enumerate(controls))
    assert all(controls[i]["state"]!="excluded" for i in plan)
    safe=set(k for i in plan for k in controls[i]["wires"])
    prevented=set(k for i in plan for k in controls[i]["events"])
    for duty,loss in scenarios:
        removed=set(k for i in loss if i not in prevented for k in case["events"][i]["wires"])-safe
        seen=set(duty["starts"])
        old=-1
        while len(seen)>old:
            old=len(seen)
            for k,a,b in case["edges"]:
                if k not in removed and a in seen:seen.add(b)
        assert seen.intersection(duty["ends"])


if __name__=="__main__":
    counts=Counter()
    with subprocess.Popen(["node","--input-type=module","-e",EXTRACT],stdout=subprocess.PIPE,text=True) as proc:
        for line in proc.stdout:
            case=json.loads(line)
            scenarios=list(trials(case))
            opt=price(case,scenarios)
            for role in ("answer","early"):
                result=case[role]
                check(case,scenarios,result,opt)
                counts[role+"/"+result["status"]]+=1
            counts[case["kind"]]+=1
            counts["flows"]+=len(scenarios)
        assert proc.wait()==0
    assert counts["nested"]==54 and counts["seeded"]==300
    assert counts["early/bounded"]>0 and counts["early/unknown"]>0
    assert counts["answer/optimal"]+counts["answer/impossible"]==354
    print(json.dumps(counts,sort_keys=True))
