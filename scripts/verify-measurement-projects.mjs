// Independent branch, resource and execution checks. Uses only a local
// synthetic example, a reviewed Systems Pro checkout and deterministic time.
// SYSTEMS_PRO=/path/to/systems-pro node scripts/verify-measurement-projects.mjs
import {strict as assert} from "node:assert";
import {createHash} from "node:crypto";
import {spawnSync} from "node:child_process";
import {resolve} from "node:path";
import {createJiti} from "jiti";
const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {commissioning}=get("@/domain/studio/decision/bench");
const {cooling}=get("@/domain/studio/examples/cooling");
const {assemble}=get("@/domain/studio/assemble");
const {snapshot}=get("@/domain/studio/release");
const {checkDecision}=get("@/domain/studio/decision/simulate");
const {dispatchPlan,planDigest}=get("@/domain/cloud/measurement-plan");
const {startProject,transition,status,finalize,advanceClock}=get("@/domain/cloud/runtime");
const {packet}=get("@/domain/cloud/records");
const {pathsOf}=get("@/domain/cloud/paths");
const {assessEnvelope,proObligations}=get("@/domain/cloud/envelope");
const {composeSystems}=get("@/domain/cloud/hierarchy");
const {linePlan}=get("@/domain/cloud/plan");
const a=assemble(cooling()),release=await snapshot(a);
const {spec}=checkDecision(a,commissioning());
const expected=await planDigest(release.id,spec);
const {plan,measuring}=await dispatchPlan(release,{source:release.id,expected});
const version="bp_"+"a".repeat(32);
const sha=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Find the compatible worlds by scanning actual closed endpoints and one
// interior point per gap. No calls to the policy solver or interval sweep.
const pointSet=bands=>{
  const cuts=[...new Set(bands.flatMap(([,lo,hi])=>[lo,hi]))].sort((a,b)=>a-b);
  return [cuts[0]-1,...cuts.flatMap((x,i)=>i?[.5*(cuts[i-1]+x),x]:[x]),cuts.at(-1)+1];
};
const kept=(bands,x)=>bands.filter(([,lo,hi])=>lo<=x && x<=hi).map(([i])=>i);
const mark=worlds=>"M"+worlds.map(i=>i+1).join("_");
const observer={id:"reader",type:"agent"},person={id:"reviewer",type:"user"};
function setup(index,system=plan) {
  const id="prj_"+index.toString(16).padStart(32,"0");
  const ctx={actor:observer,at:100000,plan:system};
  const p=startProject({id,input:"authorized records",version},ctx);
  const info=()=>status(p,system,ctx.at);
  const run=(cmd,dt=17,actor=observer)=>{
    ctx.at+=dt;
    advanceClock(p,ctx);
    const change=transition(p,cmd,{...ctx,actor});
    finalize(p,system,[],ctx.at);
    return change;
  };
  const claim=(measurement=true)=>{
    const c=run({op:"claim",leaseSeconds:15,measurement,readOnly:true});
    assert.equal(c.type,"claimed");
    const w=packet(p,system,c.taskId);
    if(measurement){
      assert.deepEqual(w.inputs,[]);
      assert(!w.routes && !w.measurement.bands);
      assert.equal(w.measurement.ticket,[id,w.taskId,c.attempt].join("."));
    }
    return w;
  };
  const report=(w,x)=>{
    const {at,timeUnit,unit,ticket,test}=w.measurement;
    return {op:"report",taskId:w.taskId,attempt:w.attempt,costMicros:250,success:true,
      result:JSON.stringify({ticket,at,unit,timeUnit,trial:"s"+test,evidence:"v"+test,value:x})};
  };
  return {ctx,p,info,run,claim,report};
}
const paths=new Set(),trials=[];
const coverage={checks:0,reviews:0,outside:0,accepted:0,maxCredits:0};
function walk(history) {
  const {p,claim,run,info,report}=setup(++coverage.checks);
  const path=[];
  let spent=0,remaining=[0,1,2,3];
  for(const value of history) {
    const w=claim(),t=plan.tasks.find(t=>t.id===w.taskId);
    const {bands,test,cost}=t.measurement;
    assert.deepEqual(bands.map(([i])=>i),remaining);
    spent+=cost;
    assert(spent<=spec.budget);
    remaining=kept(bands,value);
    const change=run(report(w,value));
    if(!remaining.length) {
      assert.equal(change.type,"failed");assert.equal(p.state,"failed");
      assert.equal(info().reviews.length,0);assert(!p.work.finding.result);
      coverage.outside++;
      return;
    }
    assert.equal(p.work[t.id].route,mark(remaining));
    path.push([test,remaining]);coverage.accepted++;
  }
  coverage.maxCredits=Math.max(coverage.maxCredits,spent);
  if(info().reviews.length) {
    const [taskId]=info().reviews;
    assert.equal(remaining.length,1);
    assert.equal(info().reviews.length,1);
    assert.equal(plan.tasks.find(t=>t.id===taskId).title,"Review A"+(remaining[0]+1));
    run({op:"decide",taskId,approve:true,result:"Verified "+taskId},20,person);
    assert.equal(p.state,"completed");
    assert.deepEqual([p.work.finding.joinedFrom,p.work.finding.attempt,p.work.finding.charged],[taskId,0,0]);
    coverage.reviews++;paths.add(taskId);
    trials.push({path,history,taskId,spent});
    return;
  }
  const next=plan.tasks.find(t=>t.id===info().ready[0]);
  assert(next.measurement && history.length<spec.tests.length);
  for(const value of pointSet(next.measurement.bands))walk([...history,value]);
}
walk([]);
assert.equal(paths.size,pathsOf(plan).length);
assert.equal(coverage.maxCredits,measuring.credits);

// Four closed-form thermal responses supply independent synthetic readings.
// Use separate operations for each uncertainty and no simulation output.
const thermal=(i,t,settings)=>{
  const c=spec.worlds[i]["rack.body.capacity"],g=spec.worlds[i]["loop.transfer"];
  const rate=g*settings.speed;
  const removed=settings.load * (1-Math.exp(-rate*t.at/c));
  return t.path==="outlet"?293.15+removed/rate:removed;
};
for(const [i] of spec.worlds.entries()) {
  const allowed=spec.actions.map((u,k)=>[k,thermal(i,spec.target,u)])
    .filter(([,x])=>x>=spec.target.min&&x<=spec.target.max);
  assert.deepEqual(allowed.map(([k])=>k),[i]);
}
const saved={id:version,plan,pins:{},state:"published"};
const downstream={...saved,id:"bp_"+"b".repeat(32),plan:linePlan({name:"Summary",goal:"Prepare a summary."})};
const portfolio=mode=>composeSystems({
  name:"Laboratory",goal:"Record confirmed measurements.",
  wiring:{parts:[{id:"trials",version},{id:"summary",version:downstream.id}],links:[{from:"trials",to:"summary",mode}]}
},[saved,downstream]);
const systems=[portfolio("results"),portfolio("wait")];
const seed=173831;
let state=seed;
const random=()=>((state=Math.imul(state,1664525)+1013904223)>>>0)/2**32;
const stats={seed,projects:4096,readings:0,retries:0,stale:0,disagreements:0,accepted:0,denied:0,
  waitOnly:0,forwarded:0,microdollars:0,credits:0,maxCredits:0,models:[0,0,0,0]};
for(let i=0;i<stats.projects;i++) {
  const world=Math.floor(random()*4),mode=i%2;
  const sys=systems[mode].plan;
  const {ctx,p,info,claim,report,run}=setup(i+10000,sys);
  let cost=0,credits=0;
  stats.models[world]++;
  while(!info().reviews.length) {
    let work=claim();
    const j=work.measurement.test,s=spec.tests[j];
    const x=thermal(world,s,s.settings)+(2*random()-1)*s.tolerance;
    if(random()<.16) {
      const prior=report(work,x);
      ctx.at+=16000;
      assert.equal(advanceClock(p,ctx)[0].type,"expired");
      cost+=work.costLimitMicros;
      work=claim();
      assert.equal(work.attempt,2);stats.retries++;
      assert.throws(()=>run({...prior,attempt:2}),/ticket|claim/);
      stats.stale++;
    }
    run(report(work,x),Math.floor(1+random()*9000));
    cost+=250;credits+=s.cost;stats.readings++;
    assert.equal(info().spent,cost);assert.equal(p.state,"running");
    assert(credits<=spec.budget);
  }
  const [taskId]=info().reviews;
  const verdict=sys.tasks.find(t=>t.id===taskId).title;
  if(verdict!=="Review A"+(world+1))stats.disagreements++;
  assert.equal(verdict,"Review A"+(world+1));
  const approve=random()>.13;
  run({op:"decide",taskId,approve,result:"Reviewed record "+i},30000+Math.floor(random()*115000),person);
  if(approve) {
    const next=claim(false);
    if(mode) {assert.deepEqual(next.inputs,[]);stats.waitOnly++;}
    else{
      assert.equal(next.inputs.length,1);
      assert.equal(next.inputs[0].output,"Reviewed record "+i);stats.forwarded++;
    }
    run({op:"report",taskId:next.taskId,attempt:1,costMicros:1800,success:true,result:"Reviewed."});
    cost+=1800;assert.equal(p.state,"completed");stats.accepted++;
  } else {
    assert.equal(p.state,"failed");assert(!p.work[sys.tasks.at(-1).id].attempt);stats.denied++;
  }
  assert.equal(info().spent,cost);assert.equal(info().reserved,0);
  stats.credits+=credits;stats.microdollars+=cost;
  stats.maxCredits=Math.max(stats.maxCredits,credits);
}

const repo=process.env.SYSTEMS_PRO;
assert(repo,"Set SYSTEMS_PRO to a reviewed Systems Pro checkout.");
const pin="2a43ecd143eb8410d6435496d3a6e59139937e8f";
const git=(...args)=>spawnSync("git",["-C",repo,...args],{encoding:"utf8"});
assert.equal(git("rev-parse","HEAD").stdout.trim(),pin);
assert.equal(git("diff","--quiet","HEAD","--","scripts/compose.py").status,0);
const cases=[];
for(const [index,s] of [{plan},...systems].entries()) {
  for(const leases of [1,2,3,4,5,6]){
    const limits={reviews:1,leases,actions:0,budgetMicros:leases*10000};
    const result=assessEnvelope(s.plan,s.hierarchy,limits);
    for(const row of result.paths)for(const basis of ["initial","reserve"]) {
      const n=(row.decisions.length+Number(index>0))*(basis==="reserve"?2:1);
      const totals={leases:n,usd_micros:10000*n,human_reviews:1,external_actions:0};
      const record=proObligations(s.plan,version,limits,row.path,basis);
      assert.equal(row[basis].ok,n<=leases);
      cases.push({totals,record,ok:n<=leases});
    }
  }
}
const driver=`
import sys,json,importlib.util
s=importlib.util.spec_from_file_location("systems",sys.argv[1])
m=importlib.util.module_from_spec(s)
s.loader.exec_module(m)
for c in json.load(sys.stdin):
    result=m.evaluate(c["record"])
    assert result["external_action_authorized"] is False
    assert result["details"]["combined"]["known_demand"]==c["totals"]
    assert (result["status"]=="review")==c["ok"]
`;
const check=spawnSync("python3",["-B","-c",driver,resolve(repo,"scripts/compose.py")],{input:JSON.stringify(cases),encoding:"utf8"});
assert.equal(check.status,0,check.stderr);
console.log(JSON.stringify({
  model:expected,compiled:sha(plan),scope:"Deterministic in-process examples. Simulated evidence, leases, decisions, charges and clocks. No network or hardware.",
  coverage:{...coverage,paths:paths.size,history:sha(trials)},
  nested:stats,systemsPro:{pin,checks:cases.length,passed:cases.filter(c=>c.ok).length,expectedHolds:cases.filter(c=>!c.ok).length}
},null,2));
