// Independent checks for the decision planner. Generated cases use closed
// integer intervals. Sampling every integer and half integer exhausts their
// distinct nonempty cells without calling Fabric1's sweep or solver.
import {strict as assert} from "node:assert";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {resolve} from "node:path";
import {createJiti} from "jiti";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {commissioning}=load("@/domain/studio/decision/bench");
const {decision,analyzeDecision}=load("@/domain/studio/decision/simulate");
const {planner}=load("@/domain/studio/decision/policy");
const {position,commonAction}=load("@/domain/studio/decision/review");
const {cooling}=load("@/domain/studio/examples/cooling");
const {assemble}=load("@/domain/studio/assemble");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const range=n=>Array.from({length:n},(_,i)=>i);
const source=cooling();
const book=assemble(source);
const input=commissioning();
const rack=analyzeDecision(decision(book,input));
const errors={outlet:0,heat:0};
const trials=[];
for(const [i,w] of input.worlds.entries()){
  const c=w["rack.body.capacity"],g=w["loop.transfer"];
  function exact({load,speed},probe,prediction) {
    const heat=-load*Math.expm1(-g*speed*probe.at/c);
    const temp=probe.path==="outlet";
    const k=temp?"outlet":"heat",y=temp?293.15+heat/(g*speed):heat;
    for(const x of [prediction.normal,prediction.fine])errors[k]=Math.max(errors[k],Math.abs(y-x));
    return y;
  }
  const accepted=[];
  for(const [k,a] of input.actions.entries()) {
    const y=exact(a,input.target,rack.responses[i][k]);
    if(y>=input.target.min && y<=input.target.max)accepted.push(k);
  }
  assert.deepEqual(accepted,[i]);
  assert.equal(rack.matrix.actions[i],2**i);
  const readings=input.tests.map((probe,k)=>{
    const x=exact(probe.settings,probe,rack.signals[i][k]);
    const band=rack.matrix.probes[k].bands[i];
    assert(band.low<=x && x<=band.high);
    return x;
  });
  const verified=[];
  // Check every corner and centre of the independent error box. The solver
  // also tests arbitrary overlap endpoints in its continuous partition.
  for(const s of [-1,0,1])for(const t of [-1,0,1])for(const u of [-1,0,1]) {
    const offsets=[s,t,u],history=[];
    for(;;) {
      const v=position(rack,history);
      if(v.status==="common"){
        assert.equal(v.node.actions,2**i);
        assert(v.spent<=input.budget);
        verified.push(v.spent);break;
      }
      assert.equal(v.status,"test");
      const j=v.node.probe;
      history.push([j,readings[j]+offsets[j]*input.tests[j].tolerance]);
    }
  }
  trials.push({model:i,accepted,readings,checked:verified.length,maximumCost:Math.max(...verified)});
}
assert(errors.outlet<.001 && errors.heat<.001);

let seed=36593;
const draw=n=>Math.floor((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/2**32*n);
const counts={matrices:0,common:0,adaptiveOnly:0,lowerCost:0,sameCost:0,unresolved:0,subsets:0};
const cases=[];
function crosscheck(matrix,nChoices){
  const models=matrix.actions.map((_,k)=>k),choices=range(nChoices),tests=matrix.probes.map((_,k)=>k);
  const p=planner(matrix);
  // Represent outcome sets as explicit model arrays. Unavailable tests
  // cannot be booked in advance. They may be available on a later branch.
  const allowed=(state,test)=>state.every(i=>matrix.probes[test].bands[i]);
  const common=state=>choices.filter(k=>state.every(i=>matrix.actions[i]&(2**k)));
  function outcomes(state,j){
    const distinct=new Map();
    const bands=matrix.probes[j].bands;
    const points=range(15).map(k=>k/2);
    for(const x of points){
      const values=state.filter(i=>bands[i].low<=x&&bands[i].high>=x);
      if(values.length)distinct.set(values.join(","),values);
    }
    return [...distinct.values()];
  }
  function exhaustive(state,available) {
    if(common(state).length)return 0;
    let best=Infinity;
    for(const j of available) {
      if(!allowed(state,j))continue;
      const rest=available.filter(k=>k!==j);
      const after=outcomes(state,j).map(child=>exhaustive(child,rest));
      best=Math.min(best,matrix.probes[j].cost+Math.max(...after));
    }
    return best;
  }
  const cost=exhaustive(models,tests);
  assert.equal(p.solve(p.initial).cost??Infinity,cost);
  let panel=Infinity;
  for(let m=0;m<2**tests.length;m++) {
    const selected=tests.filter(j=>m&(2**j));
    if(!selected.every(j=>allowed(models,j)))continue;
    let states=[models];
    for(const j of selected)states=states.flatMap(state=>outcomes(state,j));
    if(states.every(state=>common(state).length))panel=Math.min(panel,selected.reduce((sum,j)=>sum+matrix.probes[j].cost,0));
  }
  assert.equal(p.fixed()?.cost??Infinity,panel);
  assert(cost<=panel);
  counts.matrices++;
  if(!Number.isFinite(cost))counts.unresolved++;
  else if(cost===0)counts.common++;
  else if(!Number.isFinite(panel))counts.adaptiveOnly++;
  else if(cost<panel)counts.lowerCost++;
  else counts.sameCost++;
  if(counts.matrices<=128)for(let m=1;m<2**models.length;m++){
    const expected=common(models.filter(k=>m&(2**k))).map(i=>"action_"+(i+1)).sort();
    const projected=commonAction({spec:{actions:choices},matrix},m);
    assert.equal(p.solve(m).actions,expected.reduce((v,k)=>v+2**(Number(k.slice(7))-1),0));
    cases.push({projected,expected});counts.subsets++;
  }
}
for(let i=0;i<2048;i++) {
  const n=2+draw(4),m=1+draw(4),choices=2+draw(3);
  crosscheck({actions:range(n).map(()=>1+draw(2**choices-1)),probes:range(m).map(()=>({
    cost:1+draw(6),bands:range(n).map(()=>{
      if(!draw(13))return null;
      const low=draw(6);return {low,high:low+draw(3)};
    })
  }))},choices);
}
for(let m=1;m<=rack.policy.initial;m++) {
  const expected=range(input.actions.length).filter(i=>(2**i)===m).map(i=>"action_"+(i+1));
  cases.push({projected:commonAction(rack,m),expected});
}
let pro=null;
if(process.env.INFORMATION_PRO_DIR) {
  const root=resolve(process.env.INFORMATION_PRO_DIR);
  const check=spawnSync("python3",["-IB","-c",`
import json,sys
sys.path.insert(0,sys.argv[1])
from informationpro.composition import evaluate
records=json.load(sys.stdin)
for row in records:
 r=evaluate(row["projected"])
 expected=row["expected"]
 assert r["external_action_authorized"] is False
 assert r["model"]==("feasible" if expected else "infeasible")
 assert r["details"]["partitions"][0]["admissible"]==expected
print(len(records))
`,root],{input:JSON.stringify(cases),encoding:"utf8"});
  assert.equal(check.status,0,check.stderr);
  assert.equal(Number(check.stdout),cases.length);
  const rev=spawnSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"});
  pro={commit:rev.status===0?rev.stdout.trim():null,comparisons:cases.length,inputs:hash(cases),externalAuthorization:false};
}
const start=position(rack);
console.log(JSON.stringify({schema:"fabric1.decision.review.v1",model:hash(source),spec:hash(input),
  assumptions:"Constant input, reset before each trial, independent bounded errors. Synthetic model only.",
  comparisons:counts,informationPro:pro,runs:rack.runs,worst:start.node.cost,fixed:start.fixed.cost,errors,trials},null,2));
