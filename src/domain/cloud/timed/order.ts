import {attemptsFor,type Plan,type Task} from "../plan";
import {isReady,advanceClock,commandSchema,type Project} from "../runtime";
import {applyCommand} from "../transaction";
import {response} from "../records";
import {timedRequest,type Observation} from "./events";
import {checkedJson} from "../checked-json";
import schema from "../signals/claim-schema.json";
import {practiceObservation,sealObservation,openObservation,recordDigest,matchObservation,type Order,type JobRecord} from "../../../../integrations/fabric1/observations.mjs";

// Deliberately exclude the predicted job times and expected setting.
// An independent observer identifies the record without seeing the answer.
export function observationOrder(p:Project,plan:Plan,t:Task,now:number,minutes:number,sample:boolean):Order{
  const item=p.work[t.id];
  if(p.state!=="running"||taskById(plan,t.id)!==t||t.timed?.kind!=="observe"||!item||
    item.phase!=="pending"||!isReady(p,t)||item.attempt>=attemptsFor(t,plan.policy))
    throw Error("Select an available handoff observer.");
  if(!Number.isInteger(minutes)||minutes<1||minutes>15)throw Error("Choose a validity period of 1 to 15 minutes.");
  const before=Math.min(now+minutes*60000,p.createdAt+plan.policy.deadlineMs);
  if(before-now<20000)throw Error("Allow at least 20 seconds before the project deadline.");
  const {version,review,expected,round,seat,path,unit,clock}=timedRequest(plan,p,t)!;
  return {
    format:"fabric1.observation-order.v1",environment:sample?"sample":"workspace",issuedAt:now,before,
    subject:{project:p.id,version,review,task:t.id,attempt:item.attempt+1,expected,round,seat,path,unit,clock},
    cap:t.costMicros,external_action_authorized:false
  };
}
function taskById(plan:Plan,id:string){return plan.tasks.find(row=>row.id===id);}

export const drills=["Valid record","Different setting","Late completion","Lost reply","Unknown receipt","Stale lease"] as const;
export type Drill=typeof drills[number];

// Always create a new project copy. A connected workspace can rehearse a
// sample locally without supplying a transport, token, actor or live callback.
export async function rehearseOrder(p:Project,plan:Plan,order:Order,scenario:Drill){
  const {subject,issuedAt}=order;
  const task=taskById(plan,subject.task);
  if(!task)throw Error("Choose a job in this project.");
  const shadow=structuredClone(p);
  const file=await sealObservation({...order,environment:"sample"});
  const q=timedRequest(plan,shadow,task);
  if(!q)throw Error("Choose an observation.");
  const record:JobRecord={format:"fabric1.observed-job.v1",subject,evidence:"exercise-"+task.id+"-"+subject.attempt,
    issued:q.issued,arrived:scenario==="Late completion"?q.latest+1:q.earliest,
    value:scenario==="Different setting"?(q.value===0?1:0):q.value};
  const replies=new Map<string,object>();
  const actor={id:"local-observer-"+task.id,type:"agent" as const};
  let at=issuedAt,drops=0;
  const report=await practiceObservation(schema,async args=>{
    const {project,key,...cmd}=args;
    if(shadow.id!==project||typeof key!=="string")throw Error("wrong_project");
    if(!replies.has(key)){
      const c={plan,actor,at};
      const event=applyCommand(shadow,commandSchema.parse(cmd),c,advanceClock(shadow,c));
      replies.set(key,{structuredContent:response(shadow,plan,event,at)});
    }
    if(cmd.op==="claim"&&scenario==="Stale lease")at+=125000;
    if(cmd.op==="report"&&(scenario==="Unknown receipt"||scenario==="Lost reply"&&drops++===0))
      throw new TypeError("dropped");
    return replies.get(key);
  },file,record,{now:()=>at,costMicros:Math.min(1000,order.cap)});
  return {report,file,record,project:shadow.state,phase:shadow.work[task.id].phase,spent:shadow.work[task.id].charged};
}

// The service owns task state. A matching digest proves correspondence
// to the displayed record, not authorship, source quality or approval.
export async function compareObservation(p:Project,plan:Plan,t:Task,sample:boolean,
  envelope:unknown,receipt:unknown,record?:unknown){
  const file=await openObservation(envelope);
  const {order}=file;
  const s=order.subject,w=p.work[t.id];
  if((order.environment==="sample")!==sample||s.project!==p.id||s.version!==p.version||!w||
    s.task!==t.id||taskById(plan,t.id)!==t||t.timed?.kind!=="observe"||order.cap!==t.costMicros)
    throw Error("wrong_job");
  const current=w.attempt;
  if(s.attempt!==current&&!(w.phase==="pending"&&s.attempt===current+1))
    throw Error("wrong_attempt");
  const q=timedRequest(plan,p,t);
  if(!q||q.review!==s.review||q.expected!==s.expected||q.path!==s.path||q.unit!==s.unit||q.round!==s.round||
    q.seat!==s.seat||q.clock.unit!==s.clock.unit||q.clock.dt!==s.clock.dt||q.clock.origin!==s.clock.origin)
    throw Error("wrong_subject");
  const report=await matchObservation(file,receipt,record);
  const claimed=report.status==="recorded"||report.status==="stopped";
  const seen=!!w.evidence&&!!w.result&&current===s.attempt&&["failed","done"].includes(w.phase);
  let matched=false;
  if(seen&&report.evidence){
    const r=checkedJson(w.result!,true) as Observation|undefined;
    if(!r||r.ticket!==q.ticket||r.unit!==q.unit||r.evidence!==w.evidence)throw Error("wrong_ticket");
    const {issued,arrived,value,evidence}=r;
    const digest=await recordDigest(s,{format:"fabric1.observed-job.v1",subject:s,evidence,issued,arrived,value});
    if(report.evidence!==digest)throw Error("record_conflict");
    if(claimed&&((w.phase==="done")!==(report.status==="recorded")||w.charged<report.committedMicros||
      current===1&&w.charged!==report.committedMicros))throw Error("status_conflict");
    matched=true;
  }
  return {report,matched,attached:record!==undefined,seen,phase:w.phase,spent:w.charged};
}
