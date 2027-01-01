import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { sameContent } from "../composition";
import { changeSpec } from "../contributions/model";
import { explainChange } from "../contributions/agent";
import { members } from "../contributions/orders";
import { address, fail } from "../format";
import { transferClock,transferPlan,shiftTransfer } from "../examples/shift-transfer";
import { timingAgent } from "../arrival/agent";
import { changeover } from "../examples/changeover";
import { campusRequest, design, packet, reference, solve, tryRound } from "./run";
import { policy, variationLimits } from "./waves";
import { follow, record } from "./ledger";

const ask=z.strictObject({
  show:z.enum(["settings","targets","summary","quote","options","round","case","hazard","test","follow","timed"]).default("summary"),
  spec:changeSpec.optional(),rule:policy.optional(),preset:z.enum(["changeover","transfer"]).optional(),timing:z.record(z.string(),z.unknown()).optional(),
  expected:z.string().regex(/^(?:fcs|ftq|ftr)_[0-9a-f]{64}$/).optional(),
  round:z.number().int().min(1).max(64).optional(),at:z.number().int().min(0).max(3071).optional(),
  paths:z.array(address).min(1).max(variationLimits.width).optional(),journal:record.optional()
});

export async function checkTransition(a:Assembly,value:unknown,offset=0,limit=6) {
  const q=parse(ask,value);
  const {show,at,round,spec,rule,preset,expected,paths,journal}=q;
  const page=<T>(items:T[],max=8)=>{
    const end=offset+Math.min(limit,max);
    const result={items:items.slice(offset,end),total:items.length,...(end<items.length&&{next:end})};
    if(JSON.stringify(result).length>16000)fail("Use a smaller page for this system.");
    return result;
  };
  if((show==="timed")!==!!q.timing)fail("Supply timing only for timed.");
  if((show==="round")!==(round!==undefined))fail("Supply a round number only for round.");
  if((show==="case"||show==="test")!==(at!==undefined))fail("Supply at only for a case or a test.");
  if((show==="test")!==!!paths)fail("Supply changed paths only for test.");
  if((show==="follow")!==!!journal)fail("Supply a journal only for follow.");
  if(show==="settings"||show==="targets"){
    if(spec||rule||preset)fail("Inspect the open system separately.");
    return explainChange(a,{show,expected},offset,limit);
  }
  if(!!spec===!!preset)fail("Choose the changeover preset or a comparison spec.");
  if(preset==="changeover"&&!sameContent(a.book,changeover()))fail("The preset requires the unmodified campus example.");
  if(preset==="transfer"&&!sameContent(a.book,shiftTransfer()))fail("Use the unmodified shift transfer example.");
  const defaults=preset==="transfer"?transferPlan:campusRequest;
  const d=design(a,{spec:spec??defaults.spec,rule:rule??(preset?defaults.rule:undefined)});
  const ref=await reference(a,d);
  if(expected&&!expected.startsWith("ftr_")&&expected!==ref.request&&expected!==ref.source)
    fail("The source or release rules changed. Get a new quote.");
  const {quote,plan}=d.study;
  const brief={...ref,external_action_authorized:false};
  if(show==="quote"){
    if(expected?.startsWith("ftr_"))fail("Use the source or request reference for a quote.");
    const {cases,calls,work,limit:budget,runnable}=quote;
    return {...brief,cases,calls,work,budget,runnable,...page(quote.changes.map((v,job)=>({job,...v})))};
  }
  if(at!==undefined&&at>=quote.cases)fail("Choose an existing case.");
  const answer=solve(a,d),file=await packet(a,d,answer);
  if(expected?.startsWith("ftr_")&&expected!==file.digest)fail("The plan changed. Check the evidence again.");
  if(show==="timed")return timingAgent(a,file,q.timing,offset,limit,preset==="transfer"?transferClock:undefined);
  const {schedule:s}=answer;
  const info={...brief,digest:file.digest,status:s.status,unit:answer.unit};
  if(show==="options")return {...info,...page(s.levels)};
  if(show==="case")return {...info,at,...answer.facts[at!],earliest:s.reach[at!],...page(members(plan,at!))};
  if(show==="round"||show==="hazard"||show==="test"){
    const step=show==="hazard"?s.hazard:show==="test"?tryRound(d,answer,at!,paths!):s.steps[round!-1];
    if(!step&&show==="hazard")return {...info,found:false};
    if(!step)return fail("Choose a round in the selected plan.");
    const {staff,from,to,status:check,worst,witness,cases}=step;
    return {...info,round,staff,from,to,check,worst,witness,combinations:cases.length,
      ...page(step.jobs.map(job=>({job,...quote.changes[job],workers:answer.rule.workers[quote.changes[job].path]??1})))};
  }
  if(show==="follow"){
    const {external_action_authorized, ...position}=follow(file,journal);
    return {...info,external_action_authorized,position,...page(position.pending.map(job=>({
      job,...quote.changes[job],workers:answer.rule.workers[quote.changes[job].path]??1
    })))};
  }
  return {...info,counts:answer.counts,selected:s.best,first:s.first,guarantee:s.guarantee,meets:s.meets,
    unresolved:s.unresolved,total:s.total,deadline:s.limit,hazard:s.hazard?.witness};
}
