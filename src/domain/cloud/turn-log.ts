import {agreementFor,restrictChoice} from "./coordinated/blocks";
import {ticketFor} from "./measurement";
import {retentionReceipt} from "./turn-decision";
import {turnAt,turnOwner,turnSequence} from "./turns";
import type {Plan,Task} from "./plan";
import type {Project} from "./runtime";

/** Reconstruct eligibility using only the prefix that existed before
 * each decision. No evidence from unobserved branches is invented. */
export function turnLog(plan:Plan,task:Task,p?:Project) {
  const run=turnSequence(plan,task);
  if(!run)return;
  const {table,tasks,review,output}=run;
  const path:number[]=[];
  const rows=tasks.map((task,i)=>{
    const {id,role}=task;
    const w=p?.work[id],entry=w?.turn;
    const available=path.length===i ? restrictChoice(plan,p,task,turnAt(table,path)):undefined;
    const option=available?.choices.find(c=>c.lane===entry?.lane);
    if(entry){
      if(!option)throw new Error("This receipt does not match the pinned table.");
      path.push(entry.lane);
    }
    return {task:id,turn:i+1,owner:turnOwner(table,i+1),role,at:table.start+i*table.cadence,
      ...(available?{before:available.kept,choices:available.choices.map(t=>[t.lane,t.kept] as const)}:{}),
      ...(w?{phase:w.phase,attempt:w.attempt,costMicros:w.charged}:{}),
      ...(entry&&option?{lane:entry.lane,stream:option.source,batch:option.batch,kept:option.kept,evidence:entry.evidence}:{})};
  });
  const waitingFor=p&&path.length===table.slots?
    agreementFor(plan,tasks[0].id)?.g.moves.filter(m=>!p.work[m.id].turn).length:undefined;
  const order=path.slice(table.fixed.length).reduceRight((n,v)=>n*table.lanes.length+v,0);
  return {entry:tasks[0].id,sequence:path.map(i=>"ABCD"[i]).join(""),recorded:path.length,slots:table.slots,
    remaining:rows[path.length-1]?.kept??rows[0].before??turnAt(table,[]).kept,unit:table.unit,streams:table.lanes,rows,
    ...(path.length===table.slots?{order}:{}),
    ...(waitingFor?{waitingFor}:{}),
    review:review.id,output:output.id,released:p?.work[output.id].phase==="done",
    ...(p?{reviewState:p.work[review.id].phase,outputState:p.work[output.id].phase}:{})};
}

export async function checkDecisions(p:Project,log:NonNullable<ReturnType<typeof turnLog>>){
  const flagged=log.rows.filter(r=>r.evidence?.startsWith("retain."));
  const failures:number[]=[];
  for(const row of flagged){
    const ticket=ticketFor(p.id,row.task,row.attempt!);
    const record=await retentionReceipt(ticket,log.sequence.slice(0,row.turn-1),row.choices!);
    if(row.owner!=="dispatcher"||row.evidence!==record.evidence||row.lane!==record.lane)
      failures.push(row.turn);
  }
  return {checked:flagged.length,failures};
}

export function turnPage(p:Project,plan:Plan,task:Task,offset=0,limit=4) {
  const record=turnLog(plan,task,p);
  if(!record)return;
  const {rows,...other}=record;
  const end=offset+limit;
  return {project:p.id,rev:p.rev,version:p.version,...other,items:rows.slice(offset,end),...(end<rows.length?{next:end}:{})};
}
