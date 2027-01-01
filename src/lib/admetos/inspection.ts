import {z} from "zod";
import {authorize} from "@/domain/cloud/catalog";
import {RunError} from "@/domain/runs/engine";
import {invalid,parse} from "@/domain/cloud/plan";
import {impactOf,requiredTools,snapshot,type Source} from "@/domain/cloud/providers/impact";
import {connectionCase} from "@/domain/cloud/providers/fixture";
import {toolkit,unchecked,type ReadProviders} from "@/domain/cloud/providers/check";
import type {AppContext,RepositorySet} from "@/lib/repositories/contracts";
import {accessReport} from "@/domain/cloud/providers/access";
import {readProviders} from "./providers";

const schema=z.strictObject({
  show:z.enum(["summary","access","tools","routes","steps","pro","repairs","losses","counts"]).default("summary"),
  path:z.number().int().min(1).max(32).optional(),lost:z.number().int().min(0).max(128).optional(),
  lose:z.array(toolkit).max(128).optional(),restore:z.array(toolkit).max(128).optional()
});

/** Only pass a version or project read through the caller's authorized service. */
export async function inspectionSnapshot(ctx:AppContext,repos:RepositorySet,source:Source,read:ReadProviders=readProviders){
  authorize(ctx,"connections.manage");
  if(source.project)authorize(ctx,"workflows.view","runs:read");
  const tools=requiredTools(source);
  if(!tools.length)return snapshot(source,undefined,Date.now());
  const workspace=ctx.workspaceId;
  for(const [bucket,limit] of [["user:"+workspace+":"+ctx.actorId,30],["workspace:"+workspace,180]] as const){
    const result=await repos.rateLimits.consume({bucket:"providers:"+bucket,limit,windowSeconds:60,now:new Date().toISOString()});
    if(!result.allowed)throw new RunError("quota_exceeded","Wait before rechecking workspace connections.");
  }
  const req={tools,version:source.version};
  let sample;
  try{sample=await read(workspace,req);}catch{/* fail closed without echoing service errors */}
  if(sample?.workspace!==workspace)sample=unchecked(req,workspace,Date.now());
  return snapshot(source,sample,Date.now());
}
export async function inspectConnections(ctx:AppContext,repos:RepositorySet,source:Source,options:unknown,offset=0,limit=6,read?:ReadProviders){
  const {show,path,lost,lose,restore}=parse(schema,options);
  if((show==="steps"||show==="pro")!==(path!==undefined))invalid("Use path with steps or pro.");
  if((show==="counts")!==(lost!==undefined))invalid("Use lost only with counts.");
  if(show==="access"&&(lose||restore))invalid("Inspect current access without a simulated change.");
  if((show==="summary"||show==="access")&&offset)invalid("Use offset with a collection.");
  const checked=await inspectionSnapshot(ctx,repos,source,read);
  if(show==="access")return {show,version:checked.version,at:checked.at,
    ...(checked.project?{project:checked.project,rev:checked.rev}:{}),...accessReport(checked)};
  const r=impactOf(source,checked,{lose,restore});
  const {at,version,project,rev,hypothetical,open,total,loss}=r;
  const base={version,...(checked.block?{block:checked.block}:{}),...(project?{project,rev}:{}),at,hypothetical,...(hypothetical?{lose,restore}:{}),open,total};
  const page=<T,>(items:T[])=>{
    const end=offset+limit;
    return {...base,show,...(path?{path}:{}),...(lost!==undefined?{lost}:{}),items:items.slice(offset,end),next:end<items.length?end:null};
  };
  switch(show){
    case "routes":return page(r.routes.map(({steps,tools,...row})=>({...row,tasks:steps.length,required:tools.length})));
    case "tools":return page(r.tools);
    case "pro":return connectionCase(source.plan,r,path!);
    case "steps":{
      const p=r.routes.find(p=>p.id===path);
      if(!p)invalid("Select a reachable path number.");
      return page(p.steps);
    }
    case "repairs":return page(r.repairs);
    case "losses":return {...page(loss.rows.map(({counts:_counts,...row})=>row)),status:loss.status};
    case "counts":{
      const row=loss.rows.find(c=>c.lost===lost);
      if(!row)invalid("Choose a computed outage size.");
      return page(row.counts);
    }
    default:return {...base,tools:r.tools.length,...(checked.block?{unverified:r.restoreAll}:{missing:r.restoreAll,repair:r.repairs[0]}),loss:loss.status,
      ...(loss.status==="exact"?{combinations:loss.domain,cut:loss.cut}:{})};
  }
}
