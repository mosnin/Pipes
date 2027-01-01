import {z} from "zod";
import type {Assembly} from "../assemble";
import {sameContent} from "../composition";
import {fail} from "../format";
import {releaseId} from "../release";
import {sliceNetwork} from "../failure/network";
import {inferenceService} from "../examples/inference";
import {indexModel,repairSchema} from "./model";
import {grid} from "./grid";
import {forecast} from "./forecast";
import {prepare,exposure,summarize} from "./outage/report";
import {reviewRates} from "./rates/review";
import {incident} from "./example";
import {identify,pin,ranking,report,stateIndex} from "./advice";

const ask=z.strictObject({
  path:z.string().max(2200).default(""),
  show:z.enum(["causes","quote","summary","policies","timeline","groups","states","choice","rows","exposure-cost","exposure","exposure-history","exposure-file","rate-layout","rate-review","rate-estimates","rate-draft"]).default("summary"),
  spec:repairSchema.optional(),preset:z.literal("inference").optional(),
  expected:z.string().regex(/^(?:fs|frq|frp)_[a-f0-9]{64}$/).optional(),
  step:z.number().int().min(0).max(47).optional(),
  clocks:z.record(z.string(),z.unknown()).optional(),
  coverage:z.union([z.literal(.90),z.literal(.95),z.literal(.99)]).optional(),
  risk:z.strictObject({budget:z.number().min(0).max(525600),allowed:z.number().min(0).max(1),
    level:z.number().min(.001).max(.999999),degree:z.union([z.literal(6),z.literal(8),z.literal(10),z.literal(12)]).optional()}).optional(),
  counts:z.array(z.number().int().min(0).max(192)).min(1).max(24).optional(),
  rule:z.string().min(1).max(40).optional()
});

export async function planRepairs(a:Assembly,query:unknown,offset=0,limit=12){
  const parsed=ask.safeParse(query);
  if(!parsed.success)fail("Check repair study input at "+(parsed.error.issues[0]?.path.join(".")||"query")+".");
  const q=parsed.data;
  const {show,path,spec,preset,expected,step,counts,rule}=q;
  const page=<T>(values:T[],cap=24)=>{
    const items=values.slice(offset,offset+Math.min(cap,limit));
    const end=offset+items.length;
    const result={items,total:values.length,...(end<values.length&&{next:end})};
    if(JSON.stringify(result).length>16000)fail("Use a smaller repair study page.");
    return result;
  };
  if((show==="choice"||show==="states")!==(step!==undefined))fail("Give a zero-based inspection step for choice or states only.");
  if((show==="choice")!==!!counts)fail("Use a complete set of counts only for choice.");
  const totals=show==="rate-review"||show==="rate-estimates"||show==="rate-draft";
  if(totals!==!!q.clocks||!totals&&q.coverage!==undefined)
    fail("Use aggregate clocks only with rate-review, rate-estimates or rate-draft.");
  const tail=show.startsWith("exposure");
  if(tail!==!!q.risk)fail("Use risk with exposure-cost, exposure, exposure-history or exposure-file only.");
  if(tail&&!expected?.startsWith("frp_"))fail("Pin the verified policy digest before an outage study.");
  if(tail&&spec&&q.risk!.budget>spec.hours*60)fail("Choose a budget no longer than the study.");
  if(rule!==undefined&&show!=="timeline"&&!tail)fail("Choose a rule only for a timeline or an outage study.");
  if(show==="causes"){
    if(spec||preset)fail("List causes before choosing rates.");
    const source=await releaseId(a.book);
    if(expected&&expected!==source)fail("This source has changed.");
    const f=sliceNetwork(a,path);
    return {source,path,root:f.root,...page(f.sources.map(({key,event,locations})=>({key,name:event.name,uses:locations.length}))),
      note:"Supply separate hourly clocks. Per-request probabilities do not specify failure or repair rates."};
  }
  if(!!spec===!!preset)fail("Use either a repair specification or the inference preset.");
  if(preset&&(path||!sameContent(a.book,inferenceService())))fail("Use the preset on the original inference service.");
  const input=spec??incident();
  if(show==="quote"){
    const x=indexModel(a,path,input);
    const id=await identify(a,path,x);
    if(expected&&expected!==id.ref&&expected!==id.source)fail("This study has changed.");
    const g=grid(x);
    return {...id,states:x.states,configurations:x.raw,teams:x.model.crews,rules:x.policies.length,groups:x.slots,
      periods:x.model.reviews,rate:g.nu,work:g.work,terms:g.weights.prob.length,external_action_authorized:false};
  }
  if(show==="rate-layout"||q.clocks){
    const x=indexModel(a,path,input);
    const {ref,source}=await identify(a,path,x);
    if(expected!==ref)fail("Pin the matching repair quote for rate evidence.");
    if(show==="rate-layout"){
      // The member order is the flattened order of the model's groups.
      let first=0;
      const items=x.groups.map((g,k)=>{
        const size=x.sizes[k],start=first; first+=size;
        return {group:g.id,start,size};
      });
      return {source,request:ref,crews:x.model.crews,sizes:x.sizes,external_action_authorized:false,
        ...page(items),order:"Flatten causes in group order. Use the local clocks.mjs calculator."};
    }
    const {summary,groups,candidate}=await reviewRates(x,ref,q.clocks,q.coverage);
    if(show==="rate-estimates")return {request:ref,reference:summary.reference,coverage:summary.coverage,
      ...page(groups,8),external_action_authorized:false};
    if(show==="rate-draft"){
      const proposed=indexModel(a,path,candidate);
      grid(proposed);
      const next=await identify(a,path,proposed);
      const items=candidate.groups.map(g=>({id:g.id,failPerHour:g.failPerHour,repairPerHour:g.repairPerHour}));
      return {request:ref,reference:summary.reference,validation:summary.validation,gain:summary.gain,
        candidate:next.ref,items,external_action_authorized:false};
    }
    return summary;
  }
  if(show==="choice"&&!expected?.startsWith("frp_"))fail("Pin the verified policy digest for a choice.");
  const r=forecast(a,path,input),x=r.index;
  if(step!==undefined&&step>=x.model.reviews)fail("Choose a step before the study ends.");
  const {source,ref,digest,rows}=await pin(a,r);
  if(expected&&expected!==digest&&expected!==ref)fail("Recheck the model, rates, rules and policy.");
  const meta={digest,external_action_authorized:false};
  if(q.risk){
    const {budget,allowed,level,degree}=q.risk;
    if(budget>x.model.hours*60)fail("Choose a budget no longer than the study.");
    const review=prepare(r,{degree,rule});
    if(show==="exposure-cost")return {...meta,...review.quote};
    const {record,states,checks}=await exposure(r,{ref,source,digest},review);
    const final=states.at(-1)!;
    const decision={...meta,reference:record.reference,rule:record.rule};
    if(show==="exposure-file"){
      if(JSON.stringify(record).length>24000)fail("Export this curve from the studio.");
      return {...decision,record};
    }
    if(show==="exposure-history"){
      // Every prefix refers to the same full-horizon inspection policy.
      return {...decision,...page(states.map(row=>{
        const {risk,tail}=summarize(row,{budget,allowed,level});
        return {inspection:row.inspections,elapsed:row.horizon,mean:row.mean,chance:risk.chance,
          error:row.error,quantile:tail.minutes,worst:tail.worst};
      }))};
    }
    const {risk,tail,mean}=summarize(final,{budget,allowed,level});
    return {...decision,mean,risk,tail,error:record.error,
      resolution:{truncation:checks.truncation,projection:checks.residual},
      objective:"Evaluate the supplied repair policy. Responsive choices minimize the mean."};
  }
  const variants=[r.primary,...r.fixed];
  switch(show){
    case "policies":return {...meta,...page(x.policies.map((p,i)=>({...p,index:i,minutes:r.fixed[i].final.minutes,downAtEnd:r.fixed[i].final.down})))};
    case "timeline":{
      const run=variants.find(t=>t.id===(rule??"responsive"))??fail("Use responsive or a declared priority rule.");
      return {...meta,rule:run.id,first:x.down[x.initial]?"recovered":"interrupted",...page(run.clock)};
    }
    case "groups":return {...meta,...page(x.groups.map(({id,name,causes,failed,failPerHour,repairPerHour},i)=>({
      id,name,size:causes.length,failed,failPerHour,repairPerHour,stride:x.steps[i],
      failures:r.primary.faults[i],repairs:r.primary.repairs[i]
    })))};
    case "rows":return {...meta,encoding:"One digit per count state, zero-based policy in request order. Read groups for strides.",
      ...page(rows.map((choices,step)=>({step,choices})),1)};
    case "states":{
      const t=step!,stage=r.stages[t];
      const ranked=Array.from(r.primary.populations[t],(mass,state)=>({state,mass})).sort((a,b)=>b.mass-a.mass||a.state-b.state);
      return {...meta,step:t,...page(ranked.map(({state,mass})=>({state,mass,counts:x.counts[state],down:!!x.down[state],
        choice:x.policies[stage.choices[state]].id,minutes:stage.value[state]*60})))};
    }
    case "choice":return {...meta,...ranking(r,stateIndex(x,counts!),step!),
      note:"Complete observation at this review. Priorities hold until the next review. No actuation."};
    default:return {...meta,source,ref,...report(r),staffing:r.roster,tailMinutes:r.checks.tailMinutes,resolutionMinutes:r.resolution,
      assumption:"Hourly exponential clocks, preemptive priorities and complete inspection. Minimum expected downtime among supplied rules."};
  }
}
