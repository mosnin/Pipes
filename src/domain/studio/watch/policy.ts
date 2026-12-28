import type { Arena } from "./arena";
import type { Partition } from "./solve";
import type { Plant, View, Reading, Bounds } from "./plant";
import { Work, limits, Limit, validateView } from "./plant";

export type Controller={
  format:"fabric1.watch.v1";view:View;
  // The first row is initial. Each new observation advances exactly once.
  memory:{command:string|null;on:{reading:Reading;to:number}[]}[];
  external_action_authorized:false;
};
export function compile(p:Plant,a:Arena,x:Partition){
  if(x.rank[0]<0)throw new Error("No controller from this start.");
  const origin=[0],index=new Map([[0,0]]);
  const device:Controller={format:"fabric1.watch.v1",view:a.view,memory:[],external_action_authorized:false};
  for(const i of origin){
    const c=a.nodes[i].choices[x.pick[i]];
    device.memory.push({
      command:c.command===null?null:p.actions[c.command].id,
      on:c.branches.map(({reading,to})=>{
        if(!index.has(to)){index.set(to,origin.length);origin.push(to);}
        return {reading:a.readings[reading],to:index.get(to)!};
      })
    });
  }
  return {device,origin};
}
export type Audit={
  pairs:number;outcomes:number;worst:number;initial:number;work:number;
  // An initial context for the longest stretch off target. Paths describe
  // legal concrete executions, including outside preemptions.
  prefix:{state:number;memory:number;event?:string}[];
  stretch:{state:number;memory:number;event?:string}[];
};
const key=(event:string,values:string[])=>JSON.stringify([event,values]);

/** Independent of the knowledge arena, debt tracking and game ranks.
 * Take the product of the actual finite plant and a plain observation
 * controller. Check every possible event and every supplied row. Verify
 * recurrence by removing checkpoint vertices and checking the remaining
 * graph for cycles. A self-loop off target is a real failure. */
export function audit(p:Plant,d:Controller,bounds:Bounds=limits):Audit|undefined {
  const budget=new Work(bounds.verifyWork,"independent replay");
  if(d.format!=="fabric1.watch.v1"||d.external_action_authorized!==false||!d.memory.length)return;
  const view=validateView(p,d.view);
  if(view.fields.some((f,i)=>d.view.fields[i]!==f))return;
  const columns=view.fields.map(f=>p.fields.indexOf(f)),known=new Set(view.events);
  const permitted=new Set(p.actions.filter(a=>!a.external).map(a=>a.id));
  const rows=d.memory.map(row=>{
    const edges=new Map<string,{to:number;seen:boolean}>();
    for(const {reading:r,to} of row.on){
      budget.count(1+r.values.length);
      if(!Number.isInteger(to)||!d.memory[to]||r.values.length!==columns.length)continue;
      edges.set(key(r.event,r.values),{to,seen:false});
    }
    return {command:row.command,edges};
  });
  if(rows.some((r,i)=>(r.command!==null&&!permitted.has(r.command))||!r.edges.size||r.edges.size!==d.memory[i].on.length))return;
  type Point={state:number;memory:number;event?:string};
  type Edge={to:number;event:string};
  const nodes:(Point&{prev?:number;next:Edge[]})[]=[];
  const memo=new Map<number,number>();
  const reached=new Set<number>();
  function insert(state:number,memory:number,prev?:number,event?:string) {
    const id=p.positions.length*memory+state;
    let index=memo.get(id);
    if(index===undefined){
      if(nodes.length>=bounds.memberships)throw new Limit("concrete product states");
      index=nodes.length;
      nodes.push({state,memory,prev,event,next:[]});
      memo.set(id,index);
      reached.add(memory);
    }
    return index;
  }
  insert(0,0);
  let outcomes=0;
  for(const [from,n] of nodes.entries()){
    const s=p.positions[n.state],row=rows[n.memory];
    if(s.unsafe||(s.terminal&&!s.goal))return;
    const move=(id:string,event:string,to:number)=>{
      if(++outcomes>bounds.arcs*3)throw new Limit("concrete outcome branches");
      budget.count(1+columns.length);
      const hit=row.edges.get(key(id,columns.map(j=>p.values[to][j])));
      if(!hit)return false;
      hit.seen=true;
      n.next.push({to:insert(to,hit.to,from,event),event});
      return true;
    };
    if(s.terminal){
      if(!move("#done","#done",n.state))return;
      continue;
    }
    budget.count(s.out.length+1);
    let issued=false;
    for(const {action,to} of s.out){
      const e=p.actions[action];
      if(!e.external){
        if(e.id!==row.command)continue;
        issued=true;
      }
      if(!move(e.external&&!known.has(e.id)?"#tick":e.id,e.id,to))return;
    }
    if(!n.next.length||(row.command!==null&&!issued))return;
  }
  if(rows.length!==reached.size||rows.some(r=>[...r.edges.values()].some(e=>!e.seen)))return;
  const degree=new Int32Array(nodes.length),back:number[][]=nodes.map(()=>[]);
  const queue:number[]=[],distance=new Int32Array(nodes.length);
  const target=(i:number)=>p.positions[nodes[i].state].goal;
  for(const [i,n] of nodes.entries()){
    if(!target(i))for(const b of n.next){
      back[b.to].push(i);degree[i]++;
    }
    if(!degree[i])queue.push(i);
  }
  let peak=0;
  for(const i of queue){
    for(const pred of back[i]){
      distance[pred]=Math.max(distance[pred],distance[i]+1);
      if(!--degree[pred]){
        queue.push(pred);
        if(distance[pred]>distance[peak])peak=pred;
      }
    }
  }
  if(queue.length!==nodes.length)return;
  const point=(i:number,event?:string):Point=>({state:nodes[i].state,memory:nodes[i].memory,...(event?{event}:{})});
  const prefix:Point[]=[];
  for(let i:number|undefined=peak;i!==undefined;i=nodes[i].prev)prefix.push(point(i,nodes[i].event));
  const stretch=[point(peak)];
  for(let i=peak;distance[i]>0;){
    const b=nodes[i].next.find(e=>distance[e.to]+1===distance[i]);
    if(!b)return;
    stretch.push(point(b.to,b.event));
    i=b.to;
  }
  return {pairs:nodes.length,outcomes,worst:distance[peak],initial:distance[0],work:budget.units,prefix:prefix.reverse(),stretch};
}
