import type {Assembly} from "../assemble";
import {advance,enabled,type Action,type Network} from "../protocol";

export type Four<T>=[T,T,T,T];
export const places=["base","left","right","candidate"] as const;
export function four<T,U>(xs:Four<T>,fn:(x:T,i:number)=>U):Four<U>{
  return [fn(xs[0],0),fn(xs[1],1),fn(xs[2],2),fn(xs[3],3)];
}

/** A Boolean observation must change exactly when one or both drafts
 * change it. Both branches that disagree with the base agree with one
 * another in this two-value case. */
export function requested([base,left,right]:Four<boolean>){
  return left!==base?left:right;
}

type Point=Uint8Array|null;
type Node={points:Four<Point>;before:number;event:string};
export type Check="admission"|"completion"|"external";
export type EventDifference={check:Check;actual:Four<boolean>;expected:boolean;events:string[]};
export type Language={
  status:"preserved"|"different"|"unknown";
  closed:boolean;states:number;expanded:number;transitions:number;alphabet:number;
  limit?:"states"|"transitions"|"work";bound:number;work:number;
  witnesses:EventDifference[];
};
type Limits={states:number;transitions:number;work:number};
export const EVENT_BOUNDS:Limits={states:12_000,transitions:300_000,work:8_000_000};
const completed=(net:Network|undefined,p:Point)=>Boolean(net&&p&&net.regions.every(
  (r,i)=>r.counter||r.rotation||r.states[p[i]].terminal
));
// A denied prefix remains denied forever. Every non-null vector has a
// fixed width within a machine. Decimal digits, dot and slash cannot
// encode either our sink marker or an empty (stateless) vector by mistake.
function signature(points:Four<Point>){
  return points.map(p=>p?p.join("."):"-").join("/");
}
function load(action?:Action){
  if(!action)return 1;
  let cost=1+action.moves.length+action.when.length+(action.counters?.length??0);
  for(const rotation of action.rotations??[])cost+=rotation.cost;
  for(const m of action.moves){
    let largest=0;
    for(const e of m.edges.values())largest=Math.max(largest,e.when.length);
    cost+=largest;
  }
  for(const b of action.blocks)cost+=1+b.length;
  return cost;
}

/** The same long qualified event name can recur in many paths.
 * Encode each once, preserving every occurrence and its order for
 * canonical evidence without expanding each string thousands of times. */
export function languageEvidence(language?:Language){
  if(!language)return;
  const names:string[]=[],codes=new Map<string,number>();
  const witnesses=language.witnesses.map(({events,...other})=>({
    ...other,events:events.map(e=>{
      let index=codes.get(e);
      if(index===undefined){index=names.length;names.push(e);codes.set(e,index);}
      return index;
    })
  }));
  return {...language,names,witnesses};
}

/** Explore the synchronous product of four deterministic partial
 * transition systems. Always try the union alphabet, even at prefixes
 * rejected by the base. A visited tuple has exactly the same futures as
 * its first occurrence. Breadth first search retains shortest witnesses. */
export function compareLanguage(models:Four<Assembly>,limits:Partial<Limits>={}):Language|undefined{
  const nets=four(models,a=>a.network);
  if(!nets.some(Boolean))return;
  const width=nets.reduce((sum,n)=>sum+1+(n?.regions.length??0),0);
  const cap=(k:keyof Limits)=>Math.min(EVENT_BOUNDS[k],Math.max(1,Math.floor(limits[k]??EVENT_BOUNDS[k])));
  const bound=Math.max(1,Math.min(cap("states"),Math.floor(1_200_000/width)));
  const transitionsLimit=cap("transitions"),workLimit=cap("work");
  const byName=four(nets,n=>new Map((n?.actions??[]).map(event=>[event.id,event])));
  const names=Array.from(new Set(byName.flatMap(by=>[...by.keys()]))).sort();
  const alphabet=names.map(name=>{
    const actions=four(byName,index=>index.get(name));
    return {name,actions,cost:width*2+actions.reduce((n,x)=>n+load(x),0)};
  });
  const initial=four(nets,n=>n?.initial??new Uint8Array());
  const queue:Node[]=[{points:initial,before:-1,event:""}];
  const seen=new Set([signature(initial)]);
  let expanded=0,transitions=0,work=0;
  let limit:Language["limit"];
  const findings=new Map<string,{check:Check;actual:Four<boolean>;at:number;event?:string}>();
  const test=(check:Check,actual:Four<boolean>,at:number,event?:string)=>{
    if(requested(actual)===actual[3])return;
    const key=check+"-"+actual.map(Number).join("");
    if(!findings.has(key))findings.set(key,{check,actual,at,event});
  };
  test("completion",four(initial,(p,i)=>completed(nets[i],p)),0);

  outer:for(let i=0;i<queue.length;i++){
    const {points}=queue[i];
    for(const {actions,name,cost} of alphabet){
      if(transitions>=transitionsLimit){limit="transitions";break outer;}
      if(work+cost>workLimit){limit="work";break outer;}
      work+=cost;
      transitions++;
      const next=four(points,(p,j)=>{
        const action=actions[j];
        return p&&action&&enabled(p,action)?advance(p,action):null;
      });
      const admitted=four(next,p=>p!==null);
      test("admission",admitted,i,name);
      test("completion",four(next,(p,j)=>completed(nets[j],p)),i,name);
      // Distinguish operator-controlled and external moves even when
      // every version can execute exactly the same event sequence.
      test("external",four(next,(p,j)=>Boolean(p&&actions[j]?.external)),i,name);
      if(!admitted.some(Boolean))continue;
      const key=signature(next);
      if(seen.has(key))continue;
      if(queue.length===bound){limit="states";break outer;}
      seen.add(key);
      queue.push({points:next,before:i,event:name});
    }
    expanded++;
  }
  const witnesses=Array.from(findings.values(),({check,actual,at,event})=>{
    const events=event?[event]:[];
    while(at>0){
      const node=queue[at];
      events.push(node.event);
      at=node.before;
    }
    return {check,actual,expected:requested(actual),events:events.reverse()};
  });
  return {status:witnesses.length?"different":limit?"unknown":"preserved",closed:!limit,
    states:queue.length,expanded,transitions,bound,work,alphabet:names.length,...(limit?{limit}:{}),witnesses};
}
