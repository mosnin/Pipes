import {z} from "zod";
import {parse} from "@/domain/cloud/plan";
import type {Assembly} from "../assemble";
import {fail} from "../format";
import {releaseId} from "../release";
import type {LocalTables} from "./study";
import {index} from "../modes/study";
import {resolve} from "../modes/compile";
import {checkedId} from "../wiring/record";
import {prepare,request} from "./plan";
import {hash,repriced,study,witness,type Report} from "./receipt";

const slot=z.number().int().min(0).max(511).optional();
const selection=z.strictObject({
  show:z.enum(["groups","drivers","signals","pools","totals","frontier","diagnosis","loads","condition","options","panel","panel_proof","proof"]),
  slot,offset:z.number().int().min(0).max(200000).default(0),limit:z.number().int().min(1).max(6).default(2)
});
const query=z.strictObject({
  show:z.enum(["quote","installations","summary","groups","drivers","signals","pools","totals","frontier","proof","ledger","replay","preview","basis","diagnosis","loads","condition","options","panel","panel_proof","panel_ledger"]).default("summary"),
  slot,include:z.array(selection).min(1).max(4).optional(),
  request:request.optional(),expected:hash.optional(),id:index.optional()
});

export async function inspect(a:Assembly,raw:unknown,offset=0,limit=6,tables?:LocalTables){
  const v=parse(query,raw),{show}=v;
  const base={draft_only:true,external_action_authorized:false};
  if((show==="replay")!==(v.id!==undefined))fail("Use a combination id for replay only.");
  const needsSlot=show==="loads"||show==="condition"||show==="options"||show==="basis";
  if(needsSlot!==(v.slot!==undefined))fail("Use a zero-based slot only for basis, loads, condition and options.");
  if(v.include){
    if(show!=="summary"||offset)fail("Use include with a summary and no outer offset.");
    if(v.include.reduce((n,row)=>n+row.limit,0)>12)fail("Request at most twelve rows across summary pages.");
    const seen=new Set<string>();
    for(const row of v.include){
      if(["loads","condition","options"].includes(row.show)!==(row.slot!==undefined))
        fail("Use a zero-based slot for included loads, condition or options only.");
      if((row.show==="panel_proof"||row.show==="proof")&&row.offset)fail("Request a proof without an offset.");
      const key=[row.show,row.slot,row.offset].join(":");
      if(seen.has(key))fail("Use distinct pages in the summary.");
      seen.add(key);
    }
  }
  if(show==="installations"||show==="basis"){
    if(v.expected||v.request)fail("Discover installed plans before supplying a request or report.");
    const plans=resolve(a);
    if(show==="basis"){
      const unit=plans[v.slot!];
      if(!unit)fail("Choose a listed installation.");
      const {basis,cases,signals}=unit.spec;
      const items=basis.slice(offset,offset+Math.min(limit,6)).map((b,i)=>{
        const at=offset+i,channel=signals.find(s=>s.index===at);
        return [b.path,b.unit,channel?.cost??null,channel?.tolerance??null,cases.map(c=>c.values[at])];
      });
      const next=offset+items.length;
      return {...base,source:await releaseId(a.book),path:unit.path,definition:unit.definition,
        total:basis.length,items,...(next<basis.length?{next}:{})};
    }
    const items=plans.slice(offset,offset+Math.min(8,limit)).map(t=>[t.path,t.definition,t.spec.cases.length]);
    const next=offset+items.length;
    return {...base,source:await releaseId(a.book),total:plans.length,items,...(next<plans.length?{next}:{})};
  }
  if(show==="quote"){
    if(v.expected)fail("Request a fresh quote without a report.");
    return {...base,source:await releaseId(a.book),...prepare(a,v.request).quote};
  }
  if(show!=="summary"&&!v.expected)fail("Use the joint capacity summary identity.");
  const s=await study(a,v.request,undefined,tables);
  if(v.expected&&s.expected!==v.expected)fail("The joint capacity study changed.");
  if(show!=="summary")return detail(a,s,v,offset,limit);
  const {root:r,investment:f}=s;
  const summary={...base,source:s.source,expected:s.expected,total:s.quote.total,selected:r.selected,local:r.local,unknown:r.unknown,
    held:r.held,fit:r.fit,eligible:r.eligible,baseline:s.baseline.count,delta:s.delta,result:s.result,
    models:s.quote.models,copies:s.quote.copies,replays:s.quote.replays,states:r.states,
    ...(s.trace?{trace:{target:s.trace.target,pairs:s.trace.pairs,focus:s.trace.focus,
      ...(s.trace.panel?{panel:s.trace.panel.status}:{})}}:{}),
    ...(s.coupling?{drivers:s.quote.drivers,before:s.coupling.before,removed:s.coupling.removed}:{}),
    ...(f?{cost:f.selected.cost,budget:f.budget}:{}),engine:s.engine};
  if(!v.include)return summary;
  // Keep all projections inside one authorized invocation. Neither the
  // assembly nor observations survive as shared, cross-request cache entries.
  const included:Record<string,unknown>[]=[];
  for(const row of v.include){
    const block:Record<string,unknown>=await detail(a,s,row,row.offset,row.limit);
    for(const field of ["source","expected","draft_only","external_action_authorized"])delete block[field];
    included.push({show:row.show,...(row.slot!==undefined?{slot:row.slot}:{}),...(row.offset?{offset:row.offset}:{}),...block});
  }
  if(new TextEncoder().encode(JSON.stringify(included)).length>16384)
    fail("Request fewer summary rows or page them separately.");
  return {...summary,included};
}

async function detail(a:Assembly,s:Report,v:Pick<z.output<typeof query>,"show"|"slot"|"id">,offset:number,limit:number){
  const {show}=v;
  const tag={draft_only:true,external_action_authorized:false,source:s.source,expected:s.expected};
  const {root:r,investment:f}=s;
  if(show==="panel_proof"||show==="panel_ledger"){
    if(offset)fail("Request the measurement proof once, without an offset.");
    const {measurementSummary}=await import("./measurement-proof");
    return {...tag,...await measurementSummary(s,show==="panel_ledger")};
  }
  if(show==="proof"||show==="ledger"){
    if(offset)fail("Request the proof once, without an offset.");
    const {proofSummary}=await import("./lean");
    return {...tag,...await proofSummary(s,show==="ledger")};
  }
  if(show==="preview")return {...tag,checked:await releaseId(repriced(a,s)),remaining:r.held.count,
    fit:r.fit.count,local:r.local.count,unknown:r.unknown.count};
  function page<T>(rows:T[],maximum=8){
    const items=rows.slice(offset,offset+Math.min(limit,maximum)),next=offset+items.length;
    return {total:rows.length,items,...(next<rows.length?{next}:{})};
  }
  if(show==="diagnosis"||show==="loads"||show==="condition"||show==="options"||show==="panel"){
    const t=s.trace;
    if(!t)fail("Select a trace target first.");
    const meta={...tag,target:t.target,pairs:t.pairs};
    if(show==="diagnosis")return {...meta,focus:t.focus,work:t.cost,
      conditions:t.conditions.map(r=>[r.id,r.ambiguous]),
      ...page(t.readings.map(r=>[r.path,r.ambiguous,r.worst,r.cost]),6)};
    if(show==="panel"){
      const p=t.panel;
      if(!p)fail("Ask for a panel in the trace request.");
      if(p.status==="optimal"){
        const {selected,evidence,candidates,circuit,...rest}=p;
        void circuit;
        if(candidates.length!==p.channels)fail("Incomplete list of measurements.");
        return {...meta,...rest,comparisons:evidence.length,...page(selected,5)};
      }
      if(p.status==="overlap"){
        const {common,circuit,...rest}=p;
        void circuit;
        return {...meta,...rest,...page(common,6)};
      }
      return {...meta,...p};
    }
    if(show==="loads"){
      const r=t.installed[v.slot!];
      if(!r)fail("Choose a listed installation.");
      return {...meta,path:r.path,definition:r.definition,...page(r.loads)};
    }
    if(show==="condition"){
      const c=t.conditions[v.slot!];
      if(!c)fail("Choose a condition from the diagnosis.");
      const {states,...rest}=c;
      return {...meta,...rest,...page(states)};
    }
    const signal=t.readings[v.slot!];
    if(!signal)fail("Choose a reading from the diagnosis.");
    const {options,...rest}=signal;
    return {...meta,...rest,...page(options,4)};
  }
  if(show==="drivers"){
    if(!s.coupling)fail("Add shared conditions to inspect their effect.");
    const {peak,matched,comparisons,census}=s.coupling;
    return {...tag,peak,matched,comparisons,...page(census.map(t=>[t.path,t.before,t.removed,t.here,t.active,t.slices]),5)};
  }
  if(show==="groups")return {...tag,...page(s.groups.map(b=>[b.path,b.id,b.model,b.children,b.selected,b.eligible,b.fit.count,
    b.held.count,b.unknown.count,b.exclusive]),5)};
  if(show==="signals")return {...tag,...page(s.signals.map(t=>[t.path,t.unit,t.nominal,t.error]))};
  if(show==="pools")return {...tag,...page(s.pools.map(t=>[t.id,t.unit,t.limit,t.proposed,t.peak,t.excess,t.only]))};
  if(show==="totals")return {...tag,...page(s.buckets.map(t=>[t.values,t.count,t.fits,t.first]),6)};
  if(show==="frontier"){
    if(!f)fail("Choose a budget to inspect improvements.");
    return {...tag,enumerated:f.enumerated,...page(f.frontier.map(t=>[t.cost,t.limits,t.fit]),6)};
  }
  const w=await witness(a,s,v.id!);
  return {...tag,id:w.id,flag:w.flag,...(w.conditions?{conditions:w.conditions.map(v=>[v.id,v.state])}:{}),issue:w.issue,checks:w.checks,flags:w.flags,
    pools:w.pools.map(p=>[p.id,p.peak,p.margin]),...page(w.installed.map(t=>[t.path,t.load,t.rank,t.misses]))};
}

export async function save(a:Assembly,raw:unknown){
  const v=parse(z.strictObject({request,expected:hash,checked:checkedId}),raw);
  const s=await study(a,v.request);
  if(v.expected!==s.expected)fail("Recheck the capacity study before saving.");
  const book=repriced(a,s);
  if(await releaseId(book)!==v.checked)fail("The proposed pool limits changed.");
  return book;
}
