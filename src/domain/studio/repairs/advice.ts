import {canonicalJson,sha256Hex} from "@/domain/runs/version";
import {fail} from "../format";
import {releaseId} from "../release";
import type {Assembly} from "../assemble";
import type {Study,Trace} from "./forecast";
import type {Index} from "./model";

export async function identify(a:Assembly,path:string,index:Index){
  const source=await releaseId(a.book);
  const request={method:"fabric1.recovery.v1",source,path,model:index.model};
  const ref="frq_"+await sha256Hex(canonicalJson(request));
  return {source,ref};
}

export function rowCode(stage:Study["stages"][number]){
  return Array.from(stage.choices).join("");
}
export async function pin(a:Assembly,r:Study){
  const {source,ref}=await identify(a,r.index.path,r.index);
  const rows=r.stages.map(rowCode);
  const digest="frp_"+await sha256Hex(canonicalJson({ref,rows}));
  return {source,ref,rows,digest};
}
export type Proof=Awaited<ReturnType<typeof pin>>;

export function stateIndex(x:Index,counts:number[]){
  if(counts.length!==x.slots||counts.some((n,i)=>!Number.isSafeInteger(n)||n<0||n>x.sizes[i]))
    fail("Give one whole number of failed parts per group in the listed order.");
  return counts.reduce((s,n,i)=>s+n*x.steps[i],0);
}

export function ranking(r:Study,state:number,step:number){
  const x=r.index,row=r.stages[step];
  if(!row||!x.counts[state])fail("Choose a valid review step and count state.");
  const chosen=row.choices[state];
  const options=x.policies.map((p,i)=>({rule:p.id,minutes:row.score[i][state]*60,
    extraMinutes:Math.max(0,(row.score[i][state]-row.value[state])*60),teams:x.dispatch(state,i)}));
  return {step,state,counts:x.counts[state],down:!!x.down[state],hour:x.dt*step,
    mass:r.primary.populations[step][state],choice:options[chosen],options,
    close:options.filter(p=>p.extraMinutes<=r.resolution).length>1};
}

export function report(r:Study){
  const x=r.index;
  const totals=(t:Trace)=>{
    const v=t.final,first=x.down[x.initial]?"firstRecovery":"firstOutage";
    return {id:t.id,minutes:v.minutes,downAtEnd:v.down,[first]:v.first,
      activeCrewHours:v.busy,queuedPartHours:v.waiting};
  };
  return {timeHours:x.model.hours,crews:x.model.crews,periods:x.model.reviews,initial:x.initial,
    startsDown:!!x.down[x.initial],states:x.states,configurations:x.raw,causes:x.causes,
    afterInspection:totals(r.primary),bestFixed:totals(r.best),minutesSaved:r.minutesSaved,
    limitMinutes:x.model.limitMinutes,comparison:r.status,bestFixedComparison:r.fixedStatus};
}

export async function exportPolicy(a:Assembly,r:Study){
  const {source,ref,digest,rows}=await pin(a,r);
  const {index:x}=r;
  return {format:"fabric1.repair-policy.v1",source,path:x.path,ref,digest,
    external_action_authorized:false,model:x.model,summary:report(r),checks:r.checks,
    stride:x.steps,rows,analysis:[r.primary,...r.fixed].map(({id,clock,untilMinutes,faults,repairs})=>
      ({id,clock,untilMinutes,faults,repairs}))};
}
