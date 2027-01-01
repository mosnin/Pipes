import {z} from "zod";
import {RunError} from "@/domain/runs/engine";
import type {Overview} from "../overview";
import {parse} from "../plan";
import type {WorkGraph} from "../topology";
import {dependencies,pathAt,scope,trace,type Result,type Trace} from "./trace";
import {reference} from "./reference";

const target=z.union([z.string().min(1).max(160),z.number().int().min(1).max(2000)]);
const request=z.strictObject({
  direction:z.enum(["origins","impact"]).default("impact"),
  show:z.enum(["summary","list","path","losses"]).default("summary"),
  expected:z.string().regex(/^fwt_[a-f0-9]{64}$/).optional(),
  omit:z.array(target).max(16).default([]),
  target:target.optional(),
  rank:z.string().regex(/^[1-9][0-9]{0,609}$/).optional(),
  original:z.boolean().optional(),
  filter:z.enum(["all","changed","via","lost","longer","fewer","hidden"]).optional(),
  offset:z.number().int().min(0).max(2000).default(0)
});
const fail=(message:string):never=>{throw new RunError("bad_request",message);};
const failPage=()=>fail("Choose a page inside the selected list.");

export async function inspectLineage(data:Overview, graph:WorkGraph, focus:string, args:unknown, limit=6){
  const q=parse(request,args);
  if(!q.expected&&(q.show!=="summary"||q.omit.length))fail("Send expected from the trace summary.");
  if((q.show==="path"||q.show==="losses")!==(q.target!==undefined))
    fail("Supply a target only with path or losses.");
  if(q.filter!==undefined&&q.show!=="list")fail("Use a filter only with list.");
  if(q.rank!==undefined&&q.show!=="path")fail("Use a rank only with path.");
  if(q.original!==undefined&&q.show!=="path"&&q.show!=="losses")fail("Use original with path or losses.");
  if(q.offset&&q.show==="summary")failPage();
  const window=scope(data);
  const resolve=(t:Trace,v:string|number)=>{
    const at=typeof v==="number"?v-1:t.frame.index.get(v);
    return at!==undefined&&t.before.distance[at]>0?at:fail("Choose a linked record in this trace.");
  };
  const run=(omit:string[])=>{
    try{return trace(graph,focus,q.direction,omit);}
    catch(e){return fail(e instanceof Error?e.message:"Cannot trace this graph.");}
  };
  const start=run([]);
  const expected=await reference(start,data.workspace.id,window);
  if(q.expected&&q.expected!==expected)fail("Workspace graph or direction changed. Repeat the trace summary.");
  const t=q.omit.length?run(q.omit.map(k=>start.frame.nodes[resolve(start,k)].key)):start;
  const {nodes,root}=t.frame;
  const header={expected,omit:t.exclude.map(k=>k+1),external_action_authorized:false as const};
  const page=<T,U>(items:T[],project:(value:T)=>U)=>{
    if(q.offset&&q.offset>=items.length)failPage();
    const end=q.offset+Math.min(limit,12);
    return {...header,total:items.length,items:items.slice(q.offset,end).map(project),next:end<items.length?end:null};
  };
  const item=(id:number)=>({n:id+1,key:nodes[id].key,state:nodes[id].state});
  const row=(r:Result)=>({
    ...item(r.id),hops:r.now<0?null:r.now,paths:r.shortest,loss:r.loss,
    via:r.prior<0||r.prior===root?null:r.prior+1,
    ...(t.exclude.length?{status:r.status,was:r.was,previous:r.previous}:{})
  });
  if(q.show==="summary")return {...header,direction:q.direction,start:root+1,window,...t.summary};
  if(q.show==="list"){
    const rows=t.rows.filter(r=>!q.filter||q.filter==="all"||
      (q.filter==="changed"?r.status!=="same":q.filter==="via"?r.loss>0:r.status===q.filter));
    return page(rows,row);
  }
  const id=resolve(t,q.target!);
  if(!q.original&&t.after.distance[id]<0)fail("No current route. Use original for the prior route.");
  if(q.show==="losses")return page(dependencies(t,id,q.original),item);
  const rank=BigInt(q.rank??"1");
  const paths=(q.original?t.before:t.after).count[id];
  if(rank>paths)fail("Choose an available route number.");
  const response=page(pathAt(t,id,rank,q.original),r=>({
    ...item(r.id),required:r.required,links:r.links.map(m=>(m.reversed?"<":">")+m.relation)
  }));
  return {...response,rank:String(rank),paths:String(paths)};
}
