import { z } from "zod";
import type { Plan,Task } from "../plan";
import type { Project } from "../runtime";
import { checkedJson } from "../rule";
import { ticketFor } from "../measurement";
import { canReviewTimed,conflict,groupFor,type Group,type Program } from "./protocol";

const tick=z.number().int().nonnegative().max(1_500_000);
const unit=z.string().max(80);
const evidence=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/);
const receipt=z.strictObject({
  ticket:z.string().min(1).max(256),issued:tick,arrived:tick,value:z.number(),unit,evidence
});
const decision=z.strictObject({
  checked:tick,reading:z.number(),unit,evidence,
  handoff:z.strictObject({value:z.number(),unit}).optional()
});
export type Observation=z.output<typeof receipt>;
export type Review=z.output<typeof decision>;
type Gate=Program["bound"];
const outside=(g:Gate,v:number)=>v<(g.min??-Infinity)||v>(g.max??Infinity);

// Every observer reports a tick from the model clock. Actual project
// leases, expiry and caller identity stay on the service clock.
function parse<T>(schema:z.ZodType<T>,text:string,name:string){
  const result=schema.safeParse(checkedJson(text,true));
  if(!result.success)return conflict("Use the exact "+name+" fields, a unique evidence reference and whole observation ticks.");
  return result.data;
}
function unique(p:Project,ref:string){
  if(Object.values(p.work).some(w=>w.evidence===ref))
    conflict("Use a separate evidence reference for each observation and review in this project.");
}

function start(g:Group,k:number,prefix:number){
  const choices=g.program.stages[k].starts;
  return choices[choices.length===1?0:prefix]??conflict("The observed history has no reviewed launch.");
}
function outcome(g:Group,p:Project,k:number,prefix:number){
  const stage=g.program.stages[k];
  const launch=start(g,k,prefix);
  const observed=new Map<number,number>();
  let finish=0;
  for(const member of g.stages[k].members){
    const item=p.work[member.id];
    if(member.timed.kind!=="observe"||item.phase!=="done"||!item.result)return conflict("Wait for all the observations in this round.");
    const sample=parse(receipt,item.result,"observation");
    const i=member.timed.job,job=stage.jobs.find(j=>j.index===i)!;
    if(sample.ticket!==ticketFor(p.id,member.id,item.attempt)||sample.issued!==launch||sample.unit!==job.unit||
      sample.value!==job.to||sample.arrived<launch+job.min||sample.arrived>launch+job.max||
      (observed.has(i)&&observed.get(i)!==sample.arrived))conflict("Recorded observations no longer agree with the launch and policy.");
    observed.set(i,sample.arrived);
    finish=Math.max(finish,sample.arrived);
  }
  for(const j of stage.jobs)prefix=prefix*(j.max-j.min+1)+observed.get(j.index)!-launch-j.min;
  return {prefix,launch,finish,observed};
}

function prior(g:Group,p:Project,step:number){
  let prefix=0;
  for(let k=0;k<step;k++){
    if(p.work[g.stages[k].review.id]?.phase!=="done")conflict("Wait for a completed review before collecting the next observations.");
    prefix=outcome(g,p,k,prefix).prefix;
  }
  return prefix;
}

export function timedRequest(plan:Plan,p:Project,t:Task){
  if(t.timed?.kind!=="observe")return;
  const g=groupFor(plan,t),{step,job,seat}=t.timed;
  const rule=g.program.stages[step].jobs.find(j=>j.index===job)!;
  const issued=start(g,step,prior(g,p,step)),{dt,unit,origin,request}=g.program;
  return {
    ticket:ticketFor(p.id,t.id,p.work[t.id].attempt),review:g.review.id,version:p.version,expected:request.expected,
    round:step+1,seat:seat+1,issued,earliest:issued+rule.min,latest:issued+rule.max,
    path:rule.path,unit:rule.unit,value:rule.to,clock:{origin,dt,unit},external_action_authorized:false
  };
}
export function observe(plan:Plan,p:Project,t:Task,text:string){
  const record=parse(receipt,text,"observation");
  const request=timedRequest(plan,p,t);
  if(!request||request.ticket!==record.ticket||request.unit!==record.unit||t.timed?.kind!=="observe")
    return conflict("The observation needs the active ticket and exact setting unit.");
  unique(p,record.evidence);
  const {step,job}=t.timed;
  const peers=groupFor(plan,t).stages[step].members.filter(m=>m.id!==t.id&&m.timed.kind==="observe"&&m.timed.job===job);
  const reason=record.issued!==request.issued?"The observed launch differs from the reviewed choice.":
    record.arrived<request.earliest||record.arrived>request.latest?"Completion fell outside the reviewed duration range.":
    record.value!==request.value?"The observed setting differs from the reviewed value.":
    peers.some(m=>{
      const item=p.work[m.id];
      return item.phase==="done"&&parse(receipt,item.result??"","observation").arrived!==record.arrived;
    })?"Independent records disagree on the same completion.":undefined;
  return {record,reason};
}

export function reviewRequest(plan:Plan,p:Project,t:Task){
  if(t.timed?.kind!=="review")return;
  const {step}=t.timed,g=groupFor(plan,t),program=g.program;
  const {prefix,launch,finish,observed}=outcome(g,p,step,prior(g,p,step));
  const final=step===g.stages.length-1;
  const next=final?undefined:start(g,step+1,prefix);
  return {launch,finish,round:step+1,final,world:final?prefix:undefined,next,
    earliest:final?program.stop:finish+program.review,latest:next??program.stop,
    bound:program.bound,handoff:final?program.handoff:undefined,expected:program.request.expected,
    readings:program.stages[step].jobs.map(j=>({path:j.path,arrival:observed.get(j.index)!,seats:j.seats}))};
}

export function reviewTimed(plan:Plan,p:Project,t:Task,user:string,approve:boolean,text:string){
  const q=reviewRequest(plan,p,t);
  if(!q)return conflict("Choose a timed review.");
  if(!canReviewTimed(plan,p,t,user))
    conflict("A handoff observer cannot review any part of the same handoff.");
  if(!approve)return;
  const record=parse(decision,text,"review");
  unique(p,record.evidence);
  if(q.bound.unit!==record.unit||!!q.handoff!==!!record.handoff||q.handoff?.unit!==record.handoff?.unit)
    conflict("Use the exact measurement units and provide the handoff reading only at the final review.");
  const reason=record.checked<q.earliest||record.checked>q.latest?"The review tick falls outside the permitted window.":
    outside(q.bound,record.reading)?"The recorded reading misses the required limit.":
    q.handoff&&record.handoff&&outside(q.handoff,record.handoff.value)?"The final handoff reading misses its required interval.":undefined;
  const summary={
    expected:q.expected,round:q.round,checked:record.checked,finish:q.finish,world:q.world,
    reading:record.reading,unit:record.unit,handoff:record.handoff,external_action_authorized:false
  };
  return {reason,record,summary:JSON.stringify(summary)};
}
