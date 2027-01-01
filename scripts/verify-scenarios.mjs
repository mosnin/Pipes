// Repeatable offline measurements. This script never touches a live controller.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import assert from "node:assert/strict";

const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {example}=load("@/domain/studio/examples");
const {evaluate}=load("@/domain/studio/evaluate");
const {study,materialize}=load("@/domain/studio/study");
const {explore,propose}=load("@/domain/studio/states");
const {releaseId}=load("@/domain/studio/release");
const a=assemble(example("regulated"));
const plan={"exercise":"cutout","axes":[{"path":"motor.limiter.ceiling","values":[42,44,46,48,50]}],"objective":{"reading":10,"direction":"min"},"validation":[{"shaft.load":2.9},{"motor.armature.r":0.6},{"shaft.load":3.1,"motor.armature.r":0.665}]};
const result=study(a,plan);
assert.equal(result.confirmed,true);
const selected=assemble(materialize(a,result.candidates[result.selected]));
const drive=assemble(example("drive"));
const interlock=assemble(propose(drive,explore(drive)).book);
const water=assemble(example("water"));
const simple=(v) => Number(v.toPrecision(8));
function profile(model,scenario,controls={}) {
  const run=evaluate(model,controls,false,false,scenario);
  const checks=run.readings.filter(r=>r.pass!==undefined);
  return {scenario,events:run.events.attempts.map(e=>[e.event,e.result,simple(e.time)]),
    violations:run.events.violations.map(e=>e.rule),missed:run.events.missed,
    checks:checks.map(c=>[c.name,simple(c.value),c.pass])};
}
const before=profile(drive,"thermal"),after=profile(interlock,"thermal");
assert.equal(before.violations.length,1);
assert.equal(after.violations.length,0);
assert.ok(after.checks.some(([name,,ok])=>name==="Peak current" && !ok));
const inputs={resistance:[.53,.56,.6,.64,.68,.72],load:[2.25,2.75,3.25,3.75,4]};
function challenge(model,exercise) {
  const cases=[],failures={},peak={};
  for (const resistance of inputs.resistance) for (const load of inputs.load) {
    const settings={"motor.armature.r":resistance,"shaft.load":load};
    const regular=evaluate(model,settings,false,false,exercise);
    const fine=evaluate(model,settings,true,false,exercise);
    const x=regular.events.attempts,y=fine.events.attempts;
    const same=x.length===y.length && x.every(({command,result},i)=>command===y[i].command && result===y[i].result);
    const shift=same ? Math.max(0,...x.map((e,i)=>Math.abs(y[i].time-e.time))) : null;
    const reasons=new Set();
    for (const r of [regular,fine]) {
      if (!r.events.ok) reasons.add("command or state");
      for (const m of r.readings) if(m.pass===false) reasons.add(m.name);
      const current=r.readings.find(m=>m.name==="Peak current").value;
      if(peak.current===undefined || peak.current<current) Object.assign(peak,{current:simple(current),resistance,load,dt:r.run.dt});
    }
    if(!same || shift>regular.run.dt+1e-10) reasons.add("event sequence or timing");
    const drift=Math.max(...regular.readings.map(({value},i)=>{
      const v=fine.readings[i].value;
      return Math.abs(value-v)/Math.max(1e-12,Math.abs(value),Math.abs(v));
    }));
    if(drift>.01) reasons.add("numerical drift");
    for(const name of reasons) failures[name]=(failures[name]??0)+1;
    cases.push({resistance,load,failed:[...reasons]});
  }
  return {exercise,conditions:cases.length,integrations:2*cases.length,passed:cases.filter(c=>c.failed.length===0).length,failures,peak,
    counterexample:cases.find(c=>c.failed.length)};
}
const checks=[];
for (const candidate of [a,selected]) for (const exercise of ["cutout","reactive"]) {
  const measurements=challenge(candidate,exercise);
  checks.push({reference:candidate.controls.get("motor.limiter.ceiling"),...measurements});
}
assert.ok(checks.some(item=>item.passed<item.conditions));
const answer={models:Object.fromEntries(await Promise.all(Object.entries({drive,interlock,water,regulated:a,selected}).map(async ([k,v])=>[k,await releaseId(v.book)]))),
  before,after,pump:profile(water,"reserve"),injected:profile(a,"cutout"),triggered:profile(a,"reactive"),
  experiment:{plan,runs:result.trials.length,selected:result.candidates[result.selected],confirmed:result.confirmed,
    verification:result.verification,largestDrift:simple(result.largestDrift)},challenge:{inputs,checks}};
console.log(JSON.stringify(answer,null,2));
