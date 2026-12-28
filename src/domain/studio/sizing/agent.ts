import {z} from "zod";
import type {AppContext} from "@/lib/repositories/contracts";
import {invalid,parse} from "@/domain/cloud/plan";
import {assemble} from "../assemble";
import {page} from "../agent";
import type {studioService} from "../service";
import {example} from "../examples";
import {regionsCases,regionsSizing} from "../examples/regions-sizing";
import {releaseId} from "../release";
import {address,identifier} from "../format";
import {sizeSystem,witness} from "./inspect";
import {policySchema,rankSchema} from "./policy";
import {sizingStudy} from "./study";

const preset=z.strictObject({preset:z.literal("regions"),rank:rankSchema});
async function original(id:string){
  if(id!==await releaseId(assemble(example("regions")).book))
    invalid("Use the sizing preset with the original regional inference service.");
}
export async function regionRequest(id:string,input:unknown){
  const {rank}=parse(preset,input);
  await original(id);
  return sizingStudy(regionsSizing,rank,regionsCases);
}

const query=z.strictObject({
  preset:z.literal("regions").optional(),policy:policySchema.optional(),
  show:z.enum(["summary","frontier","boundaries","limits","assignment"]).default("summary"),
  field:identifier.optional(),path:z.union([address,z.literal("")]).optional(),rank:rankSchema.optional()
});
type Lookup={study?:string;release?:string;input?:unknown;offset?:number;limit?:number};
export async function inspectSizing(api:ReturnType<typeof studioService>,ctx:AppContext,
  {study,release,input,offset,limit}:Lookup) {
  const q=parse(query,input??{});
  if(+!!study + +!!release!==1)invalid("Choose one study or a saved system version.");
  const record=study?await api.result(ctx,study):undefined;
  const saved=record?.study.spec.sizing;
  const doc=await api.version(ctx,release??record!.release);
  if(record){
    if(!saved||q.policy||q.preset)invalid("Use the stored policy on a sizing study.");
  }else if(!!q.preset===!!q.policy)invalid("Set one sizing policy or the regions preset.");
  if(q.preset)await original(doc.id);
  if((q.show!=="assignment"&&q.rank!==undefined)||(q.show!=="limits"&&q.field!==undefined)||
    (q.show!=="limits"&&q.show!=="assignment"&&q.path!==undefined))
    invalid("Use rank with assignment, field with limits and path with either.");
  const {tree,summary:s}=sizeSystem(assemble(doc.book),saved?.policy??q.policy??regionsSizing);
  const common={release:doc.id,engine:s.engine,...(record?{study:record.id,requested:saved!.rank,
    selected:record.study.candidates[record.selected].architecture?.rank,confirmed:record.confirmed}:{})};
  if(q.show==="summary"){
    const {domain,feasible,optimal,best,positions,work}=s;
    return {...common,domain,feasible,optimal,best,positions,work,frontier:s.frontier.length,
      blocking:s.blocking.slice(0,6),axis:tree.policy.axis};
  }
  const slice=<T>(items:T[])=>page(items,offset,Math.min(16,limit??5));
  if(q.show==="frontier")return {...common,...slice(s.frontier)};
  const ids=tree.policy.fields.map(f=>f.id);
  if(q.show==="boundaries"){
    return {...common,...slice(s.boundaries.map(b=>({
      path:b.path,domain:b.domain,present:b.present,feasible:b.feasible,states:b.states,
      minimum:b.best?.cost,limits:b.limits.map(l=>ids[l.index])
    })))};
  }
  if(q.show==="limits"){
    const b=s.boundaries.find(b=>b.path===(q.path??""))??invalid("Choose an existing boundary.");
    const line=b.limits.find(m=>ids[m.index]===q.field)??invalid("Choose one bounded field at this path.");
    const {thresholds,index,...rest}=line;
    return {...common,path:b.path,field:q.field,unit:tree.policy.fields[index].unit,...rest,...slice(thresholds)};
  }
  const rank=q.rank??saved?.rank??s.best?.rank??"0";
  const result=witness(tree,rank);
  if(q.path!==undefined&&!result.rows.some(r=>r.path===q.path))invalid("Unknown sizing path.");
  const rows=result.rows.filter(r=>q.path===undefined||r.path===q.path||
    r.path.split(".").slice(0,-1).join(".")===q.path);
  return {...common,rank,feasible:result.feasible,cost:result.cost,fields:ids,
    ...slice(rows.map(({path,accepted,local,option,values,output,cost})=>({path,accepted,local,option,values,output,cost})))};
}
