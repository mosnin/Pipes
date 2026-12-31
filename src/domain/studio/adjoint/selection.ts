import {z} from "zod";
import type {Assembly,Goal} from "../assemble";
import {measure,unitOf,type Result} from "../evaluate";
import {address,BOUNDS,fail,join,READINGS} from "../format";
import type {Derivative,Gradient} from "./reverse";
import {limits} from "./tape";

const output=z.union([z.number().int().min(0).max(BOUNDS.measures-1),
  z.strictObject({path:address,reading:z.enum(READINGS).default("end"),from:z.number().optional(),until:z.number().optional()})]);
export const schema=z.strictObject({
  target:output.optional(),setting:address.optional(),together:z.boolean().default(false),
  change:z.number().refine(x=>x!==0,"Enter a nonzero change.").optional()
}).refine(s=>s.change===undefined||s.setting!==undefined,"Select a setting before testing a change.");
export type Request=z.input<typeof schema>;
export type Spec=z.output<typeof schema>;

export function defaultTarget(a:Assembly,r:Result):NonNullable<Spec["target"]>{
  const reading=r.readings.findIndex(x=>!x.scope&&x.pass===false);
  const failed=r.readings.findIndex(x=>x.pass===false),root=r.readings.findIndex(x=>!x.scope);
  if(reading>=0)return reading;
  if(failed>=0)return failed;
  if(root>=0)return root;
  if(a.goals.length)return 0;
  const entries=Array.from(a.variables.values());
  const v=entries.find(x=>x.part.kind==="stock")??entries.find(x=>x.part.kind!=="cloud");
  if(!v)fail("Add a measurable quantity first.");
  return {path:v.path,reading:"end" as const};
}

export function goalFor(a:Assembly,r:Result,s:Spec):Goal{
  const target=s.target??defaultTarget(a,r);
  if(typeof target==="number")return a.goals[target]??fail("Select an existing measurement.");
  const v=a.variables.get(target.path);
  if(!v||v.part.kind==="cloud")fail("Choose a resolved numerical quantity.");
  const {start,stop,dt}=a.book.time;
  const {from=start,until=stop}=target;
  if(from<start||until>stop||from>until||Math.ceil((from-start)/dt-1e-8)>Math.floor((until-start)/dt+1e-8))
    fail("Choose a window containing at least one sample.");
  const m={...target,name:v.part.name,scope:v.owner,variable:target.path};
  measure(a,r.run,m);
  return m;
}

export function finite(x:number){
  if(!Number.isFinite(x))fail("The reported slope or change is too large. Check the units and operating point.");
  return x;
}

export function rank(a:Assembly,g:Gradient,together:boolean){
  const buckets=new Map<string,Derivative[]>();
  const integer=new Set<string>();
  for(const s of a.scopes.values())for(const r of s.definition.reservations??[])
    if(typeof r.own==="string")integer.add(join(s.path,r.own));
  for(const d of g.derivatives){
    const v=a.variables.get(d.path)!;
    const key=together?a.scopes.get(v.owner)!.definition.id+"."+v.part.id:d.path;
    const items=buckets.get(key)??[];
    items.push(d);
    buckets.set(key,items);
  }
  return Array.from(buckets,([key,items])=>{
    const d=items[0],part=a.variables.get(d.path)!.part;
    const values=items.map(x=>x.value);
    const scale=Math.max(...values.map(Math.abs));
    const slope=finite(items.reduce((n,x)=>n+x.slope,0));
    const reference=scale?finite(slope*scale*.01):null;
    return {items,summary:{key,path:d.path,name:part.name,unit:unitOf(a,d.path),copies:items.length,
      low:Math.min(...values),high:Math.max(...values),integer:items.some(x=>integer.has(x.path)),
      slope,scale,reference}};
  }).sort((a,b)=>Math.abs(b.summary.reference??0)-Math.abs(a.summary.reference??0)||
    (a.summary.path<b.summary.path?-1:a.summary.path>b.summary.path?1:0));
}
export type Choice=ReturnType<typeof rank>[number];

export function choose(a:Assembly,g:Gradient,s:Spec){
  const rows=rank(a,g,s.together);
  if(!rows.length)fail("No independently adjustable constants were found in this system.");
  const at=s.setting===undefined?0:rows.findIndex(r=>r.items.some(x=>x.path===s.setting));
  if(at<0)fail("Choose an adjustable constant at an installed address. A driven input is set by its source.");
  const selected=rows[at];
  return {rows:rows.map(x=>x.summary),at,selected};
}

export function timeline(sel:Choice,times:number[]){
  // Separate signs before adding across copies. Two equally sensitive
  // installations can completely cancel at the very same instant.
  const up=new Float64Array(times.length),down=new Float64Array(times.length);
  let initial=0,initialPositive=0,initialNegative=0,first=-1,last=-1;
  for(const d of sel.items){
    initial+=d.initial;
    if(d.initial>0)initialPositive+=d.initial;else initialNegative+=d.initial;
    for(let k=0;k<times.length;k++){
      const x=d.signal[k];
      if(!x)continue;
      if(first<0||k<first)first=k;
      if(k>last)last=k;
      if(x>0)up[k]+=x;else down[k]+=x;
    }
  }
  const size=last-first+1;
  const count=first<0?0:Math.min(size,limits.bins);
  const windows=Array.from({length:count},(_,i)=>{
    const lo=first+Math.floor(i*size/count),hi=first+Math.floor((i+1)*size/count)-1;
    let positive=0,negative=0;
    for(let k=lo;k<=hi;k++){positive+=up[k];negative+=down[k];}
    return {lo,hi,from:times[lo],to:times[hi],positive:finite(positive),negative:finite(negative),net:finite(positive+negative)};
  });
  const summed=windows.reduce((sum,v)=>sum+v.net,initial);
  const mass=windows.reduce((sum,v)=>sum+v.positive-v.negative,initialPositive-initialNegative);
  const gap=Math.abs(finite(summed)-sel.summary.slope);
  if(gap>1e-9*Math.max(1,mass))fail("The time contributions did not reproduce the setting slope.");
  return {initial:finite(initial),initialPositive:finite(initialPositive),initialNegative:finite(initialNegative),windows,gap:finite(gap),mass:finite(mass)};
}
