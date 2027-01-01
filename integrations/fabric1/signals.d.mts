export type Job={
  project:string;expected:string;role:"Collector"|"Controller";tasks:string[];batch:string;
  parallel?:number;leaseSeconds?:number;budgetMicros:number;
};
type Shared={ticket:string;path:string;unit:string;timeUnit:string;hold:number;expected:string};
export type Question=Shared&({kind:"collect";lo:number;hi:number;error:number;issuedAt:number;freshMs:number}|
  {kind:"confirm";key:string;exact:string;posts:{path:string;index:number;validThrough:number}[]});
export type Evidence={costMicros:number}&({unavailable:true}|{evidence:string;unit:string;value:number;atMs:number}|
  {evidence:string;key:string;exact:string});
export type WorkSession={
  tools():Promise<unknown[]>;
  call(name:string,input:Record<string,unknown>):Promise<unknown>;
};
type JobRow={taskId:string;state:"unstarted"|"unavailable"|"recorded"|"check";costMicros?:number;attempt?:number;limitMicros?:number};
export function runSignalJobs(session:WorkSession,input:Job,
  adapter:(request:Question,task:{taskId:string;attempt:number;limitMicros:number;expires:number;signal?:AbortSignal})=>Promise<Evidence>,
  options?:{now?:()=>number;signal?:AbortSignal}):Promise<{
    format:string;status:string;reason?:string;calls:number;committedMicros?:number;unresolvedMicros?:number;
    rows?:JobRow[];external_action_authorized:false;
  }>;
