// Measure the same closed-loop simulation at each revision. Run without any network or UI.
import { createJiti } from "jiti";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble"), {example}=load("@/domain/studio/examples");
const {evaluate}=load("@/domain/studio/evaluate");
const a=assemble(example("standby"));
function sample(i) {
  const finer=!!(i%2), cpu=process.cpuUsage(), start=performance.now();
  const x=evaluate(a,{"primary.motor.armature.r":.53,"shaft.load":4},finer,false,"recurring");
  const ms=performance.now()-start, t=process.cpuUsage(cpu);
  assert(x.run.ok && x.events.attempts.length);
  return {step:x.run.dt,samples:x.run.times.length,cpu:(t.user+t.system)/1000,ms};
}
for(let i=0;i<6;i++) sample(i);
console.log(JSON.stringify({node:process.version, platform:process.platform+" "+process.arch, rows:Array.from({length:16},(_,i)=>sample(i))}));
