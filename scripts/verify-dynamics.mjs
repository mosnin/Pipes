// Replay a deterministic matrix without a running service. To compare
// engines run this script from each checkout and diff the JSON output.
import { createJiti } from "jiti";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const load = createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const { MODEL_TEMPLATES } = load("@/domain/dynamics/archetypes");
const { simulate, createStepper } = load("@/domain/dynamics/simulate");
const { assemble } = load("@/domain/studio/assemble");
const { evaluate } = load("@/domain/studio/evaluate");
const { EXAMPLES } = load("@/domain/studio/examples");
const results = [];
let samples=0;
const digest = value => createHash("sha256").update(JSON.stringify(value,(_,item)=>
  typeof item === "number" && (!Number.isFinite(item) || Object.is(item,-0)) ?
  (Object.is(item,-0) ? "-0" : String(item)) : item)).digest("hex");
function keep(key, value) {
  const run=value.run ?? value;
  assert.equal(run.ok, true, key);
  samples+=run.times.length * (2+Object.keys(run.series).length+Object.keys(run.delayed).length);
  results.push([key,digest(value)]);
}
for(const {id,graph} of MODEL_TEMPLATES) {
  for(const method of ["euler","rk4"]) {
    const options={method,account:true,seed:1517,sampledForcing:method==="rk4"};
    const run=simulate(graph,options);
    const { stepper }=createStepper(graph,options);
    const state=stepper.initial;
    const before=digest(state);
    const first=stepper.step(state);
    assert.deepEqual(first,stepper.step(state));
    assert.equal(digest(state),before);
    for(const [name,value] of Object.entries(first.outputs.values)) assert.equal(value,run.series[name][0]);
    const pair={...run,step:first};
    keep("template/"+id+"/"+method,pair);
  }
}
for (const { id,build } of EXAMPLES) {
  if(["regen","inference","pumping","cooling"].includes(id)) continue; // Only the historical compatibility matrix.
  const a=assemble(build());
  for (const s of [undefined,...(a.book.scenarios ?? []).map(x=>x.id)]) {
    for(const finer of [false,true]) {
      const data=evaluate(a,{},finer,!finer,s);
      keep("example/"+id+"/"+(s??"none")+"/"+data.run.dt,data);
    }
  }
}
console.log(JSON.stringify({count:results.length,samples,digest:digest(results),results},null,2));
