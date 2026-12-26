// Offline, deterministic paired interventions in the same assembled model.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import assert from "node:assert/strict";

const get=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=get("@/domain/studio/assemble");
const {example}=get("@/domain/studio/examples");
const {evaluate}=get("@/domain/studio/evaluate");
const {explore}=get("@/domain/studio/states");
const {releaseId}=get("@/domain/studio/release");
const a=assemble(example("standby")),g=explore(a);
assert.ok(g.complete && g.ok);
const resistance=[.53,.56,.6,.64,.68,.72],load=[2.25,2.75,3.25,3.75,4];
const scenarios=["cutout","reactive","recurring"];
const metric=s=>a.goals.findIndex(x=>x.name===s && x.scope==="");
const round=v=>Number(v.toPrecision(7));
function test(scenario,r,l,available,extra={}) {
  const controls={"primary.motor.armature.r":r,"shaft.load":l,available,...extra};
  const m=evaluate(a,controls,false,false,scenario),f=evaluate(a,controls,true,false,scenario);
  const x=m.events.attempts,y=f.events.attempts;
  const same=x.length===y.length && x.every(({command,result},i)=>command===y[i].command && result===y[i].result);
  const shift=same ? Math.max(0,...x.map((t,i)=>Math.abs(y[i].time-t.time))) : null;
  const drift=Math.max(...m.readings.map(({value},i)=>{
    const v=f.readings[i].value;
    return Math.abs(value-v)/Math.max(1e-12,Math.abs(value),Math.abs(v));
  }));
  const failed=new Set();
  for (const row of [m,f]) {
    if (row.events.missed.length) failed.add("command");
    if (row.events.violations.length) failed.add("forbidden mode");
    if (row.negatives.length) failed.add("negative stock");
    for (const reading of row.readings) if (reading.pass===false) failed.add(reading.name);
  }
  if (!same || shift>a.book.time.dt+1e-10) failed.add("timing or order");
  if (drift>.01) failed.add("numerical drift");
  const magnitude=Math.max(...[m,f].flatMap(u=>["primary","reserve"].map(k=>
    u.run.series[k+".motor.armature.current"].reduce((p,v)=>Math.max(p,Math.abs(v)),0))));
  if (magnitude>56) failed.add("absolute current");
  const read=key=>round(m.readings[metric(key)].value);
  return {r,l,available,pass:!failed.size,failed:[...failed],shift:shift===null?null:round(shift),drift:round(drift),
    calls:x.filter(item=>item.event==="trip" && item.result==="fired").length,stops:x.filter(item=>item.event==="disconnect" && item.result==="fired").length,
    peakMagnitude:round(magnitude),tracking:read("Tracking error"),loss:read("Combined copper loss")};
}
function stats(cases) {
  const failures={};
  for (const t of cases) for (const key of t.failed) failures[key]=(failures[key]??0)+1;
  return {tested:cases.length,passed:cases.filter(t=>t.pass).length,failures,
    minTrips:Math.min(...cases.map(t=>t.calls)),maxTrips:Math.max(...cases.map(t=>t.calls)),reserveFaults:cases.filter(t=>t.stops>0).length,
    highestMagnitude:Math.max(...cases.map(t=>t.peakMagnitude)),highestTrackingError:Math.max(...cases.map(t=>t.tracking)),
    firstMiss:cases.find(t=>!t.pass)};
}
function effects(ref,design,key) {
  const delta=design.map((v,i)=>v[key]-ref[i][key]).sort((a,b)=>a-b);
  return {lower:delta.filter(x=>x<0).length,higher:delta.filter(x=>x>0).length,unchanged:delta.filter(x=>x===0).length,
    median:round((delta[delta.length/2]+delta[delta.length/2-1])/2),range:[round(delta[0]),round(delta.at(-1))]};
}
const report={version:await releaseId(a.book),clock:a.book.time,systems:a.scopes.size,reachable:g.nodes.length,rules:g.findings.length,
  grid:{resistance,load},assumedStandbyResistance:a.controls.get("reserve.motor.armature.r"),cases:[]};
for (const scenario of scenarios) {
  const rows=[[],[]];
  for (const r of resistance) for (const l of load) for (const v of [0,1]) rows[v].push(test(scenario,r,l,v));
  const [ref,design]=rows;
  const result={scenario,withoutStandby:stats(ref),withStandby:stats(design),trackingChange:effects(ref,design,"tracking"),
    lossChange:effects(ref,design,"loss"),gain:design.filter((t,i)=>t.pass && !ref[i].pass).length,
    regression:design.filter((t,i)=>!t.pass && ref[i].pass).length};
  report.cases.push(result);
  console.error(scenario,"without",result.withoutStandby.passed,"with",result.withStandby.passed,"failures",JSON.stringify(result.withStandby.failures));
}
report.reserveOverheat=test("recurring",.64,2.5,1,{"reserve.cooling.pack.coil.capacity":10});
report.integrations=2+2*2*scenarios.length*resistance.length*load.length;
assert.ok(report.reserveOverheat.stops>0);
console.log(JSON.stringify(report,null,2));
