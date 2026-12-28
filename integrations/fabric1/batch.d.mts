import type {CallStudy,StudyRequest,StudyMethod,StudyResult,Outcome} from "./study.mjs";
import type {Triple} from "@/domain/cloud/stress/geometry";

export type StudyItem = {id:string;source:StudyRequest["source"];options?:StudyRequest["options"]};
export type Batch = {format:"fabric1.study-batch.v1";items:StudyItem[];mix:Triple;shift:number;comparisons?:number};
export type BatchPlan = {error?:string;at?:number;items:{id:string;maximum:number;mode:string}[];
  comparisons?:number;maximum:number;methods:StudyMethod[]};
export type BatchStep = {
  id:string;index:number;stage:"start"|"call"|"record"|"finish";calls:number;reserved:number;budget:number;
  method?:StudyMethod;step?:number;checkpoint?:StudyRequest;status?:Outcome;result?:StudyResult;
};
export type BatchRow = {id:string;status:Outcome|"pending";result?:StudyResult};
export type BatchResult = {
  format:"fabric1.study-batch-result.v1";status:"invalid"|"paused"|"stopped"|"limited"|"complete";
  calls:number;rows:BatchRow[];id?:string;mix?:Triple;shift?:number;comparisons?:number;maximum?:number;
  at?:number;budget?:number;parallel?:number;peak?:number;reason?:string;retryAfterSeconds?:number;
  counts?:Record<string,number>;losses?:number;
  weakest?:{id:string;report:string;path:number;target:number;bound:number;margin:number};
};
export function planBatch(request:unknown,draft?:boolean):BatchPlan;
export function requestFor(request:Batch,index:number):StudyRequest;
export function validBounds(budget:unknown,parallel:unknown):boolean;
export function batchId(request:Batch):Promise<string>;
export function remainingBatch(batch:Batch,result:BatchResult):Promise<Batch|undefined>;
export function runBatch(input:unknown,send:CallStudy,options:{
  budget:number;parallel?:number;draft?:boolean;capture?:boolean;signal?:AbortSignal;onEvent?:(event:BatchStep)=>void
}):Promise<BatchResult>;
