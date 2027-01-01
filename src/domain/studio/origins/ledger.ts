import type { SimulationResult } from "@/domain/dynamics/simulate";
import type { Audit } from "../boundary/audit";
import type { Account } from "../boundary/catalog";
import { fail } from "../format";
import { decompose, amount } from "./exact";
import { type Arc, SOURCE, SINK, zero } from "./flow";

export const traceLimits={nodes:60000,arcs:180000,scans:24_000_000,terms:64};
export type Kind="open"|"close"|"carry"|"add"|"remove"|"direct"|"send"|"receive"|"numeric";
export type Label={path:string;kind:Kind;name:string};
export type Leg=Arc&{tag:Label;step:number};
export type Door=Label&{key:string;total:number;first:number;last:number};
export type Ledger={
  nodes:number;arcs:Leg[];inputs:Door[];outputs:Door[];scale:number;offset:number;end:number;
  stores:string[];residualIn:bigint;residualOut:bigint;total:bigint;
};
export const keyOf=(tag:Label)=>tag.kind+"/"+tag.path;

function doors(arcs:Leg[],scale:number,entry:boolean){
  const all=new Map<string,{tag:Label;n:bigint;lo:number;hi:number}>();
  for(const e of arcs){
    if(e.tag.kind==="numeric"||(entry?e.u!==SOURCE:e.v!==SINK))continue;
    const key=keyOf(e.tag),t=all.get(key)??{tag:e.tag,n:zero,lo:e.step,hi:e.step+1};
    t.n+=e.cap;t.lo=Math.min(t.lo,e.step);t.hi=Math.max(t.hi,e.step+1);
    all.set(key,t);
  }
  return [...all].map(([key,d])=>({...d.tag,key,total:amount(d.n,scale),first:d.lo,last:d.hi}))
    .sort((a,b)=>b.total-a.total||(a.key<b.key?-1:a.key>b.key?1:0));
}

/** One vertex per store and recorded interval. Inputs arriving in an
 * interval can feed its departures. An identity can cross an interval
 * boundary only on a carry arc whose capacity is the recorded inventory. */
export function expand(run:SimulationResult,q:Account,b:Audit):Ledger{
  const data=run.material;
  if(!run.ok||!data||!b.totals.consistent||b.totals.linkGap>0)fail("Reconcile all stores and each direct transfer before tracing origins.");
  if(!q.typed||b.anchor!==q.anchor)fail("Choose one declared quantity to trace.");
  const {steps,first,last}=b;
  const stores=b.entries.map(x=>x.path);
  const nodes=2+stores.length*steps;
  if(nodes>traceLimits.nodes)fail("Shorten the interval or select fewer stores. The graph can contain 59,998 store intervals.");
  const start=new Map(stores.map((path,i)=>[path,2+i*steps]));
  const arcs:Leg[]=[],exponents:number[]=[];
  let scale=1024;
  function add(u:number,v:number,tag:Label,step:number,x:number){
    if(!x&&x===0)return;
    if(arcs.length>=traceLimits.arcs)fail("Too many recorded movements. Narrow the interval or boundary.");
    const {n,e}=decompose(x);
    arcs.push({u,v,step,cap:n,tag});
    scale=Math.min(scale,e);exponents.push(e);
  }
  const delayed=new Map(q.channels.filter(c=>c.transit).map(c=>[c.transit!.path,c.received]));
  for(const entry of b.entries){
    const {path,name}=entry,base=start.get(path)!;
    if(entry.low<0)fail("Negative storage at "+path+". Use nonnegative inventory before tracing origins.");
    const xs=entry.kind==="stock"?run.series[path]:data.stored[delayed.get(path)!];
    const adjust=entry.kind==="stock"?data.adjustments[path]:undefined;
    add(SOURCE,base,{kind:"open",path,name},first,xs[first]);
    add(base+steps-1,SINK,{kind:"close",path,name},last-1,xs[last]);
    const carry:Label={kind:"carry",path,name};
    for(let k=0;k<steps;k++){
      const u=base+k,t=first+k;
      if(k+1<steps)add(u,u+1,carry,t,xs[t+1]);
      const x=adjust?.[t]??0;
      if(x>0)add(SOURCE,u,{kind:"add",path,name},t,x);
      if(x<0)add(u,SINK,{kind:"remove",path,name},t,-x);
    }
  }
  const channels=new Map(q.channels.map(c=>[c.path,c]));
  for(const {from,to,name,flow,stage} of b.sections){
    const c=channels.get(flow)!;
    const xs=data.movement[stage==="receive"?c.received:c.sent];
    const x=start.get(from.path),y=start.get(to.path);
    const tag={path:flow,kind:stage,name};
    for(let k=0;k<steps;k++){
      const t=first+k,value=xs[t],src=value>=0?x:y,dst=value>=0?y:x;
      if(src===undefined&&dst===undefined)fail("Trace movement falls outside the boundary.");
      add(src===undefined?SOURCE:src+k,dst===undefined?SINK:dst+k,tag,t,Math.abs(value));
    }
  }
  if(!arcs.length)fail("No material was recorded here.");
  const gaps=Array<bigint>(nodes).fill(zero);
  let total=zero;
  for(const [i,a] of arcs.entries()){
    a.cap<<=BigInt(exponents[i]-scale);
    gaps[a.u]-=a.cap;gaps[a.v]+=a.cap;
    if(a.u===SOURCE)total+=a.cap;
  }
  // Never silently mix a numerical imbalance with a named input. These
  // explicit, unmarked roundoff arcs stay outside every user selection.
  let residualIn=zero,residualOut=zero;
  for(let i=2;i<nodes;i++){
    const x=gaps[i];
    if(x===zero)continue;
    if(arcs.length>=traceLimits.arcs)fail("Too many tracing arcs. Narrow the interval or boundary.");
    const path=stores[Math.floor((i-2)/steps)];
    const tag:Label={kind:"numeric",path,name:"Numerical residual"};
    const step=first+(i-2)%steps;
    if(x>zero){arcs.push({u:i,v:SINK,tag,step,cap:x});residualOut+=x;}
    else {arcs.push({u:SOURCE,v:i,tag,step,cap:-x});residualIn-=x;}
  }
  if((residualIn+residualOut)*BigInt(100_000_000)>total)
    fail("The sum of numerical residuals is too large for an origin trace. Refine the model.");
  const inputs=doors(arcs,scale,true),outputs=doors(arcs,scale,false);
  if(!inputs.length||!outputs.length)fail("Choose a boundary with both incoming and outgoing material, including opening and closing stores.");
  return {nodes,arcs,inputs,outputs,scale,offset:first,end:last,stores,residualIn,residualOut,total};
}
