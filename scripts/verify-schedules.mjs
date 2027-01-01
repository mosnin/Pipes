// Check the generic scheduler against the independent serial generator
// in verify-memory.mjs and a closed-form solution for the press model.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const studio=id=>load("@/domain/studio/"+id);
const {example}=studio("examples");
const {assemble}=studio("assemble");
const {study}=studio("study");
const {burstOrders,pressOrders,repeating}=studio("schedules/seed");
const {keepOrder,replayOrder}=studio("schedules/case");
const {generateSchedules}=studio("schedules/family");
const {diagnose}=studio("resolution");

const press=assemble(example("shifts"));
const shifts=study(press,{schedules:pressOrders(),finer:true});
// Each turn adds a pulse of (3570 - 2200) W at offsets .5 through
// .9 if it overlaps. Between pulse endpoints the excess decays for 2 s.
// The clamp draws 60 W per press for 1.6 s. Each ram runs for .6 s.
const jump=1370*2.5*(1-Math.exp(-.4/2.5));
const energy=4*(2*60*1.6+(1600+1850)*.6);
const times=[0,0],thermal=[];
for(let i=0;i<16;i++) {
  const word=Array.from({length:4},(_,k)=>i & (1<<k) ? "B":"A").join("");
  let h=0,peak=0;
  for(const turn of word) {
    h=h*Math.exp(-2/2.5)+(turn==="A"?jump:0);
    peak=Math.max(peak,h);
  }
  const safe=peak<=650;
  assert.equal(safe,!word.includes("AA"));
  const power=word.includes("A")?3570:1970;
  const rows=shifts.trials.filter(t=>t.scenario===i);
  assert.equal(rows.length,4);
  for(const t of rows) {
    const [watts,work,measured]=t.observations;
    const error=Math.abs(peak-measured);
    times[+(t.phase==="finer")]=Math.max(times[+(t.phase==="finer")],error);
    assert.equal(watts,power);
    assert.ok(Math.abs(work-energy)<1e-7);
    assert.ok(error<1e-6);
    assert.equal(t.complete,safe);
    assert.equal(t.timing[0][0],safe?"pass":"fail");
    assert.equal(t.events.steps.length,42);
    assert.equal(t.events.misses.length,0);
    assert.equal(t.budgets,0);
    const extra=diagnose(press,shifts,shifts.trials.indexOf(t));
    assert.equal(extra.refined.shift<1e-10,true);
    assert.ok(extra.refined.drift<1e-9);
    assert.equal(extra.totalBreaches,Number(!safe));
  }
  thermal.push({word,peak,power,safe});
}
const pressResult={orders:16,simulations:64,energy,limit:650,passed:thermal.filter(t=>t.safe).length,
  note:"Synthetic energy index in J. Maximum absolute errors against the pulse solution at dt and dt/2. Third-step diagnostics rerun every trial.",
  errors:times,designs:shifts.schedules.designs,thermal};
assert.equal(pressResult.passed,8);

const source=assemble(example("bursts")),orders=burstOrders();
const recorded=JSON.parse(readFileSync("docs/product/review/event-memory.json","utf8")).redesign;
const schedules=generateSchedules(source,orders);
for(const {index,lanes,exercise} of schedules.orders) {
  const counts=[0,0];
  for(const [k,lane] of lanes.entries()) {
    assert.equal(lane,(index>>k)&1);
    const site=lane?"east":"west";
    const service=["language","vision","planning"][counts[lane]++%3];
    const part=exercise.commands.slice(k*3,k*3+3);
    assert.deepEqual(part.map(t=>t.event),["grant_"+service,service+".score","return_"+service].map(e=>site+"."+e));
    assert.deepEqual(part.map(t=>Math.round(10*t.at)),[1,6,8].map(t=>10*k+t));
  }
}

const policy=({order,preference,counter})=>({cycle:(order==="grouped"?orders.candidate:orders.reference).cycle,preference,counter});
let passes=0;
for(let i=0;i<recorded.results.length;i+=2) {
  const [left,right]=recorded.results.slice(i,i+2);
  const data=study(source,{schedules:{...orders,reference:policy(left),candidate:policy(right)}});
  for(const [id,expected] of [left,right].entries()) {
    const rows=data.trials.filter(t=>t.candidate===id);
    assert.equal(rows.length,64);
    assert.deepEqual(rows.filter(t=>t.complete).map(t=>"s"+t.scenario),expected.passed);
    const actual=data.schedules.designs[id];
    for(const prop of ["guards","states","first","returnWithin","longestGap"])assert.equal(actual[prop],expected[prop]);
    assert.equal(actual.misses,expected.missed);
    passes+=actual.passes;
  }
}
assert.equal(passes,recorded.passed);
const screen=study(source,{schedules:orders});
const split=[];
for(const start of [0,1]) {
  const data=study(source,{schedules:{...orders,prefix:[start]},finer:true});
  assert.equal(data.confirmed,true);
  for(const t of data.trials) {
    const index=(t.scenario-(t.phase==="finer"?6:0))*2+start;
    const prior=screen.trials.find(u=>u.scenario===index&&u.candidate===t.candidate);
    assert.equal(t.complete,prior.complete);
    assert.deepEqual(t.events,prior.events);
    if(t.pair)assert.ok(t.pair.reasons.every(r=>r==="criteria"));
  }
  split.push({start,passes:data.schedules.designs.map(d=>d.passes),gains:data.schedules.gains.length,drift:data.largestDrift});
}
const failures=screen.trials.filter(t=>!t.complete);
assert.equal(failures.length,45);
const witnesses=failures.map(t=>{
  const {trace,reason}=replayOrder(source,screen,t.scenario,0);
  assert.equal(reason.reason,"guard");
  const {event,time}=trace[reason.step];
  return {order:t.scenario,event,time};
});

// Counterexample-guided iterations. Pick witnesses using only the current
// reference failures. Every resulting pass count is on a now-exposed set.
const iterations=[];
for(const strategy of ["first","largest","last","middle"]) {
  let a=source,d=screen;
  const history=[];
  for(let round=0;round<=2;round++) {
    const remaining=d.trials.filter(t=>!t.complete&&t.candidate===0);
    const witness=strategy==="last"?remaining.at(-1):strategy==="middle"?remaining[Math.floor(remaining.length/2)]:
      strategy==="largest"?remaining.sort((x,y)=>y.events.misses.length-x.events.misses.length)[0]:remaining[0];
    const ref=d.schedules.designs[0];
    const {passes,misses,guards,states,first,returnWithin,longestGap}=ref;
    assert.equal(d.schedules.overlap.length,round);
    assert.equal(d.schedules.designs[1].passes,64);
    assert.ok(d.schedules.overlap.every(i=>!remaining.some(t=>t.scenario===i)));
    history.push({passes,misses,guards,states,first,returnWithin,longestGap,overlap:d.schedules.overlap});
    if(!witness||round===2)break;
    const id="witness_"+witness.scenario;
    a=assemble(keepOrder(a,d,witness.scenario,id));
    d=study(a,repeating(d,id));
  }
  iterations.push({strategy,history});
}
console.log(JSON.stringify({
  scope:"Simulated systems only. Check all orders independently. The second and later fleet rounds reuse test cases and are diagnostic.",
  press:pressResult,
  fleet:{orders:64,designs:recorded.results.length,matched:recorded.checks,passes,
    first:screen.schedules.designs,paired:split,witnesses,iterations}
},null,2));
