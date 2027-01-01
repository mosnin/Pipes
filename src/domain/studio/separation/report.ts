import {z} from "zod";
import {canonicalJson} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {address,BOUNDS,fail} from "../format";
import {releaseId} from "../release";
import {indexStructure} from "../structure/tree";
import {analyzeRoutes,settings,type Study} from "./study";

const mode=z.enum(["influence","wiring"]).default("influence");
const request=settings.extend({direction:mode});
const query=request.extend({
  section:z.enum(["summary","routes","steps","always","sometimes","never","near","far","omitted",
    "hops","bundle","entries","reachable","needed","including","omitting","inventory","pairs","partners"]).default("summary"),
  route:z.number().int().min(0).max(BOUNDS.links-1).optional(),
  rank:z.number().int().min(0).max(BOUNDS.links-1).optional(),
  link:z.number().int().min(0).max(BOUNDS.links-1).optional(),
  expected:z.string().regex(/^fs_[a-f0-9]{64}$/).optional()
});
const format="fabric1.separation.v1";
export const maxFile=2*1024*1024;

function summary(r:Study){
  const {analysis:a,gap}=r;
  return {verdict:r.verdict,baseline:r.baseline,disjoint:r.count,minimum:a.near.crossing.length,
    always:a.always.length,sometimes:a.sometimes.length,never:a.never.length,omitted:r.omit.size,
    pairChecks:a.pairs.pivots.length,hops:r.hops.length,break:gap?{at:r.index.items[gap.cell].path,hop:gap.hop,
      entries:gap.entries.length,reachable:gap.reachable.length,needed:gap.needed.length}:null};
}
export function serialize(r:Study,source:string){
  return {format,source,scope:r.view.root.path,
    settings:{focus:r.from.path,to:r.to.path,depth:r.view.level,direction:r.index.direction,omit:[...r.omit].sort((a,b)=>a-b)},
    summary:summary(r),routes:r.analysis.routes,near:r.analysis.near,far:r.analysis.far,
    always:r.analysis.always,sometimes:r.analysis.sometimes,never:r.analysis.never,
    apparent:r.hops,gap:r.gap??null,external_action_authorized:false};
}
export async function exportRoutes(r:Study){
  return serialize(r,await releaseId(r.index.a.book));
}
export async function restoreRoutes(a:Assembly,text:string){
  if(new TextEncoder().encode(text).length>maxFile)fail("Choose a route study up to 2 MiB.");
  const data=JSON.parse(text);
  if(data?.format!==format||!z.union([address,z.literal("")]).safeParse(data.scope).success)fail("Choose a Fabric1 route study.");
  const source=await releaseId(a.book);
  if(data.source!==source)fail("Load the original system revision first.");
  const parsed=request.safeParse(data.settings);
  if(!parsed.success)fail("Check the route settings.");
  const {direction,...q}=parsed.data;
  const study=analyzeRoutes(indexStructure(a,direction),data.scope,q);
  if(canonicalJson(data)!==canonicalJson(serialize(study,source)))fail("The routes or cuts do not match this system.");
  return study;
}

export async function inspectRoutes(a:Assembly,path:string,input:unknown,offset=0,limit=12){
  if(input&&typeof input==="object"&&Object.hasOwn(input,"protection")){
    const {inspectProtection}=await import("./protection-report");
    return inspectProtection(a,path,input,offset,limit);
  }
  if(input&&typeof input==="object"&&Object.hasOwn(input,"causes")){
    const {inspectCauses}=await import("./cause-report");
    return inspectCauses(a,path,input,offset,limit);
  }
  const parsed=query.safeParse(input);
  if(!parsed.success)fail("Check the route endpoints, direction, section and omitted wires.");
  const {direction,section,expected,route,rank,link,...q}=parsed.data;
  if((section==="steps")!==(route!==undefined))fail("Supply one route ID only for steps.");
  if((section==="bundle")!==(link!==undefined))fail("Supply one folded hop ID only for bundle.");
  if((section==="including"||section==="omitting"||section==="partners")!==(rank!==undefined))fail("Supply one wire rank for including, omitting or partners.");
  if((offset||q.omit.length||rank!==undefined||link!==undefined||route!==undefined)&&!expected)
    fail("Pin the summary revision in expected before using wire, route, hop or page IDs.");
  const source=await releaseId(a.book);
  if(expected&&source!==expected)fail("The system changed. Request a new route summary.");
  const r=analyzeRoutes(indexStructure(a,direction),path,q);
  const {analysis:result,byRank,index,gap}=r;
  const context={source,scope:path,direction,focus:q.focus,to:q.to,depth:q.depth};
  if(section==="summary")return {...context,...summary(r),external_action_authorized:false};
  function read<T>(rows:T[],project:(key:T,id:number)=>unknown){
    const items:unknown[]=[],encoder=new TextEncoder();
    let size=0;
    for(let i=offset;i<Math.min(rows.length,offset+limit);i++){
      const item=project(rows[i],i);
      size+=encoder.encode(JSON.stringify(item)).length;
      if(items.length&&size>12000)break;
      items.push(item);
    }
    const end=offset+items.length;
    return {...context,section,route,rank,link,total:rows.length,items,next:end<rows.length?end:undefined};
  }
  const status=new Map<number,string>();
  for(const key of ["always","sometimes","never"] as const)for(const n of result[key])status.set(n,key);
  function wire(id:number){
    const {wire:w}=byRank.get(id)!;
    return {rank:id,id:w.id,from:w.source,to:w.target,kind:w.kind,inMinimum:status.get(id)??"omitted",
      shared:w.shared||undefined,inferred:w.implicit||undefined,initial:w.initial||undefined};
  }
  if(section==="pairs")return read(result.pairs.pivots,result.pairs.row);
  if(section==="partners")return read(result.pairs.partners(rank!),wire);
  if(section==="inventory")return read(r.lines,e=>wire(e.rank));
  if(section==="omitted")return read([...r.omit].sort((a,b)=>a-b),wire);
  if(section==="always"||section==="sometimes"||section==="never")return read(result[section],wire);
  if(section==="near"||section==="far")return read(result[section].crossing,wire);
  if(section==="including"||section==="omitting"){
    const choice=result.choose(rank!)[section];
    if(!choice)fail("No minimum cut with that constraint exists.");
    return read(choice.crossing,wire);
  }
  if(section==="routes")return read(result.routes,(steps,id)=>({id,length:steps.length,
    from:byRank.get(steps[0])!.wire.source,to:byRank.get(steps.at(-1)!)!.wire.target}));
  if(section==="steps"){
    const steps=result.routes[route!]??fail("Choose a route from this study.");
    return read(steps,wire);
  }
  if(section==="hops")return read(r.hops,(hop,id)=>({id,from:index.items[hop.from].path,to:index.items[hop.to].path,
    choices:hop.ranks.length,blocked:gap?.hop===id}));
  if(section==="bundle"){
    const hop=r.hops[link!]??fail("Choose a hop in the displayed route.");
    return read(hop.ranks,wire);
  }
  return read(gap?.[section]??[],id=>({id,path:index.items[id].path}));
}
