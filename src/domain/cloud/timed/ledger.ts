import { reviewFormat,type History } from "@/domain/studio/arrival/advice";
import type { Entry } from "@/domain/studio/transitions/ledger";
import type { Plan } from "../plan";
import type { Project } from "../runtime";
import { conflict,groupFor } from "./protocol";
import { reviewRequest } from "./events";

function unit(plan:Plan,id:string){
  const t=plan.tasks.find(t=>t.id===id);
  if(!t?.timed)return conflict("Choose a handoff review or observation.");
  return groupFor(plan,t);
}

// Rebuild a portable history from completed, reviewed rounds. Keep actor
// ids, lease tickets, notes and record locators inside the workspace.
// The history can be replayed but cannot prove provenance.
export function historyFor(plan:Plan,p:Project,id:string):History {
  const g=unit(plan,id);
  if(p.state==="failed"||p.state==="canceled")conflict("A stopped handoff cannot become a continuation request.");
  const labels=new Map<string,string>();
  const label=(holder?:string)=>{
    if(!holder)return conflict("The observation has no recorded principal.");
    if(!labels.has(holder))labels.set(holder,"participant_"+(labels.size+1));
    return labels.get(holder)!;
  };
  const result:History={format:reviewFormat,digest:g.program.request.expected,policy:g.program.request.strategy,now:0,completed:[]};
  for(const [k,s] of g.stages.entries()){
    const item=p.work[s.review.id];
    if(item.phase!=="done")break;
    const r=item.timedReview;
    const q=reviewRequest(plan,p,s.review);
    if(!q||!r)return conflict("The review record is incomplete.");
    const receipts:Entry[]=g.program.stages[k].jobs.map(j=>({
      kind:"setting",receipt:"job_"+j.index,job:j.index,round:k+1,value:j.to,outcome:"confirmed",
      crew:s.members.filter(t=>t.timed.kind==="observe"&&t.timed.job===j.index).map(t=>label(p.work[t.id].holder))
    }));
    receipts.push({kind:"review",receipt:"review_"+k,round:k+1,reading:r.reading,reviewer:label(item.holder),accepted:true});
    const arrived=Object.fromEntries(q.readings.map(o=>[o.path,o.arrival]));
    result.completed.push({issued:q.launch,arrived,checked:r.checked,receipts});
    if(q.final&&r.handoff)result.handoff={...r.handoff};
    result.now=r.checked;
  }
  return result;
}

export function timedPage(plan:Plan,p:Project,id:string,offset=0,limit=6){
  const g=unit(plan,id);
  const work=g.stages.flatMap(({members,review})=>[...members,review]);
  const items=work.slice(offset,offset+Math.min(limit,12)).map(t=>{
    const item=p.work[t.id];
    const {step}=t.timed;
    const basic={task:t.id,round:step+1,phase:item.phase,attempt:item.attempt,costMicros:item.charged};
    if(t.timed.kind==="review")return {...basic,kind:"review",record:item.timedReview};
    const job=t.timed.job;
    const {path,unit}=g.program.stages[step].jobs.find(j=>j.index===job)!;
    const observed=item.evidence&&item.result?JSON.parse(item.result):undefined;
    return {...basic,kind:"observe",path,unit,seat:t.timed.seat+1,
      ...(observed&&{issued:observed.issued,arrived:observed.arrived,value:observed.value,evidence:item.evidence})};
  });
  const end=offset+items.length;
  const result={project:p.id,version:p.version,rev:p.rev,state:p.state,review:g.review.id,
    expected:g.program.request.expected,strategy:g.program.request.strategy,
    reviewed:g.stages.filter(s=>p.work[s.review.id].phase==="done").length,
    rounds:g.stages.length,total:work.length,items,...(end<work.length&&items.length?{next:end}:{}),external_action_authorized:false};
  if(JSON.stringify(result).length>16000)conflict("Use a smaller handoff page.");
  return result;
}
