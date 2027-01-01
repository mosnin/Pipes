import { z } from "zod";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { compare, changeSpec, prepare, sourceId, type Quote } from "../contributions/model";
import { members } from "../contributions/orders";
import { campusChanges } from "../examples/changeover";
import { search, trial, type Fact, type Schedule } from "./solver";
import { compile, policy, type Policy } from "./waves";

const input=z.strictObject({spec:changeSpec,rule:policy});
export type Request=z.input<typeof input>;
export type Normal=z.output<typeof input>;
export const campusRequest:Request={spec:campusChanges,rule:{bound:0,agents:4}};
export const version="fabric1.transition.v1";
export function design(a:Assembly,request:unknown) {
  const parsed=input.safeParse(request);
  if(!parsed.success)fail("Choose a measurement, changed settings, a bound and valid round rules.");
  const {spec,rule}=parsed.data;
  const study=prepare(a,spec);
  const g=compile(study.plan,rule);
  return {study,g,request:parsed.data};
}
export type Prepared=ReturnType<typeof design>;
export type Result={
  quote:Quote; rule:Policy; unit:string; facts:Fact[]; schedule:Schedule;
  counts:{failed:number;unresolved:number;checked:number};
};
export type Packet={
  format:typeof version;source:string;request:string;report:Result;digest:string;external_action_authorized:false;
};

function evaluate(a:Assembly,d:Prepared,index:number):{fact:Fact;unit?:string} {
  try {
    const {row,unit}=compare(a,d.study,index);
    const {flags,value,coarse,drift,sequence}=row;
    const obs={value,coarse,drift};
    if(!sequence)return {unit,fact:{kind:"unresolved",reason:"sequence",...obs}};
    if(drift>d.request.spec.tolerance)return {unit,fact:{kind:"unresolved",reason:"drift",...obs}};
    const reason=flags.negative?"negative":flags.capacity?"capacity":flags.criteria?"criteria":flags.missed?"event":undefined;
    if(reason)return {unit,fact:{kind:"failed",reason,...obs}};
    return {unit,fact:{kind:"measured",...obs}};
  } catch {return {fact:{kind:"unresolved",reason:"simulation"}};}
}

// A case is a fresh simulation from the same initial conditions. The job
// settings model a configuration. No numerical state is silently passed
// from one case to the next.
export function* schedule(a:Assembly,d:Prepared):Generator<number,Result> {
  const {quote}=d.study;
  if(!quote.runnable)fail("Shorten the clock or split the proposal to fit the simulation budget.");
  const facts:Fact[]=[];
  let unit="";
  for(let index=0;index<quote.cases;index++){
    const sample=evaluate(a,d,index);
    facts.push(sample.fact);
    unit=sample.unit??unit;
    yield index+1;
  }
  return {quote,rule:d.request.rule,unit,facts,schedule:search(d.g,facts),
    counts:{checked:facts.length,failed:facts.filter(t=>t.kind==="failed").length,
      unresolved:facts.filter(t=>t.kind==="unresolved").length}};
}
export function solve(a:Assembly,d:Prepared):Result {
  const task=schedule(a,d);
  let step=task.next();
  while(!step.done)step=task.next();
  return step.value;
}
export async function reference(a:Assembly,d:Prepared) {
  const source=await sourceId(a);
  const request="ftq_"+await sha256Hex(canonicalJson({version,source,settings:d.request}));
  return {source,request};
}
export async function packet(a:Assembly,d:Prepared,report:Result):Promise<Packet>{
  const ref=await reference(a,d);
  const digest="ftr_"+await sha256Hex(canonicalJson({version,...ref,report}));
  return {format:version,...ref,digest,report,external_action_authorized:false};
}

export function proposedChanges(d:Prepared,at:number) {
  if(!Number.isSafeInteger(at)||at<0||at>=d.study.quote.cases)fail("Select a case from this report.");
  return Object.fromEntries(members(d.study.plan,at).map(p=>[p,d.request.spec.changes[p]]));
}

export function tryRound(d:Prepared,result:Result,at:number,paths:string[]) {
  const n=result.schedule.reach[at];
  if(!Number.isInteger(n)||n<0||n>=result.schedule.limit)fail("Select a reachable start with at least one round left.");
  return trial(d.g,result.facts,at,paths);
}
