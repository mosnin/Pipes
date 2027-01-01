import type {BatchResult} from "./batch.mjs";
import type {StudyResult,Finding} from "./study.mjs";
export type Counts={original:number;policies:number[][];rows:number[][][]};
export type NumericStudy=Counts & {target:number;trials:number;verdict:string;current:number[];proposed:number[]};
export type ScheduleMetrics={
  format:"fabric1.schedule-metrics.v1";batch:number;mix:number[];shift:number;comparisons:number;
  budget:number;parallel:number;peak:number;calls:number;
  rows:{outcome:string;steps:number[][];readings:NumericStudy[]}[];
};
export function countsFor(raw:unknown,study:Finding,range:{mix:Triple;shift:number;comparisons?:number}):Counts;
export function schedulingMetrics(result:BatchResult|StudyResult):ScheduleMetrics;
import type {Triple} from "@/domain/cloud/stress/geometry";
export function simultaneousLower(n:number,k:number,cells:number,comparisons?:number):number;
export function adverse(center:Triple,rates:Triple,shift:number):{weights:Triple;rate:number;moved:number};
export function tolerance(center:Triple,rates:Triple,target:number):number|null;
