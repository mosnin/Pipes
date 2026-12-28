import { canonicalJson } from "@/domain/runs/version";
import { agreements } from "@/domain/studio/joint/model";
import { assemble } from "@/domain/studio/assemble";
import { decimal } from "@/domain/studio/invariance/fraction";
import { pin } from "@/domain/studio/recourse/record";
import { search } from "@/domain/studio/recourse/search";
import { releaseId, type Release } from "@/domain/studio/release";
import { checkSharedText } from "../shared-text";
import { invalid, parse, planOf, policySchema, type Plan, type TaskInput } from "../plan";
import { groups, spec, type Group, type Spec } from "./protocol";

type Source=Pick<Release,"book"|"id">;
export function clockUnit(unit:string){
  switch(unit.trim().toLowerCase()){
    case "ms":case "millisecond":case "milliseconds":return 1;
    case "s":case "sec":case "second":case "seconds":return 1000;
    case "min":case "minute":case "minutes":return 60000;
    case "h":case "hr":case "hour":case "hours":return 3600000;
    case "d":case "day":case "days":return 86400000;
    default:return invalid("Use a physical clock in milliseconds, seconds, minutes, hours or days.");
  }
}

// Convert an already saved, inspected signal set to a reusable round. No
// submitted costs, receipts or command tables are trusted by the compiler.
export async function compileRound(source:Source,raw:Spec,policy?:unknown){
  const request=parse(spec,raw);
  if(source.id!==request.source||source.id!==await releaseId(source.book))
    invalid("Open the saved signal plan in this workspace.");
  if(!source.book.recourse)invalid("Keep the signal plan in the draft and save a version first.");
  const a=assemble(source.book);
  const s=search(a,undefined,request.inspect);
  if((await pin(a,s)).expected!==request.expected)invalid("The selected set differs from the inspected signal policy.");
  const {solution:r,trial}=s;
  if(r.status!=="optimal"||trial.status!=="optimal")invalid("Choose a feasible signal set.");
  if(!trial.paths.length)invalid("Choose at least one measured signal for a shared round.");
  if(s.controls.length>32)invalid("Use up to 32 commands in one reviewed round.");
  const msPerUnit=clockUnit(s.timeUnit);
  const lifetime=decimal(s.plan.horizon).minus(decimal(request.hold)).times(decimal(msPerUnit));
  const freshMs=Number(lifetime.n/lifetime.d);
  if(freshMs<1||freshMs>365*86400000)invalid("Leave a measurement lifetime from one millisecond to 365 days after the hold.");
  const inputs=agreements(a).spec.inputs;
  const byPath=new Map<string,string>();
  const duty=(side:"build"|"review")=>[{group:"review",side}];
  const shared={skills:["confirm-signal-round"],effect:"read" as const,failureRate:.01};
  const samples:TaskInput[]=trial.paths.map((path,i)=>{
    const c=s.plan.signals.find(q=>q.path===path)!;
    const q=s.channels.find(q=>q.path===path)!;
    const input=inputs.find(q=>q.path===path)!;
    const id="sample"+(i+1);
    byPath.set(path,id);
    return {...shared,id,role:"Collector",title:("Collect "+path).slice(0,120),
      instructions:"Record one authorized observation after the claim. Use the assigned unit, capture time and an evidence reference.",
      doneWhen:"The server has classified the shared reading and checked its freshness.",duties:duty("build"),
      signal:{kind:"collect",path,lo:input.lo,hi:input.hi,cuts:c.cuts,unit:q.unit,error:c.error,freshMs}};
  });
  const controls:TaskInput[]=s.controls.map((c,i)=>{
    const rules=s.matrix.rules.flatMap((rule,k)=>rule.axis===i?[{key:rule.key,exact:String(r.answer.x[k]),
      ...(s.decimal?{decimal:s.decimal.values[k]}:{})}]:[]);
    const observes=s.matrix.rules.find(rule=>rule.axis===i)!.observes;
    return {...shared,id:"control"+(i+1),role:"Controller",title:("Confirm "+c.path).slice(0,120),
      instructions:"Check the assigned categories and acknowledge the exact modeled command. Do not send an action.",
      doneWhen:"The command agrees with the reviewed local rule and has its own evidence reference.",
      needs:observes.map(k=>byPath.get(k)!),duties:duty("review"),
      signal:{kind:"confirm",unit:c.unit,path:c.path,observes,rules}};
  });
  const review:TaskInput={id:"review",kind:"approval",title:"Review the complete signal round",
    role:"Reviewer",needs:controls.map(t=>t.id),costMicros:0,failureRate:0,
    instructions:"Check the reports, validity window and evidence for all decisions. Release only a model summary.",
    signal:{kind:"review",request,unit:s.timeUnit,horizon:s.plan.horizon,msPerUnit,
      order:trial.paths,fee:String(trial.fee),worst:String(trial.total),
      costs:r.cells.map(c=>({key:c.key,total:String(c.cost.plus(trial.fee))}))}};
  const plan=planOf({name:("Signal round · "+a.root.definition.name).slice(0,100),
    goal:"Collect a common report for each subscribed signal. Independently confirm every modeled command and review the allocation before the readings expire.",
    tasks:[...samples,...controls,review],policy:parse(policySchema.partial(),policy??{})});
  checkSharedText(plan);
  return plan;
}

// Namespacing may change ids. Durations, estimates, priorities and policy
// may change during evaluation. Payloads, local access and purpose cannot.
function content(group:Group){
  return canonicalJson([...group.samples,...group.controls,group.review].map(
    ({signal,title,role,instructions,doneWhen,skills})=>({signal,title,role,instructions,doneWhen,skills})));
}
export async function verifySources(plan:Plan,lookup:(id:string)=>Promise<Source>){
  const cache=new Map<string,string>();
  for(const group of groups(plan)){
    const input=group.review.signal.request;
    const key=canonicalJson(input);
    if(!cache.has(key)){
      if(cache.size>=4)invalid("Use up to four different signal policies in one system.");
      const rebuilt=await compileRound(await lookup(input.source),input);
      cache.set(key,content(groups(rebuilt)[0]));
    }
    if(content(group)!==cache.get(key))invalid("Rebuild the signal round from its reviewed source. The stored rules differ.");
  }
}
