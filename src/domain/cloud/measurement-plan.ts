import {z} from "zod";
import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {describe} from "@/domain/studio/projection";
import {assemble,type Assembly} from "@/domain/studio/assemble";
import {commissioning} from "@/domain/studio/decision/bench";
import {cooling} from "@/domain/studio/examples/cooling";
import {releaseId,type Release,type StudyRecord} from "@/domain/studio/release";
import {decision,analyzeDecision,fromFit,type Decision,type Analysis} from "@/domain/studio/decision/simulate";
import {bits,includes} from "@/domain/studio/decision/policy";
import {measurementRoutes,routeName,type Measurement} from "./measurement";
import {MAX_PATHS,pathsOf} from "./paths";
import {invalid,parse,planOf,policySchema,type TaskInput} from "./plan";
import {checkSharedText} from "./shared-text";

export const dispatchSpec=z.strictObject({
  source:z.string().regex(/^fs_[0-9a-f]{64}$/),expected:z.string().regex(/^[0-9a-f]{64}$/),
  spec:z.record(z.string(),z.unknown()).optional(),study:z.string().regex(/^sx_[a-f0-9]{32}$/).optional()
});
export type DispatchSpec=z.infer<typeof dispatchSpec>;
export type MeasurementOrigin={
  engine:"fabric1.observation.v1";source:string;study?:string;plan:string;matrix:string;
  models:number;choices:number;tests:number;trials:number;branches:number;
  credits:number;fixed?:number;limit:number;depth:number;
};

const names=(mask:number)=>bits(mask).map(i=>"M"+(i+1)).join(", ");
const scalar=(x:number,u:string)=>String(x)+(u?" "+u:"");
function compile(data:Analysis,assembly:Assembly,title:string,policy?:unknown) {
  const {spec,policy:solver}=data;
  const initial=solver.solve(solver.initial);
  if(initial.cost===undefined || initial.cost>spec.budget)
    return invalid("Resolve the measurement plan within its credit budget before creating a system.");
  const tasks:TaskInput[]=[];
  let leaves=0,checks=0;
  // Unroll only the recommended policy, sharing a child when two disjoint
  // intervals at the same test leave the same set of possible models.
  function branch(mask:number,parents:string[]=[]) {
    const node=solver.solve(mask);
    const parent=parents.at(-1);
    const when=parent?{task:parent,route:routeName(mask)}:undefined;
    const condition=when?{when}:{};
    if(node.actions) {
      if(++leaves>MAX_PATHS)invalid("This policy needs more than 32 project paths. Keep it in Decisions or narrow the design.");
      const actionIds=bits(node.actions);
      const controls=actionIds.map(i=>"A"+(i+1)+" "+(Object.entries(spec.actions[i]).map(([k,v])=>k+"="+v).join(", ")||"installed values"));
      const label=actionIds.map(i=>"A"+(i+1)).join(", ");
      const instructions=[
        "Check every independent trial and its original evidence. Confirm time, units, settings and the source model.",
        "Remaining models "+names(mask)+". Eligible for review only.",
        ...controls,
        "Record the finding or reject the evidence. This decision grants no permission to operate equipment or change settings."
      ].join("\n");
      if(instructions.length>2000)invalid("Shorten the action descriptions or split the comparison.");
      tasks.push({id:"review_"+leaves,title:"Review "+label,kind:"approval",role:"Reviewer",
        needs:parents,...condition,instructions,doneWhen:"A person recorded a decision about the evidence.",
        durationMs:120000,costMicros:0,failureRate:0});
      return;
    }
    if(node.probe===undefined || ++checks>=MAX_PATHS)invalid("This measurement policy exceeds the dispatch path bound.");
    const index=node.probe!,t=spec.tests[index];
    const measurement:Measurement={test:index,timeUnit:spec.timeUnit,...t,
      bands:data.matrix.probes[index].bands.flatMap((b,i)=>includes(mask,i)&&b?[[i,b.low,b.high] as [number,number,number]]:[])};
    const routes=measurementRoutes(measurement);
    const id="observe_"+checks;
    const instructions=[
      "Retrieve one authorized observation from a separate trial reset to the original conditions. Confirm the settings in the request. Never operate equipment or invent data.",
      "Report result as a JSON object with ticket, at, timeUnit and unit from work.measurement, finite numeric value, trial ID in trial and record reference in evidence. Use unique opaque identifiers. Omit route.",
      "If a matching trial is unavailable, report failure with the reason."
    ].join("\n");
    tasks.push({id,title:("T"+(index+1)+" · "+describe(assembly,t.path)).slice(0,120),
      role:"Observer",kind:"agent",effect:"read",instructions,doneWhen:"The matching evidence reference and reading are recorded.",
      // Downstream observers receive conditions, without the earlier answers.
      needs:parent?[parent]:[],...(parent?{waitOnly:[parent]}:{}),...condition,measurement,routes});
    const outcomes=new Set(solver.split(mask,index).map(c=>c.remaining));
    for(const next of outcomes)branch(next,[...parents,id]);
  }
  branch(solver.initial);
  if(leaves>1){
    const exits=tasks.filter(t=>t.kind==="approval").map(t=>t.id);
    tasks.push({id:"finding",title:"Reviewed finding",kind:"merge",needs:exits,merge:exits});
  }
  const t=spec.target;
  const plan=planOf({
    name:("Measurements · "+title).slice(0,100),
    goal:"Review evidence for "+describe(assembly,t.path)+" between "+scalar(t.min,t.unit)+" and "+scalar(t.max,t.unit)+
      " at "+scalar(t.at,spec.timeUnit)+". Read existing trial records only. No external changes.",
    tasks,policy:parse(policySchema.partial(),policy===undefined?{parallelism:1}:policy)
  });
  checkSharedText(plan);
  if(leaves!==pathsOf(plan).length)invalid("Every policy outcome needs a distinct review path.");
  return {plan,branches:leaves,credits:initial.cost,depth:initial.steps!,fixed:solver.fixed()?.cost};
}

export const planDigest=(source:string,spec:Decision,study?:string)=>
  sha256Hex(canonicalJson(["fabric1.decision.v1",source,study??null,spec]));

/** Caller must load the release and optional freshly replayed study from the
 * same workspace. There is no input for a matrix, current mask or readings. */
export async function dispatchPlan(release:Release,input:DispatchSpec,policy?:unknown,record?:StudyRecord) {
  if(input.source!==release.id || release.id!==await releaseId(release.book))
    return invalid("Match the saved source before creating a measurement system.");
  if(input.study!==record?.id || record && (record.release!==release.id || !record.study.fit || !input.spec || Object.hasOwn(input.spec,"worlds")))
    return invalid("Choose a calibration of this system and omit worlds.");
  if(!input.spec && release.id!==await releaseId(assemble(cooling()).book))
    return invalid("Supply the measurement specification for this system.");
  const a=assemble(release.book);
  const data=analyzeDecision(decision(a,record?{...input.spec,worlds:fromFit(record.study)}:input.spec??commissioning()));
  const spec=data.spec;
  checkSharedText(spec);
  const digest=await planDigest(release.id,spec,record?.id);
  if(input.expected!==digest)return invalid("The setup changed. Recompute the measurement plan first.");
  const {plan,branches,credits,depth,fixed}=compile(data,a,release.name,policy);
  const measuring:MeasurementOrigin={
    engine:"fabric1.observation.v1",source:release.id,plan:digest,matrix:await sha256Hex(canonicalJson(data.matrix)),
    ...(record?{study:record.id}:{}),models:spec.worlds.length,choices:spec.actions.length,tests:spec.tests.length,
    trials:data.runs,branches,credits,limit:spec.budget,depth,...(fixed===undefined?{}:{fixed})
  };
  return {plan,measuring,measurementSpec:spec};
}
