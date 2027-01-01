import {RunError} from "@/domain/runs/engine";
import {retained} from "@/domain/studio/schedules/authority";
import {solve,type Agreement} from "../turn-policy";
import type {Plan,Task} from "../plan";
import type {Project} from "../runtime";
import type {Pool} from "../reservations/schema";
import {synthesize,type Track,type Complete,type Study,type Timing} from "./game";
import {atMove} from "./play";

const invalid=(s:string):never=>{throw new RunError("bad_request",s);};

export function tracksOf(plan:Plan,pool:Pool) {
  if(pool.cells.length<2||new Set(pool.cells.map(c=>c.id)).size!==pool.cells.length)
    invalid("Use at least two distinct turn sequences for coordination.");
  const tasks=new Map(plan.tasks.map(t=>[t.id,t]));
  return pool.cells.map(({id,amounts,first,last,keep}):Track=>{
    if(first!==last||keep!==1)
      invalid("Choose fixed starts and set Keep to 1. A coordinated plan counts joint orders.");
    const entry=tasks.get(id);
    if(entry?.turn?.step!==1||!entry.turn.table) return invalid("Use the entry task of each turn sequence.");
    const table=entry.turn.table;
    if(table.lanes.length!==amounts.length)invalid("Give a demand for every stream.");
    const chain=[id];
    for(let j=2;j<=table.slots;j++){
      const prev=chain.at(-1);
      const children=plan.tasks.filter(t=>t.turn?.step===j&&t.needs[0]===prev);
      if(children.length!==1)invalid("Every coordinated cell needs one uninterrupted sequence.");
      chain.push(children[0].id);
    }
    const orders=retained(solve(table)).sort((a,b)=>a-b);
    if(!orders.length)invalid("Use viable turn policies.");
    return {id,tasks:chain,orders,amounts,fixed:table.fixed,control:table.control,start:first};
  });
}

export function requireFit(r:Study){
  if(r.status==="incomplete")return invalid("The coordination study reached its work limit. Use fewer sequences.");
  if(!r.root.kept)return invalid("No policy covers all outside requests at this limit.");
  return r;
}

export function outline(g:Study) {
  const {status,mode,states,transitions}=g;
  if(status==="incomplete")return {status,mode,states,transitions};
  const orders=String(g.root.kept);
  return {status,mode,states,transitions,orders,screened:String(g.root.screened),
    waves:g.moves.at(-1)!.wave,slots:g.end,...(g.root.kept?{peak:Math.max(...g.root.peaks),load:g.root.peaks}:{})};
}

/** A simultaneous wave of inputs never shares results with its peers.
 * Between waves we require explicit scheduling barriers. The transcript
 * remains private until the original per-occurrence review. */
export function barriers(plan:Plan,g:Complete) {
  const predecessors=new Map<string,string[]>();
  let previous:string[]=[],current:string[]=[],wave=0;
  for(const m of g.moves){
    if(m.wave!==wave){previous=current;current=[];wave=m.wave;}
    const own=g.tracks[m.cell].tasks[m.turn-2];
    predecessors.set(m.id,previous.filter(x=>x!==own));
    current.push(m.id);
  }
  // An early reviewer could otherwise claim a later turn in another
  // component after approval. Freeze all participation before review.
  for(const t of g.tracks) {
    const final=t.tasks.at(-1)!;
    const review=plan.tasks.find(r=>r.kind==="approval"&&r.needs[0]===final);
    if(!review)return invalid("Keep each sequence's own review.");
    predecessors.set(review.id,current.filter(id=>id!==final));
  }
  return predecessors;
}

export function reviewGroup(plan:Plan,g:Complete){
  const last=g.tracks[0].tasks.at(-1)!;
  return plan.tasks.find(t=>t.kind==="merge"&&t.merge?.length===1&&t.merge[0]===last)?.id??
    invalid("Keep the first transcript to separate the two teams.");
}

export type Group={anchor:string;spec:Agreement;g:Complete};
type Index={groups:Group[];byTask:Map<string,Group>;wait:Map<string,string[]>};
const cache=new WeakMap<Plan,{key:string;index:Index}>();

export function hasCoordination(plan:Plan){
  return plan.tasks.some(t=>t.turn?.agreement);
}

/** Rebuild the policy only from the current plan. A supplied label or
 * count cannot authorize a lane. Include all inputs to group validation
 * in the local cache key. Never cache reports or identities. */
export function groupsOf(plan:Plan):Index {
  const entries=plan.tasks.filter(t=>t.turn?.agreement);
  const index:Index={groups:[],byTask:new Map(),wait:new Map()};
  if(!entries.length)return index;
  const key=JSON.stringify(plan.tasks.map(t=>[t.id,t.kind,t.turn,t.needs,t.waitOnly,t.merge,t.duties]));
  const prior=cache.get(plan);
  if(prior&&prior.key===key)return prior.index;
  const ids=new Map(plan.tasks.map(t=>[t.id,t]));
  for(const task of entries) {
    const spec=task.turn!.agreement!;
    if(spec.input.cells[0].id!==task.id||!task.turn?.table)
      invalid("Bind each agreement to its first entry task.");
    const tracks=tracksOf(plan,spec.input);
    if(tracks.some(c=>c.tasks.some(k=>index.byTask.has(k))))
      invalid("A turn may belong to only one coordinated group.");
    const g=requireFit(synthesize(tracks,spec.input.capacity,spec.timing));
    const link=reviewGroup(plan,g);
    const group={anchor:task.id,spec,g};
    index.groups.push(group);
    for(const [key,needs] of barriers(plan,g)){
      const t=ids.get(key)!;
      if(!needs.every(id=>t.needs.includes(id)&&t.waitOnly?.includes(id)))
        invalid("Keep each scheduling barrier between coordinated turns.");
      index.wait.set(t.id,needs);
    }
    for(const m of g.moves){
      const t=ids.get(m.id)!;
      const side=m.owner==="dispatcher"?"build":"review";
      if(!t.duties?.some(d=>d.group===link&&d.side===side))
        invalid("Separate intake and dispatch across the entire group.");
      index.byTask.set(t.id,group);
    }
  }
  cache.set(plan,{key,index});
  return index;
}

export function agreementFor(plan:Plan,id:string){
  return hasCoordination(plan)?groupsOf(plan).byTask.get(id):undefined;
}

type Local=ReturnType<typeof import("../turns").turnAt>;

/** Keep the worker packet local. Kept counts are the local language
 * behind the currently permitted lanes. The global count belongs only
 * to the system reader. No remote prefix or evidence is sent to a job. */
export function restrictChoice(plan:Plan,p:Project|undefined,task:Task,local:Local){
  if(local.owner!=="dispatcher")return local;
  const group=agreementFor(plan,task.id);
  if(!group)return local;
  const state=atMove(group.g,task.id,id=>p?.work[id]?.turn?.lane);
  if(!state)return;
  const {edges}=state;
  const choices=local.choices.filter(c=>edges.some(e=>e.lane===c.lane&&e.next?.kept));
  if(!choices.length)invalid("The joint policy has no remaining choice.");
  return {...local,choices,kept:choices.reduce((n,c)=>n+c.kept,0)};
}

export function sourceTracks(plan:Plan,input:Pool){
  if(hasCoordination(plan))invalid("Start a new coordination study on the original source, before adding barriers.");
  const entries=plan.tasks.filter(t=>t.turn?.table);
  const rows=new Map(input.cells.map(c=>[c.id,c]));
  if(entries.length!==input.cells.length||rows.size!==entries.length)
    invalid("Give one allocation per turn sequence.");
  const cells=entries.map(t=>rows.get(t.id)??invalid("Use each original entry task once."));
  const sorted={...input,cells};
  return {input:sorted,tracks:tracksOf(plan,sorted)};
}

export function compare(plan:Plan,pool:Pool){
  const {input,tracks}=sourceTracks(plan,pool);
  const run=(timing:Timing)=>synthesize(tracks,input.capacity,timing);
  const prior=run("prior"),current=run("current");
  const total=tracks.reduce((n,r)=>n*BigInt(r.orders.length),BigInt(1)).toString();
  const external=tracks.reduce((n,t)=>n*BigInt(t.amounts.length)**BigInt(t.tasks.length-t.fixed.length-t.control.length),BigInt(1));
  return {input,total,external:String(external),prior,current};
}
