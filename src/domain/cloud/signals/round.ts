import { z } from "zod";
import { decimal } from "@/domain/studio/invariance/fraction";
import { ticketFor } from "../measurement";
import { checkedJson } from "../rule";
import type { Plan, Task } from "../plan";
import type { Project } from "../runtime";
import { canReviewSignals, conflict, groups, memberReview, type Group, type Sample } from "./protocol";

const base={
  ticket:z.string().min(1).max(250),
  evidence:z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/)
};
const reading=z.strictObject({...base,unit:z.string().max(80),value:z.number(),atMs:z.number().int().nonnegative()});
const confirmed=z.strictObject({...base,exact:z.string().max(544),key:z.string().min(1).max(5)});

function fresh(item:Sample,at:number){
  if(item.takenAt>at||item.validThrough<at)conflict("Refresh this round. A report is no longer valid for the full hold.");
}
export function signalRequest(plan:Plan,p:Project,t:Task){
  const c=t.signal;
  if(!c||c.kind==="review")return;
  const work=p.work[t.id],gate=memberReview(plan,t)??conflict("Missing signal review.");
  const fields={ticket:ticketFor(p.id,t.id,work.attempt),path:c.path,unit:c.unit,
    expected:gate.signal.request.expected,hold:gate.signal.request.hold,timeUnit:gate.signal.unit};
  if(c.kind==="collect")return {...fields,kind:c.kind,issuedAt:work.issuedAt,
    lo:c.lo,hi:c.hi,error:c.error,freshMs:c.freshMs};
  const posts=c.observes.map((path,i)=>{
    const sample=p.work[t.needs[i]]?.sample??conflict("Missing subscribed report for "+path+".");
    return {path,index:sample.index,validThrough:sample.validThrough};
  });
  const key=posts.map(c=>c.index).join("")||"*";
  const rule=c.rules.find(r=>r.key===key)??conflict("No rule matches the local reports.");
  return {...fields,kind:c.kind,key,exact:rule.exact,posts};
}
export function acceptSignal(plan:Plan,p:Project,t:Task,text:string,at:number) {
  const request=signalRequest(plan,p,t)??conflict("No signal work is leased.");
  const check=(data:{ticket:string;evidence:string})=>{
    if(data.ticket!==request.ticket)conflict("Use the ticket from this claim.");
    if(Object.values(p.work).some(r=>r.evidence===data.evidence))conflict("Use a distinct evidence reference.");
  };
  const raw=checkedJson(text,true);
  if(request.kind==="collect"&&t.signal?.kind==="collect"){
    const parsed=reading.safeParse(raw);
    if(!parsed.success)return conflict("Report ticket, evidence, unit, value and atMs as JSON.");
    const data=parsed.data;
    check(data);
    if(data.unit!==request.unit)conflict("Match the assigned units exactly.");
    if(request.issuedAt===undefined||data.atMs<request.issuedAt||data.atMs>at)
      conflict("Use the actual reading time in milliseconds between claim and receipt.");
    const value=decimal(data.value),err=decimal(request.error);
    if(value.cmp(decimal(request.lo).minus(err))<0||value.cmp(decimal(request.hi).plus(err))>0)
      conflict("The observation falls outside the declared range and reading error.");
    const k=t.signal.cuts.findIndex(x=>value.cmp(decimal(x))<=0);
    const sample={index:k<0?t.signal.cuts.length:k,takenAt:data.atMs,validThrough:data.atMs+request.freshMs};
    fresh(sample,at);
    // Keep the evidence reference and typed category. Do not persist the
    // original reading, quotes, or any unreviewed client metadata.
    return {sample,evidence:data.evidence,
      result:JSON.stringify({ticket:request.ticket,evidence:data.evidence,...sample})};
  }
  if(request.kind!=="confirm")return conflict("Unknown signal assignment.");
  const parsed=confirmed.safeParse(raw);
  if(!parsed.success)return conflict("Confirm the assigned ticket, evidence, key and exact value as JSON.");
  const data=parsed.data;
  check(data);
  if(data.exact!==request.exact||data.key!==request.key)
    conflict("This command disagrees with the checked local rule.");
  for(const id of t.needs)if(!t.waitOnly?.includes(id))fresh(p.work[id].sample!,at);
  return {evidence:data.evidence,result:JSON.stringify({ticket:data.ticket,evidence:data.evidence,exact:data.exact,key:data.key})};
}

// Validate the persisted attempt records at the review boundary as well
// as on arrival. This check uses categories only. Sampling accuracy and
// the external evidence store remain the responsibility of the operator.
function checkLedger(plan:Plan,p:Project,g:Group):"conflict"|"pending"|"consistent"{
  const refs=new Set<string>();
  const collectors=new Set(g.samples.flatMap(t=>p.work[t.id].workers??[]));
  const review=p.work[g.review.id];
  let incomplete=false;
  for(const t of [...g.samples,...g.controls]){
    const w=p.work[t.id],s=t.signal;
    if(s.kind==="confirm"&&w.workers?.some(x=>collectors.has(x)))return "conflict";
    if(review.holder&&w.workers?.includes(review.holder))return "conflict";
    if(w.phase!=="done"){
      if(w.sample||w.evidence)return "conflict";
      incomplete=true;
      continue;
    }
    const ref=w.evidence;
    if(!ref||!base.evidence.safeParse(ref).success||refs.has(ref)||!w.holder||!w.workers?.includes(w.holder)||
      w.issuedAt===undefined||w.finishedAt===undefined||w.issuedAt>w.finishedAt||w.issuedAt<p.createdAt||
      (review.finishedAt!==undefined&&w.finishedAt>review.finishedAt))return "conflict";
    refs.add(ref);
    const ticket=ticketFor(p.id,t.id,w.attempt);
    if(s.kind==="collect"){
      const q=w.sample;
      if(!q||!Number.isInteger(q.index)||q.index<0||q.index>s.cuts.length||w.issuedAt>q.takenAt||
        q.takenAt>w.finishedAt||q.validThrough!==q.takenAt+s.freshMs||w.finishedAt>q.validThrough||
        (review.finishedAt!==undefined&&review.finishedAt>q.validThrough)||
        w.result!==JSON.stringify({ticket,evidence:ref,index:q.index,takenAt:q.takenAt,validThrough:q.validThrough}))return "conflict";
    }else{
      if(s.observes.some((_,i)=>(p.work[t.needs[i]].finishedAt??Infinity)>w.issuedAt!))return "conflict";
      const job=signalRequest(plan,p,t);
      if(job?.kind!=="confirm"||job.posts.some(q=>q.validThrough<w.finishedAt!)||
        w.result!==JSON.stringify({ticket,evidence:ref,exact:job.exact,key:job.key}))return "conflict";
    }
  }
  if((review.phase==="done"||review.phase==="rejected")&&(!review.holder?.startsWith("user:")||review.finishedAt===undefined))
    return "conflict";
  if(incomplete)return review.phase==="done"||review.phase==="rejected"?"conflict":"pending";
  return "consistent";
}

export function roundState(plan:Plan,p:Project,group:Group){
  const {review,samples,controls}=group;
  const {signal}=review;
  const receipts=samples.map(t=>{
    const {sample,evidence,issuedAt,finishedAt}=p.work[t.id];
    return {id:t.id,path:t.signal.path,evidence,issuedAt,finishedAt,...sample};
  });
  const received=receipts.every(r=>r.index!==undefined);
  const key=received?"c"+receipts.map(r=>r.index).join(""):undefined;
  const total=signal.costs.find(c=>c.key===key)?.total;
  const records=checkLedger(plan,p,group);
  const decisions=controls.map(t=>{
    const work=p.work[t.id];
    const ready=t.signal.observes.every((_,i)=>p.work[t.needs[i]].sample);
    const job=ready&&records!=="conflict"?signalRequest(plan,p,t):undefined;
    return {id:t.id,control:t.signal.path,unit:t.signal.unit,evidence:work.evidence,
      key:job?.kind==="confirm"?job.key:undefined,exact:job?.kind==="confirm"?job.exact:undefined,
      issuedAt:work.issuedAt,finishedAt:work.finishedAt,confirmed:work.phase==="done"};
  });
  const lifetime=receipts.flatMap(r=>r.validThrough===undefined?[]:[r.validThrough]);
  const gate=p.work[review.id];
  return {review:review.id, records, ...signal.request, horizon:signal.horizon,timeUnit:signal.unit,fee:signal.fee,
    worst:signal.worst,key,total,receipts,decisions,validThrough:lifetime.length?Math.min(...lifetime):undefined,
    complete:records==="consistent"&&received&&decisions.every(r=>r.confirmed),approved:records==="consistent"&&gate.phase==="done",closedAt:gate.finishedAt,
    external_action_authorized:false as const};
}

export function reviewSignal(plan:Plan,p:Project,t:Task,actor:string,at:number){
  const group=groups(plan).find(g=>g.review.id===t.id)??conflict("The signal review is incomplete.");
  if(!canReviewSignals(plan,p,t,actor))conflict("An independent person must review this signal round.");
  for(const q of [...group.samples,...group.controls]){
    const work=p.work[q.id];
    if(work.phase!=="done"||!work.evidence)conflict("Every job needs a confirmed receipt.");
    if(q.signal.kind==="collect")fresh(work.sample??conflict("Missing observation."),at);
  }
  const state=roundState(plan,p,group);
  if([...state.receipts,...state.decisions].some(row=>(row.finishedAt??Infinity)>at))
    conflict("The project clock precedes a receipt.");
  if(state.records==="conflict")conflict("The stored evidence disagrees with the checked round. Hold for investigation.");
  if(!state.complete||!state.total)conflict("This round has not reproduced a checked allocation.");
  // Consumers receive a reference to the reviewed round and cost, without
  // command values, individual observations, sensor references or actor ids.
  return JSON.stringify({project:p.id,review:t.id,source:state.source,expected:state.expected,
    inspect:state.inspect,total:state.total,approvedAt:at,validThrough:state.validThrough,
    external_action_authorized:false});
}
