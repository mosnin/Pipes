import type {Counts} from "./metrics.mjs";
import type { CompositionInput } from "@/domain/cloud/hierarchy";
import type { Goal } from "@/domain/cloud/synthesis";
import type { Triple } from "@/domain/cloud/stress/geometry";
import type { Assessment } from "@/domain/cloud/stress/assess";
import type { Objective } from "@/domain/cloud/evaluation";

export type StudyMethod = "get_evaluation" | "evaluate_system" | "design_system" | "draft_system" | "refine_system";
export type NewDesign = Omit<Goal,"workflows"|"seed"|"trials"|"objective">;
export type Options = {trials:number; seed:number; objective:Objective};
type Assignment = {format:"fabric1.study.v1"; mix:Triple; shift:number; comparisons?:number};
type Origin = {version:string;report:string;expected:string};
type Source = {source:{version:string;report:string;expected?:string;target?:number;schedule?:Options;from?:Origin};options?:never} |
  {source:{design:NewDesign}|{assembly:CompositionInput}|{version:string;target?:number};options:Options};
export type StudyRequest = Assignment & Source;
type Boundary = {path:number; bound:number; mix:Triple; limit:number|null};
export type Finding = {
  counts?:Counts;
  version:string; report:string; expected:string; verdict:Assessment["verdict"]; paths:number; target:number;
  trials:number; versionState:"draft"|"testing"|"published"|"retired"; schedule:Options; current:Boundary; proposed:Boundary; gains:number; losses:number;
};
export type StudyStep = {tool:StudyMethod;ok:boolean;elapsedMs?:number};
export type Outcome = "invalid"|"stopped"|"paused"|"held"|"proposal"|"current"|"confirmed";
export type StudyResult = {
  format:"fabric1.study-result.v1"; status:Outcome; reason?:string; steps:StudyStep[];
  mix?:Triple;shift?:number;comparisons?:number; warningCount?:number; initial?:Finding; confirmation?:Finding;
  record?:StudyRequest; resume?:StudyRequest; retryAfterSeconds?:number;
};
export type CallStudy = (name:StudyMethod,args:Record<string,unknown>)=>Promise<unknown>;
export function planStudy(input:unknown,draft?:boolean):{
  mode?:"design"|"version"|"assembly"|"report"; maximum:number; calls:StudyMethod[]; error?:string
};
export function toolOutput(response:unknown):Record<string,unknown>;
export function runStudy(request:unknown,send:CallStudy,options?:{
  draft?:boolean; capture?:boolean; stopAfter?:number; signal?:AbortSignal; onCheckpoint?:(request:StudyRequest,step:number)=>void
}):Promise<StudyResult>;
