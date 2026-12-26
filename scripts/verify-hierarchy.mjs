// Deterministic, offline synthetic load study. Run from the repository root.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import assert from "node:assert/strict";

const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {composeSystems,outline,shape}=get("@/domain/cloud/hierarchy");
const {planOf, inputsFor}=get("@/domain/cloud/plan");
const {screen,MODEL_VERSION}=get("@/domain/cloud/evaluation");
const {startProject,transition,finalize}=get("@/domain/cloud/runtime");
const {packet}=get("@/domain/cloud/records");
const versions=[];
const publish=(content)=>{
  const v={id:"bp_"+(versions.length+1).toString(16).padStart(32,"0"),state:"published",pins:{},...content};
  versions.push(v);
  return v;
};
const item=(id,needs,durationMs)=>({id,title:id,needs,durationMs,costMicros:1000,failureRate:0.015});
const source=publish({plan:planOf({name:"Evidence review",goal:"Reproduce an estimate and test its sensitivity.",
  tasks:[item("sample",[],1000),item("verify",["sample"],4000),item("vary",["sample"],3000),item("summarize",["verify","vary"],2000)]})});
const join=(name,units,links)=>publish(composeSystems({name,goal:"Produce independent findings.",
  wiring:{parts:units.map(([id,v])=>({id,version:v.id})),links}},versions));
const pair=join("Blinded pair",[["a",source],["b",source]],[{from:"a",to:"b",mode:"wait"}]);
const fleet=join("Review fleet",Array.from({length:16},(_,i)=>["pair"+(i+1),pair]),[]);
const {plan,hierarchy}=fleet;
const view=outline(plan,hierarchy);
assert.equal(plan.tasks.length,128);
assert.equal(view.children.length,16);
assert.equal(view.scope.reserveMicros,256000);
assert.deepEqual(shape(hierarchy),{instances:48,depth:2});
const profile=(parallelism,budgetMicros=256000,deadlineMs=3600000)=>({
  ...plan,policy:{...plan.policy,parallelism,budgetMicros,deadlineMs}
});
const summarize=(test,seed,samples=256)=>{
  const r=screen(test,seed,samples);
  return {slots:test.policy.parallelism,passed:r.passed,samples,lower95:Number(r.interval.lower.toFixed(4)),
    p95Ms:r.p95Ms,costPerPassMicros:r.perSuccessMicros,attempts:r.attempts};
};
const fitSeed=91237,testSeed=120046;
const rates=[1,2,4,8,16,24,32];
const candidates=rates.map(n=>summarize(profile(n),fitSeed));
const best=Math.min(...candidates.map(r=>r.p95Ms));
const selected=candidates.find(r=>r.lower95>=0.9 && r.p95Ms<=1.02*best);
assert.ok(selected);
const test=rates.map(n=>summarize(profile(n),testSeed));
const confirmed=test.find(r=>r.slots===selected.slots);
const short=summarize(profile(selected.slots,256000,25000),testSeed);
const tight=summarize(profile(selected.slots,128000),testSeed);
assert.ok(confirmed.p95Ms<test[0].p95Ms && tight.passed<confirmed.passed && short.passed<confirmed.passed);

// Execute the release without a model. Check the actual inputs, outputs and meter
// on each successful receipt. The simulation above and this execution are separate.
let at=1;
const context=()=>({actor:{id:"test",type:"agent"},at:at++,plan});
const project=startProject({id:"demo",version:fleet.id,input:"Common question"},context());
let barriers=0;
for(const t of plan.tasks) {
  const claim=transition(project,{op:"claim",taskId:t.id,leaseSeconds:120},context());
  assert.equal(claim.taskId,t.id);
  finalize(project,plan,[],at);
  const work=packet(project,plan,t.id,hierarchy);
  assert.equal(work.inputs.length,inputsFor(t).length);
  if(t.waitOnly?.length) {
    assert.equal(work.inputs.length,0);
    assert.ok(work.instance.path.endsWith(".b"));
    barriers++;
  }
  transition(project,{op:"report",taskId:t.id,attempt:work.attempt,success:true,
    result:"Received "+work.inputs.length+" results",costMicros:800,usage:{inputTokens:10,outputTokens:3}},context());
  finalize(project,plan,[],at);
}
const final=outline(plan,hierarchy,"",project);
assert.equal(project.state,"completed");
assert.equal(barriers,16);
assert.equal(final.scope.observed.usage.receipts,128);
assert.equal(final.scope.observed.spentMicros,final.children.reduce((n,c)=>n+c.observed.spentMicros,0));
const report={model:MODEL_VERSION,synthetic:true,fitSeed,testSeed,structure:shape(hierarchy),
  rule:"Smallest slot count with a training Wilson lower bound of at least 0.90 and p95 within 2% of the fastest.",
  candidates,selected:selected.slots,test,confirmed,shortDeadline25s:short,onePassBudget:tight,
  trials:256*(2*rates.length+2),executed:{barriers,...final.scope.observed}};
console.log(JSON.stringify(report,null,2));
