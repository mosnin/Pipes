import type { Overview } from "../overview";
import type { WorkGraph, WorkLink, WorkObject } from "../topology";
import { mandatory } from "./mandatory";

export type Direction = "impact" | "origins";
type Relation = WorkLink["relation"];
// Edges retain the original verb for inspection. A -> B in impact order
// means that B refers to, was produced from, or was selected by A.
const forward: Record<Relation,boolean> = {
  uses:false, "derived from":false, launches:true, evaluates:false,
  executes:false, pursues:false, "child of":false, compares:false,
  tests:true, selects:true, reviews:false
};
export const compare = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;
const list = <T>(n:number, make:()=>T) => Array.from({length:n}, make);
export type Connection = {relation: Relation; reversed: boolean};
type Frame = {nodes:WorkObject[]; index:Map<string,number>; links:Map<number,Connection[]>[]; root:number; direction:Direction};

export function scope(data:Overview) {
  const sizes = {
    systems:data.versions.length, projects:data.projects.length, workflows:data.workflows.length,
    runs:data.runs.length, evaluations:data.reports.length, benchmarks:data.benchmarks.length, loops:data.loops.length
  };
  return {
    recent:data.window,
    atLimit:Object.entries(sizes).filter(([,count])=>count>=data.window).map(([name])=>name),
    partialHistory:!!data.studio?.more
  };
}

function ordered(graph:WorkGraph, focus:string, direction:Direction):Frame {
  if(graph.nodes.length>2000 || graph.links.length>100_000)
    throw new Error("Choose a smaller workspace graph window.");
  const nodes=graph.nodes.slice().sort((a,b)=>compare(a.key,b.key));
  const index=new Map(nodes.map((n,i)=>[n.key,i]));
  if(index.size!==nodes.length)throw new Error("The graph includes repeated record keys.");
  const root=index.get(focus);
  if(root===undefined)throw new Error("Choose a starting record in the visible workspace.");
  const links=list(nodes.length,()=>new Map<number,Connection[]>());
  for(const {from,to,relation} of graph.links) {
    const reversed=forward[relation] !== (direction==="impact");
    const a=index.get(reversed?to:from), b=index.get(reversed?from:to);
    if(a===undefined || b===undefined || a===b)continue;
    const marks=links[a].get(b)??[];
    if(!marks.some(m=>m.relation===relation&&m.reversed===reversed)) {
      marks.push({relation,reversed});
      marks.sort((x,y)=>compare(x.relation,y.relation));
      links[a].set(b,marks);
    }
  }
  return {nodes,index,links,root,direction};
}

function traverse(frame:Frame,exclude:number[]) {
  const {nodes,links,root}=frame;
  const n=nodes.length;
  const hidden=new Set(exclude);
  const out=links.map((m,i)=>hidden.has(i)?[]:[...m.keys()].filter(k=>!hidden.has(k)).sort((a,b)=>a-b));
  const incoming=list(n,()=>[] as number[]);
  out.forEach((row,i)=>row.forEach(j=>incoming[j].push(i)));
  const distance=new Int32Array(n).fill(-1);
  const count=list(n,()=>0n);
  const queue=[root];
  count[root]=1n;
  distance[root]=0;
  for(let p=0;p<queue.length;p++) {
    const here=queue[p];
    for(const k of out[here]){
      if(distance[k]<0){
        distance[k]=distance[here]+1;
        queue.push(k);
      }
      if(distance[k]===distance[here]+1)count[k]+=count[here];
    }
  }
  return {out,incoming,distance,count,queue,...mandatory(out,incoming,root)};
}

export function trace(graph:WorkGraph,focus:string,direction:Direction,omit:string[]=[]) {
  const frame=ordered(graph,focus,direction);
  const {root,index,nodes}=frame;
  if(omit.length>16||new Set(omit).size!==omit.length)
    throw new Error("Hide up to 16 different records.");
  const before=traverse(frame,[]);
  const exclude=omit.map(key=>{
    const k=index.get(key);
    if(k===undefined||k===root||before.distance[k]<0)
      throw new Error("Choose visible linked records other than the starting point.");
    return k;
  }).sort((a,b)=>a-b);
  const after=exclude.length?traverse(frame,exclude):before;
  const rows=before.queue.slice(1).map(id=>{
    const was=before.distance[id], now=after.distance[id];
    const status=exclude.includes(id)?"hidden":now<0?"lost":now>was?"longer":
      after.count[id]<before.count[id]?"fewer":"same";
    return {id,status,was,now,shortest:String(after.count[id]),previous:String(before.count[id]),
      prior:after.prior[id],loss:after.lost[id]} as const;
  }).sort((a,b)=>a.was-b.was||a.id-b.id);
  const summary={
    records:nodes.length,linked:rows.length,remaining:after.queue.length-1,
    hidden:exclude.length,lost:rows.filter(r=>r.status==="lost").length,
    longer:rows.filter(r=>r.status==="longer").length,fewer:rows.filter(r=>r.status==="fewer").length,
    via:rows.filter(r=>r.loss>0).length,depth:Math.max(0,...after.distance)
  };
  return {frame,before,after,rows,exclude,summary};
}
export type Trace=ReturnType<typeof trace>;
export type Result=Trace["rows"][number];

// Rank by predecessor ID at each step, starting at the destination. This
// skips entire families of shortest paths, even above Number.MAX_SAFE_INTEGER.
export function pathAt(t:Trace, target:number, rank=1n, original=false){
  const {nodes,links,root}=t.frame;
  const {prior,lost,incoming,distance,count}=original?t.before:t.after;
  if(!nodes[target]||distance[target]<0||rank<1n||rank>count[target])
    throw new Error("Choose an available route number for the selected record.");
  const chain=new Set<number>();
  for(let k=target;k>=0;k=prior[k])chain.add(k);
  const route=[target];
  for(let j=target;j!==root;){
    let next=-1;
    for(const p of incoming[j]){
      if(distance[p]!==distance[j]-1)continue;
      if(rank>count[p])rank-=count[p];
      else{next=p;break;}
    }
    if(next<0)throw new Error("No predecessor for this route.");
    route.push(next);
    j=next;
  }
  return route.reverse().map((id,i,ids)=>({
    id, required:chain.has(id), loss:lost[id],
    links:i?links[ids[i-1]].get(id)!:[]
  }));
}

export function dependencies(t:Trace,target:number,original=false){
  const {out,distance,prior}=original?t.before:t.after;
  if(!t.frame.nodes[target]||distance[target]<0)return [];
  const queue=[target];
  // The immediate dominator need not be adjacent. Walk its tree directly.
  const children=list(out.length,()=>[] as number[]);
  prior.forEach((parent,id)=>{if(parent>=0)children[parent].push(id);});
  for(let i=0;i<queue.length;i++){
    queue.push(...children[queue[i]]);
  }
  return queue.slice(1).sort((a,b)=>distance[a]-distance[b]||a-b);
}
