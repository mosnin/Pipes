// Produce deterministic fixture results for the independent 1,024-state
// verification in verify-repairs.py. One compact document per line.
import {createJiti} from "jiti";
import {resolve} from "node:path";
const load=createJiti(import.meta.url,{alias:{"@":resolve("src")}});
const {assemble}=load("@/domain/studio/assemble");
const {inferenceService}=load("@/domain/studio/examples/inference");
const {incident}=load("@/domain/studio/repairs/example");
const {forecast}=load("@/domain/studio/repairs/forecast");
const model=assemble(inferenceService());
const cases=[
  [8,1,8],[8,1,1],[8,1,2],[8,1,4],[8,1,16],[8,2,8],[8,3,8],
  [8,1,8,[0,0,1,1,1,0]],[4,2,4,[1,1,0,1,2,0]],[2,1,8,[0,0,0,0,1,1]],
  [1,4,1,[1,1,1,1,3,3]],[12,2,4,[0,0,0,0,2,3]],
  [4,1,8,[0,0,1,0,0,3],true],[2,3,4,[1,0,0,1,3,1],true],
  [8,1,8,undefined,false,true]
];
for(const [hours,crews,reviews,failed,recoveryOnly,initialExperiment] of cases){
  const spec=incident();
  Object.assign(spec,{hours,crews,reviews});
  spec.groups.forEach((g,i)=>{
    if(failed)g.failed=failed[i];
    if(recoveryOnly)g.failPerHour=0;
    if(initialExperiment){
      g.failPerHour=[.03,.03,.05,.05,.12,.12][i];
      g.repairPerHour=[.6,.7,.5,.5,3,3][i];
    }
  });
  const {index,primary,fixed,stages,checks}=forecast(model,"",spec);
  const show=({id,clock,repairs,faults,untilMinutes})=>({id,clock,repairs,faults,untilMinutes});
  console.log(JSON.stringify({
    spec,checks,counts:index.counts,down:Array.from(index.down),
    outcomes:[primary,...fixed].map(show),
    choices:stages.map(s=>Array.from(s.choices)),values:stages.map(s=>Array.from(s.value))
  }));
}
