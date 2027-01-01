import { simulator, type Scenario, type ScheduleObserver, type Settings, type Trial } from "../evaluation";
import { invalid, type Plan } from "../plan";
import { pathsOf } from "../paths";
import { instanceOf } from "../hierarchy";
import type { Version } from "../records";
import type { Workload } from "./trials";

type End = Parameters<ScheduleObserver["end"]>[1] | "budget" | "stopped";
type Interval = {task:string;attempt:number;ready:number;start:number;scheduled:number;state:End};
type PathSet=ReturnType<typeof pathsOf>;

/** Listen to the actual scheduler. Keep in-flight attempts clipped to
 * the terminal event, including those still running on other lanes. */
export function timeline(plan:Plan,policy:Settings,input:Scenario,path:number,paths:PathSet=pathsOf(plan)){
  if(!Number.isInteger(path)||path<1||path>paths.length) invalid("Choose a path from this system.");
  const events:Interval[]=[];
  const queued=new Map<string,number>();
  const running=new Map<string,Interval>();
  const log:ScheduleObserver={
    ready:(id,time)=>{queued.set(id,time);},
    start(task,attempt,start,scheduled){
      const row:Interval={task,attempt,ready:queued.get(task)??0,start,scheduled,state:"stopped"};
      events.push(row);
      running.set(task,row);
    },
    end(task,state){running.get(task)!.state=state;running.delete(task);},
    refused(task,attempt,time){
      events.push({task,attempt,ready:queued.get(task)??0,start:time,scheduled:time,state:"budget"});
    }
  };
  const result=simulator(plan,paths,log)(policy,input,path-1);
  return {result,rows:events.map(row=>({...row,end:Math.min(row.scheduled,result.elapsedMs)}))};
}

export type Walk=ReturnType<typeof timeline>;
export type Factor="durationMs"|"failureRate"|"costMicros";
const attribute=(reason:Trial["reason"]):Factor=>reason==="budget"?"costMicros":reason==="failure"?"failureRate":"durationMs";
export function improveOne(plan:Plan,task:string,field:Factor){
  return {...plan,tasks:plan.tasks.map(t=>{
    if(t.id!==task)return t;
    // Hold scheduling ranks constant. Estimate a change to service,
    // not a coincident change to the dispatch queue.
    const before=t[field];
    const value=field==="failureRate"?before*.8:Math.max(field==="durationMs"?1:0,Math.round(before*.8));
    return {...t,[field]:value,priorityMs:t.priorityMs??t.durationMs};
  })};
}

/** Local, one-factor counterfactuals on the recorded draw. They are
 * explanations, not evidence for accepting a change to the system. */
export function explain(source:Pick<Version,"id"|"plan"|"hierarchy">,study:Workload,path:number,profile:Scenario["profile"]){
  const {plan}=source;
  const row=study.paths[path-1]?.cells.find(c=>c.profile===profile);
  if(source.id!==study.source||!row?.incident)invalid("Select a path and condition with a retained failure.");
  const input={seed:row.incident.seed,profile};
  const paths=pathsOf(plan);
  const walk=timeline(plan,study.proposed,input,path,paths);
  const {result}=walk;
  const original=row.incident.proposed;
  if(result.elapsedMs!==original.elapsedMs||result.reason!==original.reason||
    result.task!==original.task||result.costMicros!==original.costMicros)
    invalid("The saved case could not be reproduced with this scheduler.");
  const field=attribute(result.reason);
  const seen=new Set(walk.rows.map(r=>r.task));
  const probes=plan.tasks.flatMap(t=>{
    if(!seen.has(t.id)||t.kind==="merge"||t.kind==="rule")return [];
    const next=improveOne(plan,t.id,field);
    const before=t[field],after=next.tasks.find(n=>n.id===t.id)![field];
    if(before===after)return [];
    const run=simulator(next,paths)(study.proposed,input,path-1);
    const place=instanceOf(source.hierarchy,t.id);
    return [{task:t.id,...(place?{instance:place.path}:{}),before,after,
      reason:run.reason,elapsedMs:run.elapsedMs,costMicros:run.costMicros}];
  });
  const successes=probes.filter(p=>p.reason==="passed")
    .sort((a,b)=>a.elapsedMs-b.elapsedMs||a.costMicros-b.costMicros);
  return {path,profile,field,walk,probes,successes,current:row.incident.current};
}

export type Explanation=ReturnType<typeof explain>;

/** Keep trace reads bounded even for long chains with votes and retries. */
export function caseSummary(v:Version,data:Explanation,offset?:number){
  const {walk,field,current,path,profile,successes,probes}=data;
  const limit=20;
  const summary={path,profile,result:walk.result,current,steps:walk.rows.length,
    probes:{field,factor:.8,fixedQueueWeights:true,tested:probes.length,passed:successes.length,
      examples:successes.slice(0,3),scope:"One simulated case. Test any change on fresh data."}};
  if(offset===undefined)return summary;
  if(offset>=walk.rows.length)invalid("Choose a trace offset inside the case.");
  const page=walk.rows.slice(offset,offset+limit);
  return {...summary,offset,...(offset+limit<walk.rows.length?{next:offset+limit}:{}),
    columns:["task","attempt","readyMs","startMs","endMs","scheduledMs","state","instance"],
    trace:page.map(t=>[t.task,t.attempt,t.ready,t.start,t.end,t.scheduled,t.state,instanceOf(v.hierarchy,t.task)?.path??null])};
}
