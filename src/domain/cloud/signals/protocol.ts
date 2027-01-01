import { z } from "zod";
import { RunError } from "@/domain/runs/engine";
import type { Plan, Task } from "../plan";
import type { Project } from "../runtime";

const name=z.string().min(1).max(1024);
const unit=z.string().max(80);
const exact=z.string().regex(/^-?[0-9]{1,270}(?:\/[1-9][0-9]{0,269})?$/);
export const spec=z.strictObject({
  source:z.string().regex(/^fs_[a-f0-9]{64}$/),expected:z.string().regex(/^frc_[a-f0-9]{64}$/),
  inspect:z.string().regex(/^s[01]{0,5}$/),hold:z.number().nonnegative()
});
export type Spec=z.output<typeof spec>;
// Bind a single dispatch to the intended occurrence and next lease. Other
// tasks in the same project may advance its revision concurrently.
export const signalPassGuard=z.strictObject({
  review:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/),
  version:z.string().regex(/^bp_[a-f0-9]{32}$/),
  attempt:z.number().int().positive(),before:z.number().int().positive()
});
export const signalGuard=z.strictObject({
  expected:spec.shape.expected,cap:z.number().int().nonnegative(),pass:signalPassGuard.optional()
});
export const signalSchema=z.discriminatedUnion("kind",[
  z.strictObject({
    kind:z.literal("collect"),path:name,unit,lo:z.number(),hi:z.number(),error:z.number().nonnegative(),
    cuts:z.array(z.number()).min(1).max(4),freshMs:z.number().int().nonnegative()
  }),
  z.strictObject({
    kind:z.literal("confirm"),path:name,unit,observes:z.array(name).max(5),
    rules:z.array(z.strictObject({key:z.string().regex(/^(?:\*|[0-4]{1,5})$/),exact,decimal:z.number().optional()})).min(1).max(32)
  }),
  z.strictObject({
    kind:z.literal("review"),request:spec,unit,horizon:z.number().nonnegative(),
    msPerUnit:z.number().int().positive(),fee:exact,worst:exact,
    order:z.array(name).max(5),
    costs:z.array(z.strictObject({key:z.string().regex(/^c[0-4]{0,5}$/),total:exact})).min(1).max(32)
  })
]);
export type Signal=z.output<typeof signalSchema>;
export type Review=Task & {signal:Extract<Signal,{kind:"review"}>};
export type Collector=Task & {signal:Extract<Signal,{kind:"collect"}>};
export type Controller=Task & {signal:Extract<Signal,{kind:"confirm"}>};
export type Sample={index:number; takenAt:number; validThrough:number};
export function memberReview(plan:Plan,t:Task){
  const id=t.signal?.kind==="review"?t.id:t.duties?.[0]?.group;
  return t.signal && plan.tasks.find((q):q is Review=>q.id===id&&q.signal?.kind==="review");
}
export function groups(plan:Plan){
  const reviews=plan.tasks.filter((t):t is Review=>t.signal?.kind==="review");
  return reviews.map(review=>{
    const members=plan.tasks.filter(t=>t.signal&&t.signal.kind!=="review"&&t.duties?.[0]?.group===review.id);
    const samples=members.filter((t):t is Collector=>t.signal?.kind==="collect");
    samples.sort((a,b)=>review.signal.order.indexOf(a.signal.path)-review.signal.order.indexOf(b.signal.path));
    const controls=members.filter((t):t is Controller=>t.signal?.kind==="confirm");
    controls.sort((a,b)=>review.needs.indexOf(a.id)-review.needs.indexOf(b.id));
    return {review,samples,controls};
  });
}
export type Group=ReturnType<typeof groups>[number];
export const conflict=(msg:string):never=>{throw new RunError("conflict",msg);};
const bad=(msg:string):never=>{throw new RunError("bad_request",msg);};
const same=(xs:string[],ys:string[])=>xs.length===ys.length&&xs.every((x,i)=>x===ys[i]);

// Reuse the review's namespaced id as the duty anchor. A component may
// wait for its environment, but only a reviewed summary can leave it.
// At the version boundary each table is additionally rebuilt from source.
export function validateSignals(plan:Plan){
  const all=plan.tasks.filter(t=>t.signal);
  if(!all.length)return;
  const rounds=groups(plan);
  if(rounds.length>16)bad("Use at most 16 signal rounds in one system.");
  let count=0;
  for(const {review,samples,controls} of rounds){
    const members=[...samples,...controls];
    count+=members.length+1;
    const spec=review.signal;
    if(review.kind!=="approval" || review.duties || !controls.length || review.waitOnly?.length ||
      !same(review.needs,controls.map(t=>t.id)) || !same(spec.order,samples.map(t=>t.signal.path)) ||
      new Set(spec.order).size!==samples.length || new Set(controls.map(t=>t.signal.path)).size!==controls.length)
      bad("Review every control in one complete signal round.");
    for(const t of [...members,review]) {
      if(t.routes||t.when||t.merge||t.rule||t.guard||t.turn||t.measurement||t.toolkit||t.voteLimit||t.effect!=="read")
        bad("Keep the signal round read-only and unconditional.");
      if(t===review)continue;
      const observed=t.signal!.kind==="confirm"?t.signal!.observes:[];
      const inputs=t.needs.filter(k=>!t.waitOnly?.includes(k));
      if(t.kind!=="agent" || t.duties?.length!==1 || t.duties[0].side!==(t.signal!.kind==="collect"?"build":"review") ||
        inputs.length!==observed.length || inputs.some((id,i)=>!samples.some(q=>q.id===id&&q.signal.path===observed[i])) ||
        (inputs.length&&t.waitOnly?.length))
        bad("Use only the subscribed observations and separate collector and controller duties.");
    }
    const privateIds=new Set(members.map(t=>t.id));
    for(const t of plan.tasks) {
      if(t.needs.includes(review.id)&&t.effect==="external")
        bad("Reviewing modeled commands cannot authorize an external action.");
      if(!t.needs.some(k=>privateIds.has(k)))continue;
      if(t!==review && (!privateIds.has(t.id)||t.signal?.kind!=="confirm"||t.waitOnly?.length))
        bad("Only an approved signal summary can leave this round.");
    }
  }
  // A workflow can contain its own effects. A model review is never its
  // release gate, including when ordinary tasks carry the summary.
  const unreviewed=new Set<string>();
  for(const t of plan.tasks){
    if(t.signal?.kind==="review"){unreviewed.add(t.id);continue;}
    if(!t.needs.some(id=>unreviewed.has(id))||t.kind==="approval")continue;
    if(t.kind==="workflow")bad("Place an independent release decision between a signal round and a workflow.");
    unreviewed.add(t.id);
  }
  if(count!==all.length)bad("A signal task is missing its own review and duty group.");
}

export function canReviewSignals(plan:Plan,p:Project,t:Task,actor:string){
  if(t.signal?.kind!=="review")return true;
  return !plan.tasks.some(q=>q.signal && q.duties?.[0]?.group===t.id &&
    p.work[q.id].workers?.includes("user:"+actor));
}

export function nextExpiry(plan:Plan,p:Project){
  let due=Infinity;
  for(const t of plan.tasks)if(t.signal?.kind==="collect"){
    const sample=p.work[t.id].sample, gate=t.duties![0].group;
    if(sample&&p.work[gate].phase!=="done")due=Math.min(due,sample.validThrough+1);
  }
  return due;
}
