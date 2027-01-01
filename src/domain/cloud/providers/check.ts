import {z} from "zod";
import type {AccessIssue,Block} from "./access";
import type {Plan,Task} from "../plan";
import type {Project} from "../runtime";

// This is a product connection requirement, never a worker credential.
// Only an authenticated server hop may contribute an observation to a project.
export const toolkit=z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const MAX_AGE=5_000;
export const supportedTools=z.array(toolkit).max(128);
const BACKOFF_MS=30_000;
export function offerAfter(receipt?:ProviderReceipt){
  return receipt?.stage==="claim"&&receipt.status!=="available"?receipt.at+BACKOFF_MS:0;
}
export const conditions=["available","unavailable","unconfigured","unknown","stale"] as const;
export type Condition=typeof conditions[number];
export type Stage="claim"|"begin"|"renew";
export type Observation={
  workspace:string;
  version:string;
  org?:string;
  at:number;
  result:"checked"|"unconfigured"|"unknown";
  usable:string[];
  block?:Block;
  reasons?:Record<string,AccessIssue>;
};
export type Requirement=Pick<Observation,"version"> & {tools:string[]};
export type ProviderReceipt={toolkit:string;status:Condition;at:number;stage:Stage};
export type ReadProviders=(workspace:string,req:Requirement)=>Promise<Observation>;
export class CheckRequired extends Error {
  constructor(readonly requirement:Requirement){super("A current workspace connection check is required.");}
}
export function requirements(plan:Plan,version:string):Requirement {
  return {version,tools:[...new Set(plan.tasks.flatMap(t=>t.toolkit?[t.toolkit]:[]))].sort()};
}
export function status(sample:Observation|undefined,tool:string,version:string,at:number):Condition {
  if(!sample)return "unconfigured";
  if(sample.version!==version||!Number.isSafeInteger(sample.at)||sample.at>at||sample.at<at-MAX_AGE)return "stale";
  if(sample.result!=="checked")return sample.result;
  return sample.usable.includes(tool)?"available":"unavailable";
}
export type Check={probe?:boolean;sample?:Observation};
export function check(task:Task,p:Project,plan:Plan,at:number,stage:Stage,req?:Check):ProviderReceipt|undefined {
  if(!task.toolkit)return;
  if(req?.probe&&!req.sample)throw new CheckRequired(requirements(plan,p.version));
  const result=status(req?.sample,task.toolkit,p.version,at);
  return {toolkit:task.toolkit,status:result,at:result==="stale"?at:req?.sample?.at??at,stage};
}
export function requiresBegin(task:Task) {
  return !!task.toolkit&&task.effect==="external";
}
export function unchecked(req:Requirement,workspace:string,at:number,result:"unknown"|"unconfigured"="unknown"):Observation{
  return {workspace,version:req.version,at,result,usable:[]};
}
