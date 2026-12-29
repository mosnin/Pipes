import {z} from "zod";
import {canonicalJson} from "@/domain/runs/version";
import {address,fail} from "../format";
import {layerDiagram} from "../exchange";
import {releaseId} from "../release";
import {profile,indexLevels,resolveLevels,maximum,minimum,type Index,type View} from "./choose";
import type {Assembly,Wire} from "../assemble";

const format="fabric1.levels.v1";
export const fileLimit=6*1024*1024;
export function points(index:Index,view:View){
  return view.layer.marks.map((mark,id)=>{
    const {path,name,kind}=mark;
    const p=index.positions.get(path);
    const part=p===undefined?null:index.tree[p];
    return {id,path,name,kind,...(part?{definition:part.scope.definition.id,variables:part.variables,
      checks:part.deepChecks,inside:view.hidden.get(path)??0}:{})};
  });
}

export function links(view:View){
  const ids=new Map(view.layer.marks.map((m,i)=>[m.path,i]));
  return view.layer.traces.map(({from,to,wires},id)=>{
    const kinds=[...new Set(wires.map(w=>w.kind))];
    return {id,from:ids.get(from)!,to:ids.get(to)!,count:wires.length,kinds,
      delayed:wires.filter(w=>w.delay).length,shared:wires.filter(w=>w.shared).length};
  });
}

function summary(index:Index,view:View){
  const {s}=index;
  return {path:s.path,priority:view.request.priority,budget:view.request.budget,
    minimum:Math.max(1,view.minimumCost),direct:minimum(s),maximum:maximum(s),...view.totals};
}

export async function exportLevels(index:Index,view:View){
  const source=await releaseId(index.a.book);
  const packet={format,source,request:view.request,summary:summary(index,view),points:points(index,view),
    links:links(view),external_action_authorized:false};
  if(new TextEncoder().encode(JSON.stringify(packet)).length>fileLimit)
    fail("Enter a smaller scope to export this map.");
  return packet;
}

export async function restoreLevels(index:Index,raw:string){
  if(new TextEncoder().encode(raw).length>fileLimit)fail("Use a map file up to 6 MiB.");
  const data=JSON.parse(raw);
  if(data?.format!==format||data?.summary?.path!==index.s.path)fail("Load the same system boundary as the exported map.");
  if(data?.source!==await releaseId(index.a.book))fail("Load the original system revision first.");
  const result=resolveLevels(index,data.request);
  const rebuilt=await exportLevels(index,result);
  if(canonicalJson(data)!==canonicalJson(rebuilt))fail("The exported points, settings or connections do not match.");
  return result;
}

const query=z.strictObject({
  section:z.enum(["summary","branches","points","links","connections","mermaid","profile"]).default("summary"),
  settings:z.record(z.string(),z.unknown()).default({}),
  expected:z.string().regex(/^fs_[a-f0-9]{64}$/).optional(),
  point:address.optional(),bundle:z.number().int().min(0).max(4799).optional()
});

function wire(w:Wire){
  return {id:w.id,from:w.source,to:w.target,kind:w.kind,sign:w.polarity,delay:w.delay,shared:w.shared||undefined,
    local:w.local,initial:w.initial||undefined};
}
export async function inspectLevels(a:Assembly,path:string,input:unknown,offset=0,limit=12){
  const parsed=query.safeParse(input);
  if(!parsed.success)fail("Use a map section and compatible settings.");
  const {section,settings,expected,point,bundle}=parsed.data;
  const scope=a.scopes.get(path)??fail("Choose an existing map boundary.");
  const source=await releaseId(a.book);
  if(expected&&expected!==source)fail("The system changed. Repeat the levels summary.");
  const index=indexLevels(a,scope);
  const result=resolveLevels(index,settings);
  if(point!==undefined&&section!=="links")fail("Filter links by a visible point.");
  if(bundle!==undefined&&section!=="connections")fail("Choose connections to read a bundle.");
  const take=<T>(rows:T[])=>({source,total:rows.length,items:rows.slice(offset,offset+limit),
    next:offset+limit<rows.length?offset+limit:undefined});
  if(section==="summary")return {source,...summary(index,result),external_action_authorized:false};
  if(section==="branches"){
    const {opened,request}=result;
    const pins=new Set(request.pin),fold=new Set(request.fold),marks=new Set(result.layer.marks.map(m=>m.path));
    return take(index.tree.slice(1).map(({scope:s,depth,cost,variables,checks,links:local})=>({
      path:s.path,depth,definition:s.definition.id,variables,cost,checks,links:local,
      status:opened.has(s.path)?"open":marks.has(s.path)?"folded":"inside",
      ...(pins.has(s.path)?{pin:true}:{}),...(fold.has(s.path)?{fold:true}:{})
    })));
  }
  if(section==="points")return take(points(index,result));
  if(section==="links"){
    const rows=links(result);
    if(!point)return take(rows);
    const i=result.layer.marks.findIndex(m=>m.path===point);
    if(i<0)fail("Select a visible point, or pin its parent and recheck the map.");
    return take(rows.filter(t=>t.from===i||t.to===i));
  }
  if(section==="connections"){
    const row=bundle===undefined?undefined:result.layer.traces[bundle];
    if(!row)fail("Choose a visible bundle by its zero-based ID.");
    return {from:row.from,to:row.to,...take(row.wires.map(wire))};
  }
  if(section==="profile")return {source,...profile(index,result,offset,limit)};
  const diagram=layerDiagram(a,result.layer);
  if(new TextEncoder().encode(diagram).length>32000)fail("Reduce the map or page the points and links.");
  return {source,diagram};
}
