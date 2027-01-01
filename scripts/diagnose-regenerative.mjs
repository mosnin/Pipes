// Diagnose the three cases that failed after selection. This pass cannot
// change the winner or its recorded confirmation.
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const get=path=>load("@/domain/"+path);
const {assemble}=get("studio/assemble"),{example}=get("studio/examples/index"),{evaluate}=get("studio/evaluate");
const {trial,studySchema}=get("studio/study");
const {compareSteps}=get("studio/pairs");
const {releaseId}=get("studio/release");
const {applySettings}=get("studio/composition");
const {sections}=JSON.parse(readFileSync("docs/product/review/regenerative.json")).final;
const reference=sections.find(r=>r.id==="newValidation").reverse;
const selected=applySettings(assemble(example("regen")),{reverse:1});
assert.equal(await releaseId(selected),reference.version);
const spec=studySchema.parse({exercise:"recurring",paired:true});
const cases=reference.misses.map(({r,l})=>{
  const rows=[1,2,3].map(divisor=>{
    const book=structuredClone(selected);
    book.time.dt/=divisor;
    const a=assemble(book);
    const data=evaluate(a,{"primary.motor.armature.r":r,"shaft.load":l},false,false,spec.exercise);
    return {dt:book.time.dt,run:trial(data),readings:data.readings,events:data.events.attempts};
  });
  const pairs=rows.slice(1).map((b,i)=>{
    const a=rows[i];
    const result=compareSteps(a.run,b.run,spec,selected.time.dt);
    const events=b.events.flatMap((v,j)=>{
      const old=a.events[j];
      return !old || old.event!==v.event || old.result!==v.result || Math.abs(old.time-v.time)>1e-9 ?
        [{index:j,command:v.event,from:old?.time,to:v.time}] : [];
    });
    const reading=a.readings[result.reading];
    const other=b.readings[result.reading];
    return {from:a.dt,to:b.dt,...result,largest:{name:reading.name,path:reading.variable,from:reading.value,to:other.value},events};
  });
  assert(!pairs[0].ok);
  return {r,l,pairs};
});
console.log(JSON.stringify({version:reference.version,controllerPeriod:.025,cases},null,2));
