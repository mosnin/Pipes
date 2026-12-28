import { compare, type Pair } from "./compare";
import { signal, type Machine } from "./machine";
import { fail } from "../format";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";

type Edge = {event:string; ready:"always"|"sometimes"|"possible"; to?:number};
export type Profile = {
  format:"fabric1.observer.v1";
  ports:{id:string;role:"input"|"reply"}[];
  states:Edge[][];
  external_action_authorized:false;
};
export type Overview = {
  profile:Profile;
  // These fields are kept locally. They may reveal private state structure.
  raw:number;
  observed:number;
  parent:({from:number;event:string}|undefined)[];
  groups:number[][];
};
export const profileId = async (value: Profile) => "fob_" + await sha256Hex(canonicalJson(value));
const lex = (a:string,b:string)=>a<b?-1:a>b?1:0;
const sameOffer = (node:Pair) => JSON.stringify([...node.before.offers].map(([name,v])=>[name,signal(name)?null:v.required]));

/** Minimize a complete deterministic observer. Initial colors include every
 * observation and immediate readiness, then split by labeled predecessors.
 * Processing only the smaller half after a split bounds repeated edge work.
 * The output is numbered in public BFS order, never concrete iteration order. */
function refine(nodes: Pair[]) {
  const incoming: {from:number;event:string}[][]=nodes.map(()=>[]);
  const blocks: Set<number>[]=[];
  const labels = new Map<string,number>();
  const at = new Int32Array(nodes.length);
  nodes.forEach((node,i)=>{
    for(const [event,to] of node.moves)incoming[to].push({from:i,event});
    const color=sameOffer(node);
    let n=labels.get(color);
    if(n===undefined){n=blocks.length;labels.set(color,n);blocks.push(new Set());}
    blocks[n].add(i);
    at[i]=n;
  });
  const queue=blocks.map((_,i)=>i);
  const pending=new Set(queue);
  for(const target of queue){
    pending.delete(target);
    const incomingByEvent=new Map<string,number[]>();
    // Snapshot the incoming edges first. A splitter can itself be split.
    for(const id of blocks[target])for(const {from,event} of incoming[id]){
      const list=incomingByEvent.get(event);
      if(list)list.push(from);
      else incomingByEvent.set(event,[from]);
    }
    for(const sources of incomingByEvent.values()){
      const partition=new Map<number,number[]>();
      for(const i of sources){
        const key=at[i], list=partition.get(key);
        if(list)list.push(i);
        else partition.set(key,[i]);
      }
      for(const [key,subset] of partition){
        const rest=blocks[key];
        if(rest.size===subset.length)continue;
        const added=blocks.length;
        blocks.push(new Set(subset));
        for(const i of subset){rest.delete(i);at[i]=added;}
        const next=pending.has(key)||subset.length<=rest.size?added:key;
        pending.add(next);queue.push(next);
      }
    }
  }
  return {blocks,at};
}

export function reduce(model:Machine):Overview {
  // Use the two-sided obligations to include *all* possible inputs, even if
  // the weaker caller contract would not guarantee their availability.
  const result=compare(model,model,"peer");
  if(result.status!=="refines")return fail(result.status==="incomplete"
    ?"Cannot build the observer within the limit on "+result.reason+".":"Inconsistent event ownership.");
  const nodes=result.pairs;
  const {blocks,at}=refine(nodes);
  const order=[at[0]];
  const index=new Map([[at[0],0]]);
  const parent:Overview["parent"]=[undefined];
  const states:Edge[][]=[],groups:number[][]=[];
  for (const [from,id] of order.entries()){
    const choice=[...blocks[id]].sort((x,y)=>x-y);
    const representative=nodes[choice[0]];
    const row:Edge[]=[];
    for(const [event,value] of representative.before.offers){
      const next=representative.moves.get(event);
      const ready=signal(event)?"possible":value.required?"always":"sometimes";
      if(next===undefined)row.push({event,ready});
      else {
        const dest=at[next];
        if(!index.has(dest)){
          index.set(dest,order.length);
          order.push(dest);
          parent.push({from,event});
        }
        row.push({event,ready,to:index.get(dest)!});
      }
    }
    // Validate every class before discarding the raw automaton. A representative
    // cannot supply an event, readiness or successor a member does not have.
    const label=sameOffer(representative);
    for(const item of choice){
      const member=nodes[item];
      if(sameOffer(member)!==label || member.moves.size!==representative.moves.size ||
        [...member.moves].some(([event,n])=>{
          const other=representative.moves.get(event);
          return other===undefined||at[other]!==at[n];
        }))fail("Unstable observer class.");
    }
    states.push(row);
    groups.push(choice);
  }
  if(index.size!==blocks.length)fail("An observer class is unreachable.");
  const ports=model.ports.flatMap(({id,role})=>role==="private"?[]:[{id,role}]).sort((a,b)=>lex(a.id,b.id));
  return {raw:model.nodes.length,observed:nodes.length,parent,groups,
    profile:{format:"fabric1.observer.v1",ports,states,external_action_authorized:false}};
}

export function access(model:Overview,state:number) {
  if(!model.profile.states[state])return fail("Unknown observer state.");
  const events:string[]=[];
  for(let current=state;model.parent[current];){
    const p=model.parent[current]!;
    current=p.from;
    events.push(p.event);
  }
  return events.reverse();
}

/** The log describes events that actually happened. A conditional acceptance
 * narrows the observer but is never permission to send a new input. */
export function readHistory(profile:Profile,events:string[]) {
  let state=0,ended=false;
  const conditional:number[]=[];
  const path=[state];
  const inputs=new Set(profile.ports.filter(p=>p.role==="input").map(p=>p.id));
  const cache=new Map<number,Map<string,Edge>>();
  for(const [i,event] of events.entries()) {
    if(ended)return {state,ended,path,conditional,stop:{i,event,reason:"after_end" as const}};
    let row=cache.get(state);
    if(!row){row=new Map(profile.states[state].map(e=>[e.event,e]));cache.set(state,row);}
    const edge=row.get(event);
    if(!edge)return {state,ended,path,conditional,stop:{i,event,reason:"unavailable" as const}};
    if(inputs.has(event)&&edge.ready!=="always")conditional.push(i);
    if(edge.to===undefined)ended=true;
    else {state=edge.to;path.push(state);}
  }
  return {state,ended,path,conditional,stop:undefined};
}

/** All public traces from the returned initial state. Event IDs have already
 * passed the system identifier grammar. No arbitrary user strings enter SVG. */
export function mermaid(profile:Profile) {
  const lines=["stateDiagram-v2","    direction LR","    [*] --> S1"];
  const inputs=new Set(profile.ports.filter(p=>p.role==="input").map(p=>p.id));
  for(const [i,row] of profile.states.entries()) for (const step of row){
    const dest=step.to===undefined?"[*]":"S"+(step.to+1);
    const prefix=signal(step.event)?"observe":inputs.has(step.event)?"input":"reply";
    lines.push("    S"+(i+1)+" --> "+dest+" : "+prefix+" "+step.event.replace(/^#/,"")+
      (step.ready==="possible"?"":" ("+step.ready+")"));
  }
  return lines.join("\n")+"\n";
}
