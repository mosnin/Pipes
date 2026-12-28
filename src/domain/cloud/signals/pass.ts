import {z} from "zod";
import {canonicalJson,sha256Hex} from "../../runs/version";
import type {Group} from "./protocol";
import type {Project} from "../runtime";
import type {Plan} from "../plan";

// This is an unsigned draft. Authority comes from an independent operator
// placing the reviewed file in the private bucket for one organization and role.
const id=z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/);
const instant=z.number().int().min(1).max(8640000000000000);
const unit=z.string().max(80);
const path=z.string().min(1).max(1024);
const whole=z.number().int().nonnegative();
const charge=whole.max(1_000_000_000_000);
const exact=z.string().regex(/^-?[0-9]{1,270}(?:\/[1-9][0-9]{0,269})?$/);
const slot={task:id,attempt:whole.min(1).max(4),cap:charge,path,unit};
const distinct=(items:string[])=>new Set(items).size===items.length;
const collection=z.strictObject({...slot,kind:z.literal("collect"),
  lo:z.number(),hi:z.number(),error:z.number().nonnegative(),freshMs:whole.min(1).max(365*86400000)
}).refine(q=>q.lo<=q.hi);
const confirmation=z.strictObject({...slot,kind:z.literal("confirm"),
  observes:z.array(path).max(5),rules:z.array(z.strictObject({key:z.string().regex(/^(?:\*|[0-4]{1,5})$/),exact})).min(1).max(32)
}).refine(q=>distinct(q.observes)&&distinct(q.rules.map(r=>r.key))&&q.rules.every(r=>
  q.observes.length?r.key!=="*"&&r.key.length===q.observes.length:r.key==="*"));
export const role=z.enum(["Collector","Controller"]);
export type SignalRole=z.infer<typeof role>;
export const passId=z.string().regex(/^fsp_[a-f0-9]{64}$/);
const common={
  project:z.string().regex(/^prj_[0-9a-f]{32}$/),review:id,version:z.string().regex(/^bp_[0-9a-f]{32}$/),
  environment:z.enum(["sample","workspace"]),role,expected:z.string().regex(/^frc_[0-9a-f]{64}$/),
  external_action_authorized:z.literal(false)
};
export const MAX_PASS_BYTES=196608;
export const signalPass=z.strictObject({
  format:z.literal("fabric1.signal-pass.v1"),...common,issuedAt:instant,before:instant,
  timeUnit:unit,hold:z.number().nonnegative(),concurrency:whole.min(1).max(4),
  tasks:z.array(z.union([collection,confirmation])).min(1).max(32),budgetMicros:whole
}).refine(q=>q.before>q.issuedAt&&q.before-q.issuedAt<=900000&&q.concurrency<=q.tasks.length&&
  distinct(q.tasks.map(t=>t.task))&&distinct(q.tasks.map(t=>t.path))&&
  q.tasks.every(t=>(t.kind==="collect")===(q.role==="Collector"))&&
  q.budgetMicros===q.tasks.reduce((n,t)=>n+t.cap,0));
export type SignalPass=z.infer<typeof signalPass>;
export type Slot=SignalPass["tasks"][number];
export const envelopeSchema=z.strictObject({reference:passId,pass:signalPass});
export type Envelope=z.infer<typeof envelopeSchema>;

export async function seal(pass:SignalPass):Promise<Envelope>{
  const data=signalPass.parse(pass);
  const body=canonicalJson(data);
  if(new TextEncoder().encode(body).byteLength>MAX_PASS_BYTES-128)throw Error("shorten_pass");
  return {reference:"fsp_"+await sha256Hex(body),pass:data};
}
export async function openPass(value:unknown){
  const file=envelopeSchema.parse(value);
  if(file.reference!==(await seal(file.pass)).reference)throw Error("wrong_reference");
  return file;
}
export function assignmentRows(group:Group,project:Project,side:SignalRole):Slot[]{
  const list=side==="Collector"?group.samples:group.controls;
  return list.map(task=>{
    const signal=task.signal;
    const fixed={task:task.id,attempt:project.work[task.id].attempt+1,cap:task.costMicros,path:signal.path,unit:signal.unit};
    if(signal.kind==="collect"){
      const {lo,hi,error,freshMs}=signal;
      return {...fixed,kind:signal.kind,lo,hi,error,freshMs};
    }
    return {...fixed,kind:signal.kind,observes:signal.observes,rules:signal.rules.map(({key,exact})=>({key,exact}))};
  });
}

export function draftPass(group:Group,project:Project,plan:Plan,opts:{
  side:SignalRole;ready:string[];selected:string[];now:number;minutes:number;parallel:number;sample:boolean
}){
  const {side,ready,selected,now,minutes,parallel,sample}=opts;
  if(project.state!=="running"||!distinct(selected)||!selected.length||
    !selected.every(id=>ready.includes(id)&&project.work[id]?.phase==="pending"))throw Error("check_ready");
  const tasks=assignmentRows(group,project,side).filter(t=>selected.includes(t.task));
  if(tasks.length!==selected.length)throw Error("check_tasks");
  const spec=group.review.signal;
  const expires=group.samples.map(t=>project.work[t.id].sample).flatMap(s=>s?[s.validThrough+1]:[]);
  const before=Math.min(now+minutes*60000,project.createdAt+plan.policy.deadlineMs,...expires);
  const concurrency=Math.min(tasks.length,plan.policy.parallelism,parallel);
  return signalPass.parse({format:"fabric1.signal-pass.v1",environment:sample?"sample":"workspace",
    project:project.id,version:project.version,role:side,review:group.review.id,expected:spec.request.expected,
    issuedAt:now,before,timeUnit:spec.unit,hold:spec.request.hold,concurrency,tasks,
    budgetMicros:tasks.reduce((n,t)=>n+t.cap,0),external_action_authorized:false});
}
export function evidenceFor(ref:string,slot:number){
  return "pass."+ref.slice(4)+"."+slot;
}
export const statusRow=z.strictObject({
  task:id,attempt:whole.min(1).max(4),cap:charge,costMicros:charge.optional(),
  state:z.enum(["recorded","unavailable","check","unstarted"])
}).refine(r=>r.state==="recorded"?r.costMicros!==undefined&&r.costMicros<=r.cap:r.costMicros===undefined);
export type StatusRow=z.infer<typeof statusRow>;
export const runReceipt=z.strictObject({
  format:z.literal("fabric1.signal-dispatch.v1"),...common,reference:passId,
  startedAt:instant,endedAt:instant,status:z.enum(["complete","partial","stopped"]),
  calls:whole.max(96),budgetMicros:whole,committedMicros:whole,unresolvedMicros:whole,
  rows:z.array(statusRow).min(1).max(32)
}).refine(r=>r.endedAt>=r.startedAt&&distinct(r.rows.map(t=>t.task))&&
  r.rows.reduce((n,t)=>n+t.cap,0)===r.budgetMicros&&
  r.rows.reduce((n,t)=>n+(t.costMicros??0),0)===r.committedMicros&&
  r.rows.reduce((n,t)=>n+(t.state==="check"?t.cap:0),0)===r.unresolvedMicros&&
  r.status===(r.rows.some(t=>t.state==="check"||t.state==="unstarted")?"stopped":
    r.rows.every(t=>t.state==="recorded")?"complete":"partial"));
export type RunReceipt=z.infer<typeof runReceipt>;

// A dispatch receipt is a lead for an operator. Only the project ledger can
// corroborate a reported success. The file never advances project state.
export function compareReceipt(group:Group,project:Project,raw:unknown,sample:boolean){
  const report=runReceipt.parse(raw);
  if(report.project!==project.id||report.version!==project.version||
    report.expected!==group.review.signal.request.expected||report.review!==group.review.id||
    report.environment!==(sample?"sample":"workspace"))throw Error("wrong_round");
  const members=report.role==="Controller"?group.controls:group.samples;
  const rows=report.rows.map((row,i)=>{
    const t=members.find(t=>t.id===row.task);
    if(!t||t.costMicros!==row.cap)throw Error("wrong_task");
    const w=project.work[t.id];
    const matches=w.phase==="done"&&w.evidence===evidenceFor(report.reference,i)&&w.attempt===row.attempt&&
      (w.charged>=(row.costMicros??0))&&(w.attempt>1||row.costMicros===undefined||w.charged===row.costMicros);
    return {...row,check:matches?"confirmed":row.state==="recorded"?"unconfirmed":"inspect"};
  });
  return {report,rows,confirmed:rows.filter(r=>r.check==="confirmed").length};
}
