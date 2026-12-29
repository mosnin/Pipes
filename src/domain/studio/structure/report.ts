import {z} from "zod";
import {canonicalJson} from "@/domain/runs/version";
import type {Assembly} from "../assemble";
import {address,fail,parentOf} from "../format";
import {releaseId} from "../release";
import {ancestry,crossings,indexStructure,layoutSettings,partition,tipCount,type Edge,type Item,type Partition} from "./tree";

const settings=layoutSettings.extend({direction:z.enum(["wiring","influence"]).default("wiring")});
const format="fabric1.structure.v1";
const rootPath=z.union([address,z.literal("")]);
export const fileLimit=3*1024*1024;

function stats(n:Item){
  return {systems:n.systems,quantities:n.variables,aliases:n.aliases,checks:n.checks,
    leaves:tipCount(n),inside:n.inside,incoming:n.incoming,outgoing:n.outgoing};
}
function brief(view:Partition){
  const {root,focus,level,levels,shown,ends,drawn,folded,groups,index}=view;
  return {scope:root.path,depth:level,displayedDepth:levels,fullDepth:root.height,
    direction:index.direction,shown:shown.length,ends:ends.length,links:groups.length,drawn,folded,
    boundary:stats(root),focus:focus.path,selected:stats(focus),definition:focus.definition,
    occurrences:index.families.get(focus.key)!.length};
}
function entry(n:Item,root:Item){
  return {id:n.id,path:n.path,name:n.name,kind:n.kind,parent:n===root?undefined:parentOf(n.path),
    definition:n.definition,level:n.depth-root.depth,start:n.lo-root.lo,stop:n.hi-root.lo,
    children:n.children.length,...stats(n)};
}
function wire({wire:w,rank}:Edge){
  return {rank,id:w.id,from:w.source,to:w.target,kind:w.kind,sign:w.polarity,delay:w.delay,
    initial:w.initial||undefined,shared:w.shared||undefined,implicit:w.implicit||undefined,local:w.local};
}

// Use revision-local integers for items and wires in the view file. No repeated
// absolute paths, equations, model settings or time-series samples.
export async function exportStructure(view:Partition){
  const {index,root,focus,level,shown,groups}=view;
  return {format,source:await releaseId(index.a.book),scope:root.path,
    settings:{depth:level,focus:focus.path,direction:index.direction},summary:brief(view),
    items:shown.map(n=>({id:n.id,parent:n===root?null:n.parent,kind:n.kind,
      start:n.lo-root.lo,stop:n.hi-root.lo,...stats(n)})),
    links:groups.map(g=>({from:g.from,to:g.to,wires:g.edges.map(e=>e.rank)})),
    external_action_authorized:false};
}
export async function restoreStructure(a:Assembly,text:string){
  if(new TextEncoder().encode(text).length>fileLimit)fail("Choose a structure file up to 3 MiB.");
  const file=JSON.parse(text);
  if(file?.format!==format||!rootPath.safeParse(file.scope).success)fail("Choose a Fabric1 structure file.");
  if(file.source!==await releaseId(a.book))fail("Load the original system revision first.");
  const parsed=settings.safeParse(file.settings);
  if(!parsed.success)fail("Check the view settings.");
  const {direction,...request}=parsed.data;
  const view=partition(indexStructure(a,direction),file.scope,request);
  if(canonicalJson(file)!==canonicalJson(await exportStructure(view)))
    fail("The hierarchy or its links do not match this system.");
  return view;
}

const query=settings.extend({
  expected:z.string().regex(/^fs_[a-f0-9]{64}$/).optional(),
  section:z.enum(["summary","children","ancestors","occurrences","display","links","inside","incoming","outgoing","wires"]).default("summary"),
  link:z.number().int().min(0).max(4799).optional()
});
export async function inspectStructure(a:Assembly,path:string,input:unknown,offset=0,limit=12){
  if(input&&typeof input==="object"&&Object.hasOwn(input,"ports")){
    const {inspectPorts}=await import("../ports/report");
    return inspectPorts(a,path,input,offset,limit);
  }
  if(input&&typeof input==="object"&&Object.hasOwn(input,"to")){
    const {inspectRoutes}=await import("../separation/report");
    return inspectRoutes(a,path,input,offset,limit);
  }
  const parsed=query.safeParse(input);
  if(!parsed.success)fail("Choose a structure section, direction and depth.");
  const {section,expected,direction,link,...request}=parsed.data;
  if((link!==undefined)!==(section==="wires"))fail("Choose one link for the wires section only.");
  const source=await releaseId(a.book);
  if(expected&&expected!==source)fail("The system changed. Repeat the structure summary.");
  const index=indexStructure(a,direction);
  const view=partition(index,path,request);
  const {items}=index,{focus,root}=view;
  const context={source,scope:path,direction,depth:view.level,focus:focus.path};
  if(section==="summary")return {source,...brief(view),external_action_authorized:false};
  function take<T>(rows:readonly T[],fn:(row:T,id:number)=>unknown){
    const items:unknown[]=[];
    let bytes=0;
    for(let i=offset;i<Math.min(offset+limit,rows.length);i++){
      const next=fn(rows[i],i);
      bytes+=new TextEncoder().encode(JSON.stringify(next)).length;
      if(items.length&&bytes>12000)break;
      items.push(next);
    }
    const end=offset+items.length;
    return {...context,section,total:rows.length,items,next:end<rows.length?end:undefined};
  }
  if(section==="children")return take(focus.children,id=>entry(items[id],root));
  if(section==="ancestors")return take(ancestry(index,root,focus),n=>entry(n,root));
  // Other occurrences of the same definition can be outside this scope.
  if(section==="occurrences")return take(index.families.get(focus.key)!,n=>entry(n,index.items[0]));
  if(section==="display")return take(view.shown,n=>({...entry(n,root),end:view.owner[n.id]===n.id}));
  if(section==="links")return take(view.groups,(g,id)=>({
    id,from:items[g.from].path,to:items[g.to].path,count:g.edges.length
  }));
  if(section==="wires"){
    const row=view.groups[link!];
    if(!row)fail("Choose a visible link from the same diagram.");
    return {...take(row.edges,wire),link};
  }
  return take(crossings(index,focus)[section],wire);
}
