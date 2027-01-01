import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { releaseId } from "../release";
import { alternatives } from "./catalog";
import { pathTo } from "./compare";
import { reviewCopy } from "./copy";
import { assess, occurrences, settings } from "./model";
import { access, profileId, readHistory, reduce } from "./reduce";
import { pin, reference } from "./record";

const query = z.strictObject({
  show: z.enum(["positions","summary","alternatives","history","trace","pairs","offers","states","vector","diagram","follow","review","file"]).default("summary"),
  plan: settings.optional(),
  expected: reference.optional(),
  state: z.number().int().nonnegative().optional(),
  history: z.array(z.string().min(1).max(2200)).max(512).optional(),
  at: z.number().int().nonnegative().optional(),
  side: z.enum(["before","after"]).optional(),
  other: z.string().min(1).max(128).optional(),
});

type Resolve = (id:string)=>Promise<Assembly>;
export async function inspectInterfaces(a:Assembly, input:unknown, resolve:Resolve, offset=0, limit=6) {
  const {plan,show,expected,at,side,other,history,state}=parse(query,input);
  const take=<T>(values:T[], cap=8)=>{
    const end=offset+Math.min(cap,limit);
    return {items:values.slice(offset,end),total:values.length,next:end<values.length?end:null};
  };
  if((show==="vector")!==(state!==undefined))fail("Use state only to inspect a concrete vector.");
  if((show==="follow")!==(history!==undefined))fail("Use history only with follow.");
  if(show==="positions"){
    if(plan||expected||other||side||at!==undefined) fail("Use positions on a single source with only offset and limit.");
    return {source:await releaseId(a.book),...take(occurrences(a))};
  }
  if(!plan) return fail("Give a plan with reference and candidate paths. Use positions to find them.");
  if(show!=="summary"&&!expected) fail("Supply expected from the comparison summary.");
  if(offset&&["summary","review","file"].includes(show))fail("Use offset on a list.");
  if(side&&!["trace","states","vector","diagram","follow"].includes(show))fail("Choose a side on trace, states, vector, diagram or follow.");
  if(at!==undefined&&!["states","offers","vector","diagram"].includes(show))fail("Use at with states, vector, offers or diagram.");
  if(other&&["alternatives","review"].includes(show))fail("Review or scan installations within one source.");
  const b=other?await resolve(other):a;
  const r=assess(a,plan,b);
  const file=await pin(a,r,b);
  if(expected&&expected!==file?.expected)fail("The compared sources or plan changed. Check a new summary.");
  const c=r.result, x=r.example;
  const details=async()=>{
    if(show==="summary"){
      const failure=c.status==="differs"?c.failure:undefined;
      return {source:file?.source??await releaseId(a.book),candidateSource:other?(file?.candidateSource??await releaseId(b.book)):undefined,
        plan:r.request,result:c.status,reason:c.status==="incomplete"?c.reason:undefined,
        pairs:c.pairs.length,arcs:c.metrics.arcs,before:r.before.graph.nodes.length,after:r.after.graph.nodes.length,
        admitted:failure?x?.events.length:undefined,failure,external_action_authorized:false,
        evidence:file?"checked":c.status==="incomplete"?"incomplete":"too_large",
        meaning:"Finite events only. Use review before any local draft. Timing and physical results need separate checks."};
    }
    if(show==="alternatives"){
      const {rows,total}=alternatives(a,r,offset);
      const items=rows.slice(0,limit);
      return {items,total,next:offset+items.length<total?offset+items.length:null};
    }
    if(show==="file"){
      if(!file||JSON.stringify(file).length>16000)fail("Use pairs or history for a larger result.");
      return {file};
    }
    if(show==="review"){
      const {changed,boundaries,reason}=reviewCopy(a,r);
      return {changed,boundaries,reason,copy:!reason,external_action_authorized:false};
    }
    if(show==="history"||show==="trace"){
      if(!x)return fail("This comparison has no distinguishing history.");
      if(show==="history")return {failure:c.status==="differs"?c.failure:undefined,...take(x.events)};
      const lane=x[side??"after"];
      return {side:side??"after",target:lane.target,enabled:lane.enabled,cycleAt:lane.cycleAt,
        supported:lane.supported,states:lane.total,...take(lane.moves)};
    }
    if(show==="diagram"||show==="follow"){
      const key=side??"after", model=reduce(r[key].machine);
      const profile=await profileId(model.profile);
      const log=history&&readHistory(model.profile,history);
      const current=log?.state??at??0;
      const path=access(model,current);
      const row=log?.ended?[]:model.profile.states[current];
      const roles=new Map(model.profile.ports.map(p=>[p.id,p.role]));
      return {profile,side:key,raw:model.raw,observed:model.observed,states:model.profile.states.length,
        at:current,distance:path.length,via:path.length<=8?path:undefined,
        accepted:log?log.stop?.i??history!.length:undefined,conditionalCount:log?.conditional.length,
        conditional:log?.conditional.slice(0,8),stop:log?.stop,ended:log?.ended,external_action_authorized:false,
        ...take(row.map(e=>({...e,role:roles.get(e.event)??"observation"})))};
    }
    if(show==="pairs"){
      const end=offset+Math.min(limit,10);
      return {items:c.pairs.slice(offset,end).map(({parent,before,after,moves},i)=>({
        pair:offset+i,parent,before:before.states.length,after:after.states.length,edges:moves.size
      })),next:end<c.pairs.length?end:null,total:c.pairs.length};
    }
    const index=at??(c.status==="differs"?c.failure.pair:0);
    const p=c.pairs[index]??fail("Unknown comparison pair.");
    if(show==="vector"){
      const key=side??"after",graph=r[key].graph;
      if(state===undefined||!p[key].states.includes(state))return fail("Choose a state from this pair.");
      return {side:key,pair:index,state,...take(graph.network.regions.map(s=>({
        path:s.path,state:s.states[graph.nodes[state].state[s.index]].id
      })))};
    }
    if(show==="states"){
      const key=side??"after";
      const graph=r[key].graph;
      const page=take(p[key].states,4);
      return {...page,side:key,pair:index,items:page.items.map(id=>({id,values:graph.network.regions.slice(0,8).map((s)=>({
        path:s.path,state:s.states[graph.nodes[id].state[s.index]].id
      })),regions:graph.network.regions.length}))};
    }
    const ids=[...new Set([...p.before.offers.keys(),...p.after.offers.keys()])].sort();
    return {pair:index,depth:pathTo(c,index).events.length,before:p.before.states.length,after:p.after.states.length,
      ...take(ids.map(id=>({event:id,before:p.before.offers.get(id)?.possible??0,after:p.after.offers.get(id)?.possible??0,
        next:p.moves.get(id)})))};
  };
  return {expected:file?.expected,...await details()};
}
