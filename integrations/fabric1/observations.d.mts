import type {WorkSession} from "./signals.mjs";
export const observerContract:string;
export type Subject={
  version:string;project:string;expected:string;review:string;task:string;attempt:number;
  path:string;unit:string;clock:{origin:number;dt:number;unit:string};round:number;seat:number;
};
export type Order={
  format:"fabric1.observation-order.v1";subject:Subject;issuedAt:number;before:number;
  environment:"workspace"|"sample";cap:number;external_action_authorized:false;
};
export type ObservationOrder={order:Order;reference:string};
export type JobRecord={
  format:"fabric1.observed-job.v1";subject:Subject;evidence:string;issued:number;arrived:number;value:number;
};
export type ObservationReceipt={
  format:"fabric1.observation-receipt.v1";reference:string;environment:Order["environment"];
  status:"recorded"|"stopped"|"unavailable"|"held"|"check";reason?:string;evidence?:string;
  calls:number;unresolvedMicros:number;committedMicros:number;external_action_authorized:false;
};
export function validReceipt(r:unknown):r is ObservationReceipt;
export function matchObservation(file:unknown,receipt:unknown,record?:unknown):Promise<ObservationReceipt>;
export type Options={now?:()=>number;signal?:AbortSignal;costMicros?:number};
export function validLookup(x:unknown):x is Subject;
export function sealObservation(order:Order):Promise<ObservationOrder>;
export function openObservation(file:unknown):Promise<ObservationOrder>;
export function acceptsRecord(subject:Subject,x:unknown):x is JobRecord;
export function recordDigest(subject:Subject,x:unknown):Promise<string>;
export function runObservation(session:WorkSession,file:unknown,record:unknown,options?:Options):Promise<ObservationReceipt>;
export function practiceObservation(schema:object,apply:(args:Record<string,unknown>)=>Promise<unknown>,file:unknown,record:unknown,options?:Options):Promise<ObservationReceipt>;
