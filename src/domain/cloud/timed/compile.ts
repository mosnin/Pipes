import { canonicalJson } from "@/domain/runs/version";
import { assemble } from "@/domain/studio/assemble";
import { sameContent } from "@/domain/studio/composition";
import { changeover } from "@/domain/studio/examples/changeover";
import { shiftTransfer,transferClock,transferPlan } from "@/domain/studio/examples/shift-transfer";
import { releaseId, type Release } from "@/domain/studio/release";
import { design,campusRequest,packet,solve } from "@/domain/studio/transitions/run";
import { calendar, prepareClock, type Study } from "@/domain/studio/arrival/clock";
import { evidence,study,type Table } from "@/domain/studio/arrival/simulation";
import { verify } from "@/domain/studio/arrival/game";
import { invalid,parse,planOf,policySchema,type Plan,type TaskInput } from "../plan";
import { checkSharedText } from "../shared-text";
import { groups,sourceSpec,type Group,type Program,type SourceSpec } from "./protocol";

// Project only the launch choices the operator may know. The index of
// each row is the mixed-radix rank of completed job durations, in round
// order. A one-element row is independent of all earlier observations.
export function compact(s:Study,r:Table,kind:SourceSpec["strategy"]){
  const choice=r.games[kind];
  if(choice.state!=="pass"||!choice.plans||choice.finish===undefined||choice.score===undefined)
    return invalid("Choose a verified fixed or responsive timetable. Resolve any open cases needed by that rule.");
  verify(s.shape,r.rows,kind,"plans",choice.plans);
  let prefixes=1;
  const stages=s.steps.map((step,k)=>{
    const width=s.budget.worlds/prefixes;
    const starts=Array.from({length:prefixes},(_,i)=>calendar(s,choice.plans![i*width])[k]);
    prefixes*=s.shape.times[k];
    const jobs=step.jobs.map(index=>{
      const {path,unit,to}=s.changes[index],[min,max]=s.spans[index];
      return {index,path,unit,to,min,max,seats:s.rule.workers[path]??1};
    });
    if(jobs.reduce((n,j)=>n+j.seats,0)>32)
      invalid("Use at most 32 observers per round. Check a smaller grouping before starting a project.");
    return {jobs,starts:starts.every(v=>v===starts[0])?[starts[0]]:starts};
  });
  return {stages,finish:choice.finish,score:choice.score};
}

export async function compileTimed(source:Release,raw:unknown,policy?:unknown){
  const request=parse(sourceSpec,raw);
  if(request.source!==source.id||await releaseId(source.book)!==source.id)
    invalid("The saved assembly changed. Review the source before starting a handoff.");
  const a=assemble(source.book);
  const sample=request.preset==="transfer";
  if(request.preset&&!sameContent(a.book,sample?shiftTransfer():changeover()))
    invalid("Use the original example with a preset or supply a custom change specification.");
  const defaults=sample?transferPlan:campusRequest;
  const d=design(a,{spec:request.spec??defaults.spec,rule:request.rule??(request.preset?defaults.rule:undefined)});
  const parent=await packet(a,d,solve(a,d));
  const s=prepareClock(a,parent.report,request.clock??(sample?transferClock:undefined));
  const report=study(a,s),proof=await evidence(parent,report);
  if(proof.digest!==request.expected)invalid("The timing evidence changed. Review the schedule and dispatch windows again.");
  const {start:origin,dt,unit,stop}=source.book.time;
  const {direction,bound}=s.rule;
  const {deadline,review,handoff}=s.clock;
  const program:Program={
    request,plan:parent.digest,origin,dt,unit,stop:Math.round((stop-origin)/dt),deadline,review,
    bound:{path:s.spec.target,unit:report.unit,...(direction==="minimum"?{min:bound}:{max:bound})},
    ...(handoff&&{handoff:{path:handoff.target,unit:report.endUnit??"",min:handoff.min,max:handoff.max}}),
    worlds:s.budget.worlds,...compact(s,report,request.strategy)
  };
  const tasks:TaskInput[]=[];
  let previous="";
  for(const [step,stage] of program.stages.entries()){
    const needs=previous?[previous]:[],members:string[]=[];
    for(const j of stage.jobs)for(let seat=0;seat<j.seats;seat++){
      const id="observe_"+j.index+"_"+seat;
      members.push(id);
      tasks.push({
        id,kind:"agent",needs,...(needs.length&&{waitOnly:needs}),
        role:"Handoff observer",title:("Observe "+j.path+(j.seats>1?" · "+(seat+1):"")).slice(0,120),
        timed:{kind:"observe",step,job:j.index,seat},
        instructions:"Check the issued and completed ticks against an original record. Report the observed setting and a unique evidence reference. Do not change equipment or send a command.",
        doneWhen:"The issued tick, completion tick, setting, units and record reference have been checked.",
        costMicros:5000,durationMs:30000,failureRate:0.02
      });
    }
    previous="review_"+step;
    const closing=step===program.stages.length-1;
    tasks.push({
      id:previous,kind:"approval",role:"Reviewer",needs:members,
      title:closing?"Review final handoff":"Review round "+(step+1),
      instructions:"Inspect the evidence for every job. Confirm the measured bound and review time. This finding grants no authority to dispatch.",
      timed:{kind:"review",step,...(closing&&{program})},costMicros:0,failureRate:0,durationMs:90000
    });
  }
  if(tasks.length>128)invalid("Split the change into smaller checked groups to fit the project task budget.");
  const plan=planOf({name:("Handoff · "+a.root.definition.name).slice(0,100),
    goal:"Compare observed completions against a checked timetable. Require independent review between groups and return one final finding.",
    tasks,policy:parse(policySchema.partial(),policy??{})});
  checkSharedText(plan);
  return plan;
}

// A composition can rename tasks or adjust scheduler assumptions. Keep
// the observation contract, source, team and information boundaries fixed.
function content(group:Group){
  return canonicalJson(group.stages.flatMap(s=>[...s.members,s.review]).map(
    ({title,role,instructions,doneWhen,skills,timed})=>({title,role,instructions,doneWhen,skills,timed})));
}
export async function verifyTimed(plan:Plan,lookup:(source:string)=>Promise<Release>){
  const cache=new Map<string,string>();
  for(const group of groups(plan)){
    const spec=group.program.request,key=canonicalJson(spec);
    if(!cache.has(key)){
      if(cache.size>=4)invalid("Keep at most four distinct timed studies in a system.");
      const other=await compileTimed(await lookup(spec.source),spec);
      cache.set(key,content(groups(other)[0]));
    }
    if(content(group)!==cache.get(key))invalid("Rebuild the handoff from its reviewed source. Its instructions or timing policy changed.");
  }
}
