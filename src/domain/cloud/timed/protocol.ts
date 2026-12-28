import { z } from "zod";
import { RunError } from "@/domain/runs/engine";
import type { Plan, Task } from "../plan";
import type { Project } from "../runtime";

const tick=z.number().int().min(0).max(1_500_000);
const path=z.string().min(1).max(1024);
const unit=z.string().max(80);
const object=z.record(z.string(),z.unknown());
const details=z.string().regex(/^fag_[a-f0-9]{64}$/);
export const sourceSpec=z.strictObject({
  source:z.string().regex(/^fs_[a-f0-9]{64}$/),expected:details,
  strategy:z.enum(["responsive","fixed"]).default("responsive"),
  preset:z.enum(["transfer","changeover"]).optional(),spec:object.optional(),rule:object.optional(),
  clock:object.optional()
}).refine(x=>!!x.preset!==!!x.spec,{message:"Choose the example or a system change specification."});
export type SourceSpec=z.output<typeof sourceSpec>;
export const timedGuard=z.strictObject({
  expected:details,version:z.string().regex(/^bp_[a-f0-9]{32}$/),cap:z.number().int().nonnegative(),
  before:z.number().int().positive().max(8640000000000000).optional(),
  review:z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,47}$/).optional(),attempt:z.number().int().positive().optional()
});
const ordinal=z.number().int().min(0).max(63);
const job=z.strictObject({
  index:ordinal,path,unit,to:z.number(),seats:ordinal.min(1).max(32),
  min:tick.min(1),max:tick.min(1)
});
const gate=z.strictObject({
  path,unit,min:z.number().optional(),max:z.number().optional()
});
const program=z.strictObject({
  request:sourceSpec,plan:z.string().regex(/^ftr_[a-f0-9]{64}$/),origin:z.number(),dt:z.number().positive(),unit,
  finish:tick,deadline:tick,stop:tick,review:tick,bound:gate,handoff:gate.optional(),
  worlds:z.number().int().min(1).max(4096),score:z.number(),
  stages:z.array(z.strictObject({
    jobs:z.array(job).min(1).max(32),starts:z.array(tick).min(1).max(4096)
  })).min(1).max(64)
});
export type Program=z.output<typeof program>;
export const timedSchema=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("observe"),step:ordinal,job:ordinal,seat:ordinal.max(31)}),
  z.strictObject({kind:z.literal("review"),step:ordinal,program:program.optional()})
]);
type Marked=Task&{timed:NonNullable<Task["timed"]>};
export type Stage={members:Marked[];review:Marked};
export type Group={program:Program;review:Marked;stages:Stage[]};
const bad=(msg:string):never=>{throw new RunError("bad_request",msg);};
export const conflict=(msg:string):never=>{throw new RunError("conflict",msg);};

// Follow the actual edges backwards from each final review. No meaning
// depends on an id prefix. Mounting the same system twice is unambiguous.
export function groups(plan:Plan):Group[]{
  const all=plan.tasks.filter((t):t is Marked=>!!t.timed);
  if(!all.length)return [];
  const map=new Map(all.map(t=>[t.id,t]));
  const result:Group[]=[],seen=new Set<string>();
  const consume=(id:string):Marked=>{
    const t=map.get(id);
    if(!t||seen.has(id))return bad("Keep a complete, independent set of observers and reviews in each handoff.");
    if(t.routes||t.when||t.merge||t.rule||t.guard||t.turn||t.measurement||t.toolkit||t.duties||t.signal||t.voteLimit||t.effect!=="read")
      bad("Use a separate, unconditional read-only task in a timed handoff.");
    seen.add(id);
    return t;
  };
  for(const final of all){
    if(final.timed.kind!=="review"||!final.timed.program)continue;
    const p=final.timed.program;
    const stages:Stage[]=[];
    const privateIds=new Set<string>();
    let key=final.id;
    let worlds=1;
    const paths=new Set<string>(),numbers=new Set<number>();
    for(const stage of p.stages){
      if(stage.starts.length!==1&&stage.starts.length!==worlds)bad("Give one launch per earlier observation history.");
      for(const j of stage.jobs){
        if(j.min>j.max||paths.has(j.path)||numbers.has(j.index))bad("Give each handoff job one distinct setting and duration range.");
        paths.add(j.path);numbers.add(j.index);worlds*=j.max-j.min+1;
      }
    }
    if(worlds!==p.worlds||p.finish>p.deadline||p.deadline>p.stop)bad("Check the duration count, finish and deadline.");
    for(let step=p.stages.length-1;step>=0;step--){
      const review=consume(key);
      if(review.kind!=="approval"||review.timed.kind!=="review"||review.timed.step!==step||review.waitOnly?.length||
        (final!==review&&review.timed.program))bad("Review every round in order and store the policy only on the final review.");
      if(review!==final)privateIds.add(review.id);
      const members=review.needs.map(consume);
      let at=0;
      key=members[0]?.needs[0];
      for(const j of p.stages[step].jobs)for(let seat=0;seat<j.seats;seat++){
        const t=members[at++];
        if(!t||t.kind!=="agent"||t.timed.kind!=="observe"||t.timed.step!==step||
          t.timed.job!==j.index||t.timed.seat!==seat||t.needs.length!==(t.waitOnly?.length??0)||
          (step&&(t.needs.length!==1||t.needs[0]!==key))||(!step&&t.needs.some(x=>map.has(x)&&map.get(x)?.timed.kind!=="review")))
          bad("Keep each observer independent. Wait for the preceding review without forwarding reports.");
        privateIds.add(t.id);
      }
      if(at!==members.length)bad("The review must cover the exact observer team.");
      stages.unshift({members,review});
    }
    for(const t of plan.tasks){
      if(t.needs.includes(final.id)&&t.effect==="external")
        bad("A handoff finding cannot authorize an external action.");
      if(t.needs.some(id=>privateIds.has(id))&&!privateIds.has(t.id)&&t!==final)
        bad("Only the reviewed final finding may leave a handoff.");
    }
    result.push({program:p,review:final,stages});
  }
  if(seen.size!==all.length||result.length>16)bad("Use at most 16 complete handoffs in a system.");
  return result;
}
export function groupFor(plan:Plan,t:Task){
  return groups(plan).find(g=>g.stages.some(s=>s.review.id===t.id||s.members.some(m=>m.id===t.id)))
    ??conflict("The reviewed policy for this observer is missing.");
}

export function canReviewTimed(plan:Plan,p:Project,t:Task,user:string){
  if(t.timed?.kind!=="review")return true;
  return !groupFor(plan,t).stages.some(s=>s.members.some(m=>p.work[m.id].workers?.includes("user:"+user)));
}

// A fresh lease cannot erase a previous assignment, even on failed work.
export function timedPools(plan:Plan,p:Project){
  const exclude=new Map<string,Set<string>>();
  for(const group of groups(plan)){
    const reviewers=group.stages.flatMap(s=>p.work[s.review.id].holder??[]);
    for(const s of group.stages){
      for(const t of s.members)exclude.set(t.id,new Set([...reviewers,...s.members.flatMap(
        other=>other!==t?p.work[other.id].workers??[]:[])]));
    }
  }
  return exclude;
}
