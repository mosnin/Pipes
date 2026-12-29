import {prettyUnit} from "@/domain/studio/evaluate";
import type {Candidate,Status} from "@/domain/studio/wiring/study";
import type {Port,Request} from "@/domain/studio/wiring/compile";
import {reading} from "../context";

export const label:Record<Status,string>={pass:"Pass",miss:"Miss",invalid:"Invalid",unchecked:"No checks"};
export const tone=(s:Status)=>s==="pass"?"good":s==="unchecked"?undefined:"warn";
export const count=(n:number)=>n.toLocaleString("en-US");
export const rank=(c:Candidate)=>c.rank<0?"Original":"#"+count(c.rank);
export const unit=(p:Port)=>prettyUnit(p.unit)||"1";
export function score(c:Candidate){
  return c.objective===undefined?"–":reading(c.objective,c.runs[0]?.normal.unit);
}
export function load(q:Request,j:number){
  if(!j)return "Nominal";
  const entries=Object.entries(q.loads[j-1]);
  return entries.length===1?entries[0].join(" = "):"Load "+j+" · "+entries.length+" changes";
}
export function pins(q:Request,c:Candidate,targets:number[]):Request{
  const lock:Request["lock"]=q.lock.filter(([i])=>!targets.includes(i));
  for(const i of targets)lock.push([i,c.assignment[i]]);
  return {...q,lock,start:undefined};
}
export type Modify=(q:Request)=>void;
export type Pair=[number,number];
