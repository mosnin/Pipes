import { z } from "zod";
import { canonicalJson } from "@/domain/runs/version";
import { fail } from "../format";
import type { Packet } from "./run";

const ref=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/);
const base={round:z.number().int().min(1).max(64),receipt:ref};
export const entry=z.discriminatedUnion("kind",[
  z.strictObject({...base,kind:z.literal("setting"),job:z.number().int().min(0).max(63),
    crew:z.array(ref).min(1).max(64),outcome:z.enum(["confirmed","failed","uncertain"]),value:z.number().finite().optional()}),
  z.strictObject({...base,kind:z.literal("review"),reviewer:ref,reading:z.number().finite(),accepted:z.boolean()})
]);
export const record=z.strictObject({
  plan:z.string().regex(/^ftr_[0-9a-f]{64}$/),entries:z.array(entry).max(192)
});
export type Entry=z.output<typeof entry>;
export type Journal=z.output<typeof record>;
export type Position={
  status:"waiting"|"review"|"complete"|"held";
  round:number; reviewed:number; known:number; pending:number[]; confirmed:number[];
  duplicates:number; stop?:number; issue?:string; external_action_authorized:false;
};

// Check a report sequence against a locally replayed plan. This pure check
// has no access to a job runner and cannot vouch for an actor or a sensor.
export function follow(file:Packet,value:unknown):Position{
  const parsed=record.safeParse(value);
  if(!parsed.success)fail("Use the review reference and up to 192 typed reports with short local identifiers.");
  const log=parsed.data;
  if(log.plan!==file.digest)fail("The reports refer to a different plan. Recheck the source and rules.");
  const {quote,rule,schedule:{steps}}=file.report;
  let reviewed=0,known=0,duplicates=0;
  const used=new Set<string>(),done=new Set<number>(),seen=new Map<string,string>();
  const actors=new Set<string>(),reviewers=new Set<string>();
  const result=(issue?:string,stop?:number):Position=>{
    const round=steps[reviewed];
    const pending=round?.jobs.filter(i=>!done.has(i))??[];
    const status=issue?"held":!round?"complete":pending.length?"waiting":"review";
    return {status,reviewed,known,duplicates,confirmed:Array.from(done),round:round?reviewed+1:reviewed,
      pending:issue?[]:pending,...(issue?{issue,stop}:{}),external_action_authorized:false};
  };
  if(!steps.length)return result("No verified sequence is available.");
  for(const [i,e] of log.entries.entries()){
    const id=canonicalJson(e);
    if(seen.has(e.receipt)){
      if(seen.get(e.receipt)!==id)return result("A receipt was reused for a different report.",i);
      duplicates++;
      continue;
    }
    seen.set(e.receipt,id);
    const r=steps[reviewed];
    if(!r||e.round!==reviewed+1)return result("This report belongs to a different round.",i);
    if(e.kind==="setting"){
      if(!r.jobs.includes(e.job)||done.has(e.job))return result("This change is outside the pending set.",i);
      const setting=quote.changes[e.job];
      if(e.crew.length!==(rule.workers[setting.path]??1)||new Set(e.crew).size!==e.crew.length)
        return result("The reported team does not match the required staffing.",i);
      if(e.crew.some(p=>used.has(p)||reviewers.has(p)))
        return result("A participant is already assigned or has acted as a reviewer.",i);
      if(e.outcome!=="confirmed")return result("An outcome is "+e.outcome+". Reconcile the original receipt before any further work.",i);
      if(e.value!==setting.to)return result("The reported value differs from the proposal.",i);
      e.crew.forEach(p=>{used.add(p);actors.add(p);});
      done.add(e.job);
      const mask=r.jobs.reduce((b,j,k)=>b|(done.has(j)?1<<k:0),0);
      known=r.cases[mask];
    }else{
      if(done.size!==r.jobs.length)return result("Review arrived before every change was confirmed.",i);
      if(actors.has(e.reviewer))return result("The reviewer also reported a change.",i);
      if(!e.accepted)return result("The independent reviewer declined this round.",i);
      if(rule.direction==="minimum"?e.reading<rule.bound:e.reading>rule.bound)
        return result("The observed reading misses the requested bound.",i);
      reviewers.add(e.reviewer);
      known=r.to;
      reviewed++;
      used.clear();
      done.clear();
    }
  }
  return result();
}
