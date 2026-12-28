// Emit a reviewed policy and its predicted curves for verify-outages.py.
// The oracle regenerates the full, ungrouped chain from rate inputs.
import {createJiti} from "jiti";
import {resolve} from "node:path";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {inferenceService}=load("@/domain/studio/examples/inference");
const {incident}=load("@/domain/studio/repairs/example");
const {forecast}=load("@/domain/studio/repairs/forecast");
const {exposure,prepare}=load("@/domain/studio/repairs/outage/report");
const {pin}=load("@/domain/studio/repairs/advice");
const a=assemble(inferenceService());
const cases=[
  [0,8,1],[5,8,2],[1,1,1],[7,8,1,true],[6,8,3],
  ["fixed",8,1,true,"west"],["coarse",8,2,true,"power",6],["fine",8,1,false,"responsive",12]
];
for(const [id,reviews,crews,bad,rule="responsive",degree=8] of cases){
  const spec={...incident(),reviews,crews};
  if(bad)spec.groups.forEach((g,i)=>g.failed=[0,0,1,1,1,0][i]);
  const r=forecast(a,"",spec);
  const review=prepare(r,{degree,rule});
  const {states,checks}=await exposure(r,await pin(a,r),review);
  console.log(JSON.stringify({id,spec,rule,states,checks,
    counts:r.index.counts,choices:r.stages.map(s=>Array.from(s.choices))}));
}
