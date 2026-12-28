import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { explore } from "../states";
import { releaseId } from "../release";
import { check, type Result } from "./check";
import { addView, price, selectOptions, type Design } from "./price";
import { instruments, plant, type Plant, type Reading } from "./plant";
import type { Controller } from "./policy";

const label=z.string().max(2200);
const option=z.strictObject({kind:z.enum(["field","event"]),id:label,cost:z.number().int().min(0).max(1000000)});
export const choice=z.strictObject({
  rule:label.min(1),
  fixed:z.strictObject({fields:z.array(label).max(32),events:z.array(label).max(64)})
    .default({fields:[],events:[]}),
  options:z.array(option).max(10).default([]),
  mask:z.number().int().min(0).max(1023).default(0)
});
export const signature=z.string().regex(/^fwo_[0-9a-f]{64}$/);
export const reading=z.strictObject({event:label.min(1),values:z.array(z.string().max(256)).max(42)});
export type Plan=z.output<typeof choice>;
export const packetLimit=3*1024*1024;

export function initial(p:Plant,id:string):Plan {
  return {rule:id,mask:0,fixed:{events:[],fields:[]},options:instruments(p).slice(0,10).map(i=>({
    ...i,cost:i.id==="drive"&&i.kind==="field"&&p.fields.includes("station.column")?9:2
  }))};
}

export const targets=(a:Assembly)=>a.network?.rules.filter(r=>r.kind!=="forbid").map(({id,name})=>({id,name}))??[];
export function inspect(a:Assembly,input?:Plan){
  const id=input?.rule??targets(a)[0]?.id;
  if(!a.network||!id)return fail("Choose a machine with a positive state rule.");
  const graph=explore(a);
  const machine=plant(graph,id);
  const plan=input?choice.parse(input):initial(machine,id);
  if(plan.mask>=1<<plan.options.length)fail("Selection exceeds the available readings.");
  return {p:machine,plan};
}
export type Report=ReturnType<typeof inspect>&{x:Result;design:Design;cost:number};
export function evaluate(a:Assembly,input?:Plan):Report{
  const {p,plan}=inspect(a,input);
  const {fixed,options,mask}=plan;
  const design=price(p,fixed,options);
  const x=check(p,addView(fixed,options,mask));
  const cost=selectOptions(options,mask).reduce((n,o)=>n+o.cost,0);
  return {p,plan,x,design,cost};
}
export function explain(x:Result){
  if(x.status==="unknown")return {status:x.status,reason:x.reason};
  const summary={status:x.status,positions:x.arena.nodes.length,...x.arena.size};
  if(x.status==="impossible")return {...summary,eliminated:x.partition.loss[0]};
  return {...summary,memory:x.device.memory.length,concrete:x.review.pairs,outcomes:x.review.outcomes,
    worst:x.review.worst,initial:x.review.initial};
}

export async function packet(a:Assembly,report:Report){
  const {plan,x,design}=report;
  const source=await releaseId(a.book);
  const device=x.status==="ready"?"fwd_"+await sha256Hex(canonicalJson(x.device)):null;
  // Include the trials, effective sensor set and audit summary. The portable
  // table is a separate export so no internal state vectors need to travel.
  const data={format:"fabric1.watch-review.v1" as const,source,plan,design,device,
    result:explain(x),external_action_authorized:false as const};
  const expected="fwo_"+await sha256Hex(canonicalJson(data));
  return {...data,expected};
}
export type Packet=Awaited<ReturnType<typeof packet>>;

/** Never execute a submitted policy or accept its verdict. Recompute from
 * the open revision and insist on the entire canonical packet. */
export async function reopen(a:Assembly,raw:string){
  if(raw.length>packetLimit||new TextEncoder().encode(raw).length>packetLimit)fail("Choose a review up to 3 MiB.");
  let incoming:unknown;
  try{incoming=JSON.parse(raw);}catch{return fail("Choose a JSON review file.");}
  const {plan,source}=z.object({plan:choice,source:label}).parse(incoming);
  if(source!==await releaseId(a.book))fail("Open the original system version before reviewing this plan.");
  const report=evaluate(a,plan),file=await packet(a,report);
  // Reject deep objects before canonicalizing untrusted JSON.
  let layer=[incoming];
  for(let n=0;layer.length;n++){
    if(n>9)fail("Invalid sensor review.");
    const next:unknown[]=[];
    for(const v of layer)if(v&&typeof v==="object")for(const field of Object.values(v))next.push(field);
    layer=next;
  }
  if(canonicalJson(file)!==canonicalJson(incoming))fail("The sensor review no longer matches. Check the plan again.");
  return {report,file};
}

export function lines(log:Reading[]){
  return log.map(({event,values},i)=>JSON.stringify({step:i+1,event,values})+"\n").join("");
}

export type Replay={memory:number[];failed?:number};
export function follow(d:Controller,log:Reading[]):Replay{
  const memory=[0];
  const indexes=new Map<number,Map<string,number>>();
  for(const [i,r] of log.entries()){
    const at=memory[memory.length-1];
    let lookup=indexes.get(at);
    if(!lookup){
      lookup=new Map(d.memory[at].on.map(b=>[JSON.stringify([b.reading.event,b.reading.values]),b.to]));
      indexes.set(at,lookup);
    }
    const next=lookup.get(JSON.stringify([r.event,r.values]));
    if(next===undefined)return {memory,failed:i};
    memory.push(next);
  }
  return {memory};
}
