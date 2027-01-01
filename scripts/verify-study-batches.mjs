// Deterministic model-based exercise of the same admission logic as the UI.
// Each virtual transport delay advances the microtask queue, not a real clock.
import assert from "node:assert/strict";
import {runBatch,planBatch,remainingBatch} from "../integrations/fabric1/batch.mjs";
let state=273189104;
function draw(n){state=(Math.imul(state,1664525)+1013904223)>>>0;return Math.floor(n*state/4294967296);}
const format="fabric1.study-batch.v1";
const mix=[70,20,10],shift=10;
const hex=(n,w=32)=>n.toString(16).padStart(w,"0");
const version=i=>"bp_"+hex(i),report=i=>"ev_"+hex(i),source=id=>parseInt(id.slice(3),16);
const options=i=>({trials:128,seed:i,objective:"balanced"});
const advance=s=>(s+0x9e3779b9)>>>0;
function fixture(n){
  const items=Array.from({length:n},(_,k)=>{
    const i=k+1,id="J"+i;
    const common={name:id,goal:"Private request "+i,policy:{target:.9}};
    switch(i%4){
      case 0:return {id,source:{version:version(i),report:report(i)}};
      case 1:return {id,source:{version:version(i)},options:options(i)};
      case 2:return {id,source:{design:common},options:options(i)};
      default:return {id,source:{assembly:{...common,wiring:{parts:[{id:"inner",version:version(i)}]}}},options:options(i)};
    }
  });
  return {format,items,mix,shift};
}
function reading(j,comparisons){
  const fresh=j>1000,i=fresh?j-1000:j;
  const changed=!fresh&&i%5!==1;
  const held=!fresh&&i%5===0;
  const boundary={path:1,atCenter:.97,least:held?.89:.94,mix:[60,30,10],shiftLimit:held?9:20,supported:held?0:1,missed:0};
  const seed=i%4===2?advance(i):i;
  return {engine:"fabric1.operating-mix.v1",source:version(j),report:report(j),versionState:"draft",
    current:boundary,proposed:boundary,paths:1,cells:changed?6:3,gains:0,losses:0,target:.9,
    state:held?"uncertain":"supported",verdict:held?"uncertain":changed?"review":"unchanged",
    trials:256,perCell:256,mix,shift,comparisons,expected:hex(j,64),
    schedule:{...options(i),seed:fresh?advance(seed):seed},
    ...(fresh?{from:{version:version(i),report:report(i),expected:hex(i,64)}}:{}),
    ...(changed&&!held?{proposal:{report:report(i),stress:{mix,shift,comparisons,expected:hex(i,64)}}}:{})};
}
function response(method,args,comparisons){
  if(method==="evaluate_system"){
    const i=source(args.version);
    return {id:report(i),version:args.version,...options(i)};
  }
  if(method==="design_system"||method==="draft_system"){
    const i=Number(args.name.slice(1));
    return {version:version(i),state:"draft",...(method==="design_system"?{report:report(i),warnings:[]}:{} )};
  }
  if(method==="get_evaluation"){
    assert.deepEqual(args.stress,{mix,shift,comparisons});
    return reading(source(args.report),comparisons);
  }
  assert.equal(method,"refine_system");
  const i=source(args.report);
  assert.deepEqual(args,reading(i,comparisons).proposal);
  return {version:version(i+1000),state:"draft",evaluation:{id:report(i+1000),version:version(i+1000),
    trials:128,lower:.95,regressions:0,passed:127,verdict:"review"}};
}

const traceMode=process.argv.includes("--ledger");
async function exercise(input,{draft,budget,parallel,pause,limit}){
  const signal=new AbortController(),started=new Set();
  let attempts=0,active=0,peak=0,faults=0,finishes=0,problem,high=0,afterPause=0;
  const comparisons=input.comparisons??2*input.items.length;
  const events=[],ledger=[];
  const planned=planBatch(input,draft);
  const holds=new Map();
  let used=0,reserved=0,stopped=false;
  function record(event,amount=0){
    if(traceMode)ledger.push([event,amount,used,reserved,holds.size].join(","));
  }
  function stop(){
    if(stopped)return;
    stopped=true;
    record(4);
  }
  const run=await runBatch(input,async(method,args)=>{
    if(signal.signal.aborted)afterPause++;
    if(method==="refine_system"&&!draft)faults++;
    const n=++attempts;
    active++;
    peak=Math.max(peak,active);
    try{
      const delay=draw(11);
      for(let tick=0;tick<delay;tick++)await Promise.resolve();
      if(n===limit)throw Object.assign(new Error("rate_limited"),{retryAfterSeconds:31});
      if(n===pause){signal.abort();stop();}
      try{return response(method,args,comparisons);}
      catch(e){problem=e;throw e;}
    }finally{active--;}
  },{draft,budget,parallel,signal:signal.signal,onEvent:e=>{
    if(e.stage==="start"){
      const cost=planned.items[e.index].maximum;
      holds.set(e.id,cost);
      reserved+=cost;
      record(1,cost);
    }
    if(e.stage==="call"){
      if(stopped||!(holds.get(e.id)>0))faults++;
      holds.set(e.id,holds.get(e.id)-1);
      used++;reserved--;
      record(2);
    }
    if(e.stage==="finish"){
      if(e.status==="stopped")stop();
      const unused=holds.get(e.id);
      holds.delete(e.id);
      reserved-=unused;
      record(3,unused);
    }
    if(used!==e.calls||reserved!==e.reserved||reserved<0||holds.size>parallel)faults++;
    high=Math.max(high,e.calls+e.reserved);
    if(e.reserved<0||e.calls<0||e.calls+e.reserved>budget)faults++;
    if(e.stage==="start"){
      if(started.has(e.id))faults++;
      started.add(e.id);
    }
    if(e.stage==="finish")finishes++;
    if(e.checkpoint)e.checkpoint.shift=99;
    events.push(e.stage);
  }});
  if(problem)throw problem;
  assert.equal(faults,0);
  assert.equal(afterPause,0);
  assert.equal(run.calls,attempts);
  assert.equal(used,attempts);
  assert.equal(reserved,0);
  assert.equal(holds.size,0);
  assert.ok(peak<=parallel&&run.peak<=parallel);
  assert.equal(active,0);
  assert.ok(attempts<=budget&&attempts<=run.maximum&&high<=budget);
  assert.equal(started.size,finishes);
  assert.equal(run.comparisons,comparisons);
  assert.equal(run.rows.length,input.items.length);
  assert.equal(run.rows.some(row=>row.status==="running"),false);
  assert.ok(!JSON.stringify(run).includes("Private request"));
  assert.equal(events.filter(v=>v==="call").length,attempts);
  if(pause&&attempts>=pause)assert.equal(run.status,"paused");
  else if(limit&&attempts>=limit){
    assert.equal(run.status,"stopped");
    assert.equal(run.retryAfterSeconds,31);
  }else{
    assert.ok(["complete","limited"].includes(run.status),JSON.stringify(run.rows.find(r=>r.status==="stopped")));
    for(const row of run.rows){
      if(!started.has(row.id)){
        assert.equal(row.status,"pending");
        continue;
      }
      const r=Number(row.id.slice(1))%5;
      assert.equal(row.status,r===0?"held":r===1?"current":draft?"confirmed":"proposal");
    }
    if(run.status==="complete")assert.equal(finishes,input.items.length);
    else{
      const left=await remainingBatch(input,run);
      assert.equal(left.items.length,run.rows.length-finishes);
      assert.equal(planBatch(left,draft).comparisons,comparisons);
      assert.ok(planBatch(left,draft).items.every(j=>j.maximum>budget-attempts));
    }
  }
  if(traceMode)console.log([[budget,parallel,attempts].join(","),...ledger].join(";"));
  return {calls:attempts,items:started.size,slots:run.rows.length,peak,status:run.status};
}

const totals={runs:0,calls:0,items:0,slots:0,peak:0,complete:0,limited:0,paused:0,stopped:0};
async function study(items,options){
  const r=await exercise(items,options);
  totals.runs++;totals.calls+=r.calls;totals.items+=r.items;totals.slots+=r.slots;
  totals.peak=Math.max(totals.peak,r.peak);
  totals[r.status]++;
}
for(const draft of [false,true])for(let parallel=1;parallel<=4;parallel++){
  const input=fixture(32);
  for(let budget=1;budget<=160;budget++)await study(input,{draft,budget,parallel});
  for(let i=1;i<=60;i++){
    const config={draft,budget:160,parallel};
    await study(input,{...config,pause:i});
    await study(input,{...config,limit:i});
  }
}
for(let n=1;n<=32;n++)for(let k=0;k<16;k++)
  await study(fixture(n),{draft:!!draw(2),budget:1+draw(160),parallel:1+draw(4)});
assert.equal(totals.runs,2752);
(traceMode?console.error:console.log)(JSON.stringify(totals));
