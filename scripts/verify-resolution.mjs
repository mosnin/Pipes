// Prospective test of numerical resolution. 41 distinct operating points,
// one fixed controller period, two frozen systems. No parameter search.
// node scripts/verify-resolution.mjs > docs/product/review/resolution.json
import {createJiti} from "jiti";
import {resolve} from "node:path";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const get=path=>load("@/domain/"+path);
const {assemble}=get("studio/assemble"),{example}=get("studio/examples/index"),{evaluate}=get("studio/evaluate");
const {trial,studySchema}=get("studio/study");
const {compareSteps}=get("studio/pairs");
const {releaseId}=get("studio/release");
const {applySettings}=get("studio/composition");
const earlier=JSON.parse(readFileSync("docs/product/review/regenerative.json"));
const models={original:example("standby"),reverse:applySettings(assemble(example("regen")),{reverse:1})};
const group=earlier.final.sections.find(r=>r.id==="newValidation");
const operating=Array.from({length:41},(_,i)=>[
  +(.53+.19*(i+.2)/41).toFixed(7),
  +(2.25+1.75*((i*17)%41+.7)/41).toFixed(7)
]);
const used=[...earlier.design,...earlier.reference,...earlier.validation,...earlier.newValidation];
assert(operating.every(([r,l])=>used.every(([x,y])=>r!==x || l!==y)));
assert.equal(new Set(operating.map(([r,l])=>r+"-"+l)).size,41);
const spec=studySchema.parse({exercise:"recurring",paired:true,maxDrift:.01,maxEventShift:.025});
const design={divisors:[1,2,3],step:.025,controllerPeriod:.025,maxDrift:.01,maxEventShift:.025,maximumCurrent:56,
  versions:{original:group.original.version,reverse:group.reverse.version},operating};
const digest=data=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
const results={design,hash:digest(design),integrations:operating.length*6,groups:{}};
console.error("Plan",results.hash);
if (process.argv.includes("--plan")) {
  console.log(JSON.stringify(design,null,2));
  process.exit(0);
}
for (const [name,book] of Object.entries(models)) {
  assert.equal(await releaseId(book),design.versions[name]);
  const systems=design.divisors.map(divisor=>{
    const source=structuredClone(book);
    assert.equal(source.time.dt,design.step);
    assert.equal(source.scenarios.find(s=>s.id===spec.exercise).period,design.controllerPeriod);
    source.time.dt/=divisor;
    return assemble(source);
  });
  const rows=operating.map(([r,l],i)=>{
    const runs=systems.map(a=>{
      const result=evaluate(a,{"primary.motor.armature.r":r,"shaft.load":l},false,false,spec.exercise);
      const peak=Math.max(...["primary","reserve"].map(channel=>result.run.series[channel+".motor.armature.current"]
        .reduce((x,v)=>Math.max(x,Math.abs(v)),0)));
      return {row:trial(result),peak};
    });
    const test=(j)=>{
      const x=runs[j],y=runs[j+1];
      const pair=compareSteps(x.row,y.row,spec,design.maxEventShift);
      const peak=Math.max(x.peak,y.peak);
      return {...pair,pass:pair.ok && peak<=design.maximumCurrent,peak};
    };
    if(i%10===0) console.error(name,i+1);
    return {i,original:test(0),refined:test(1)};
  });
  function summarize(key) {
    return {passed:rows.filter(r=>r[key].pass).length,misses:rows.filter(r=>!r[key].pass).map(r=>({i:r.i,...r[key]})),
      maxPeak:Math.max(...rows.map(r=>r[key].peak)),maxDrift:Math.max(...rows.map(r=>r[key].drift)),
      maxShift:Math.max(...rows.map(r=>r[key].shift??0))};
  }
  results.groups[name]={original:summarize("original"),refined:summarize("refined"),
    recovered:rows.filter(r=>r.refined.pass && !r.original.pass).map(r=>r.i),
    lost:rows.filter(r=>!r.refined.pass && r.original.pass).map(r=>r.i),digest:digest(rows)};
}
console.log(JSON.stringify(results,null,2));
