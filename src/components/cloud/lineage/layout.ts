import {pathAt,type Trace} from "@/domain/cloud/lineage/trace";
import type {WorkObject} from "@/domain/cloud/topology";

export const shortId=(n:WorkObject)=>n.ref.replace(/^[a-z]+_/,"").slice(0,8);
export const description=(n:WorkObject)=>n.kind+" / "+shortId(n);
export const fmt=(n:bigint|string)=>String(n).length>8?
  String(n).slice(0,1)+"."+String(n).slice(1,4)+" × 10^"+(String(n).length-1):String(n);
export const status={lost:"Disconnected",longer:"Longer",fewer:"Fewer paths",same:"Same",hidden:"Hidden"};
export function selectedPath(t:Trace,target:number,original:boolean,rank:bigint) {
  const before=original||t.after.distance[target]<0;
  const g=before?t.before:t.after;
  const count=g.count[target];
  const chosen=rank>count?1n:rank;
  return {before,count,chosen,path:pathAt(t,target,chosen,before)};
}
export type Selection=ReturnType<typeof selectedPath>;

export function layout(t:Trace,selected:Selection){
  const {nodes,root}=t.frame;
  // Use the original distances during a removal rehearsal. A detour can
  // return to an earlier column. Show it along the top of the diagram.
  const layers=Math.max(...t.before.distance)+1;
  const lanes=Array.from({length:layers},()=>[] as number[]);
  const route=new Set(selected.path.map(o=>o.id));
  const hops=new Map(selected.path.map((v,i)=>[v.id,i]));
  const critical=new Set(selected.path.filter(o=>o.required).map(o=>o.id));
  const name=(i:number)=>nodes[i].title;
  const compare=(a:number,b:number)=>Number(route.has(b))-Number(route.has(a)) ||
    Number(t.after.distance[b]>=0)-Number(t.after.distance[a]>=0)||
    t.after.lost[b]-t.after.lost[a]||Number(nodes[a].kind==="evaluation")-Number(nodes[b].kind==="evaluation")||
    (name(a)<name(b)?-1:name(a)>name(b)?1:a-b);
  t.before.queue.forEach(id=>lanes[t.before.distance[id]].push(id));
  const chosen=selected.path.at(-1)!.id;
  const skip=Math.max(0,Math.min(layers-6,t.before.distance[chosen]-3));
  const cols=lanes.slice(skip,skip+6).map(set=>
    set.sort((a,b)=>Number(b===chosen)-Number(a===chosen)||compare(a,b)).slice(0,4));
  const rows=Math.max(...cols.map(col=>col.length));
  const h=72*rows+56;
  const slots=new Map<number,{x:number;y:number}>();
  cols.forEach((col,c)=>col.forEach((id,row)=>{
    const base=col.length>1?row*72:col[0]===root&&rows>1?36:0;
    slots.set(id,{x:c*240+20,y:42+base+(rows===1?0:6)});
  }));
  const bars=[];
  for(const [a,p] of slots)for(const b of t.before.out[a]){
    const q=slots.get(b);
    if(!q)continue;
    const active=route.has(a)&&hops.get(b)===hops.get(a)!+1;
    const lost=t.after.distance[a]<0||t.after.distance[b]<0;
    const y=p.y+25,end=q.y+25,x=p.x+184;
    const stroke=p.x<q.x?`M ${x} ${y} C ${x+28} ${y}, ${q.x-28} ${end}, ${q.x} ${end}`:
      `M ${x} ${y} h 10 V 30 H ${q.x-10} V ${end} H ${q.x}`;
    bars.push({a,b,active,lost,stroke,end,left:q.x});
  }
  return {cols,slots,lanes,skip,bars:bars.sort((a,b)=>Number(a.active)-Number(b.active)),route,critical,h,width:cols.length*240};
}
