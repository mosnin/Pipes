import { z } from "zod";
import { address, fail } from "../format";
import { entry, follow } from "../transitions/ledger";
import type { Packet } from "../transitions/run";
import { calendar, lengths, type Study } from "./clock";
import type { Report } from "./simulation";

const tick=z.number().int().min(0).max(1_500_000);
const completed=z.strictObject({
  issued:tick,arrived:z.record(address,tick),checked:tick,
  receipts:z.array(entry).min(1).max(192)
});
export const reviewFormat="fabric1.reviewed-handoff.v1";
export const handoffs=z.strictObject({
  format:z.literal(reviewFormat).optional(),
  handoff:z.strictObject({value:z.number(),unit:z.string().max(80)}).optional(),
  digest:z.string().regex(/^fag_[0-9a-f]{64}$/),
  policy:z.enum(["fixed","responsive"]).default("responsive"),
  now:tick,completed:z.array(completed).max(64)
});
export type History=z.output<typeof handoffs>;
export type Recommendation={
  status:"held"|"complete"|"due"|"wait";reason?:string;
  round:number;reviewed:number;remaining:number;tick?:number;
  paths:string[];external_action_authorized:false;basis:"schedule"|"records";
  match?:{plan:number;world:number;handoff?:{observed:number;modeled:number;unit:string}};
};

// A branch may consult only completed rounds. Replay all receipts against
// the fresh static plan, then condition on actual completion times. The
// results are proposals, never proof of a caller, wall clock or permission.
export function advise(parent:Packet,s:Study,proof:Report,value:unknown):Recommendation{
  const parsed=handoffs.safeParse(value);
  if(!parsed.success)fail("Supply the timing digest, current tick and one timed receipt group per completed round.");
  const h=parsed.data;
  if(h.digest!==proof.digest||proof.plan!==parent.digest)
    fail("The journal belongs to another timing study. Recheck the source and the plan.");
  const steps=s.steps,decision=proof.report.games[h.policy];
  let worlds=Array.from({length:s.budget.worlds},(_,i)=>i);
  let reviewed=0;
  const position=(status:Recommendation["status"],reason?:string,tick?:number):Recommendation=>({
    status,basis:h.format?"records":"schedule",round:Math.min(steps.length,reviewed+1),reviewed,remaining:worlds.length,
    ...(reason&&{reason}),...(tick!==undefined&&{tick}),
    paths:tick!==undefined?steps[reviewed].jobs.map(j=>s.changes[j].path):[],
    external_action_authorized:false
  });
  const hold=(reason:string)=>position("held",reason);
  if(decision.state!=="pass"||!decision.plans)return hold("This policy has no verified timing guarantee.");
  if(h.handoff&&(!h.format||h.completed.length!==steps.length))
    return hold("Only a final project review can contain a handoff reading.");
  if(h.format&&!h.completed.length)return hold("A reviewed export needs a completed round.");
  if(h.completed.length>steps.length)return hold("Unexpected report after the final round.");
  const pick=()=>{
    const ticks=new Set(worlds.map(i=>calendar(s,decision.plans![i])[reviewed]));
    if(ticks.size!==1)return fail("The next choice would require a future observation.");
    return ticks.values().next().value!;
  };
  let last=0;
  const receipts:z.output<typeof entry>[]=[];
  for(const group of h.completed){
    const step=steps[reviewed],launch=pick();
    if(group.issued!==launch||group.issued<last)return hold("The recorded launch differs from the reviewed schedule.");
    const paths=step.jobs.map(j=>s.changes[j].path);
    if(Object.keys(group.arrived).length!==paths.length||paths.some(t=>!Object.hasOwn(group.arrived,t)))
      return hold("Report an observed completion tick for each change in this round.");
    const end=Math.max(...Object.values(group.arrived));
    const pause=reviewed+1<steps.length?s.clock.review:0;
    if(group.checked<end+pause||group.checked>h.now)return hold("The review is too early or has not occurred yet.");
    if(group.receipts.some(item=>item.round!==reviewed+1))return hold("The receipt belongs to another round.");
    receipts.push(...group.receipts);
    if(receipts.length>192)return hold("Keep the journal to 192 entries.");
    const check=follow(parent,{plan:parent.digest,entries:receipts});
    if(check.issue||check.reviewed!==reviewed+1)return hold(check.issue??"The independent review is incomplete.");
    const possible=worlds.filter(w=>{
      const delay=lengths(s,w);
      return step.jobs.every(j=>group.arrived[s.changes[j].path]===launch+delay[j]);
    });
    if(!possible.length)return hold("Completion fell outside the checked duration windows.");
    worlds=possible;last=group.checked;reviewed++;
  }
  if(reviewed===steps.length){
    // Old simulated journals describe dispatch times only. A reviewed
    // record must cover the final model tick and any terminal constraint.
    if(!h.format)return position("complete");
    if(last!==s.lastTick)return hold("Review the final reading at tick "+s.lastTick+".");
    const target=s.clock.handoff,item=h.handoff;
    if(!!item!==!!target||item&&item.unit!==(proof.report.endUnit??""))
      return hold("Use the required final reading and the exact handoff unit.");
    if(item&&target&&(item.value<(target.min??-Infinity)||item.value>(target.max??Infinity)))
      return hold("The handoff reading misses its required interval.");
    if(worlds.length!==1)return hold("The reviewed durations need to identify exactly one case.");
    const world=worlds[0],plan=decision.plans[world],cell=proof.report.rows[plan*s.budget.worlds+world];
    if(cell?.state!=="pass"||(item&&cell.end===undefined))return hold("Recheck the modeled timeline.");
    return {...position("complete"),match:{plan,world,
      ...(item&&{handoff:{observed:item.value,modeled:cell.end!,unit:item.unit}})}};
  }
  const tick=pick();
  if(tick<h.now)return hold("The planned dispatch tick has passed. Review a new plan.");
  return position(tick===h.now?"due":"wait",undefined,tick);
}
