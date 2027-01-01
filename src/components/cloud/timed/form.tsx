"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { Plan,Task } from "@/domain/cloud/plan";
import type { Command,Project } from "@/domain/cloud/runtime";
import { timedRequest,reviewRequest,type Observation } from "@/domain/cloud/timed/events";
import { groupFor } from "@/domain/cloud/timed/protocol";
import { checkedJson } from "@/domain/cloud/rule";
import { useCloud } from "../data";
import { Action,InputGroup } from "../ui";
import { limits,reading } from "./timeline";

type Props={plan:Plan;task:Task;project:Project};
type Form=Props&{act:(cmd:Command)=>Promise<void>;busy:boolean;running:boolean};
const interval=(lo:number,hi:number)=>lo===hi?String(lo):lo+"–"+hi;
const value=(s:string)=>s.trim()?checkedJson(s,true):undefined;
const valid=(s:string)=>typeof value(s)==="number";
const tick=(s:string)=>valid(s)&&Number.isSafeInteger(Number(s))&&Number(s)>=0&&Number(s)<=1500000;
const record=(p:Project,t:Task)=>{
  const item=p.work[t.id];
  return item.evidence&&item.result?JSON.parse(item.result) as Observation:undefined;
};

export function TimedDetail({plan,project:p,task:t}:Props){
  const mark=t.timed;
  if(!mark)return null;
  const g=groupFor(plan,t),s=g.stages[mark.step],v=g.program;
  const active=mark.step===0||p.work[g.stages[mark.step-1].review.id].phase==="done";
  if(mark.kind==="observe"){
    const job=v.stages[mark.step].jobs.find(j=>j.index===mark.job)!;
    const q=active?timedRequest(plan,p,t):undefined;
    const obs=record(p,t);
    return <div className="th-detail" aria-label="Observation request">
      <div><strong>{job.path}</strong><span>Round {mark.step+1}</span></div>
      <div><span>Check for</span><strong>{reading(job.to,job.unit)}</strong></div>
      {q?<><div><span>Launch tick</span><strong>{q.issued}</strong></div>
        <div><span>Expected completion</span><strong>{interval(q.earliest,q.latest)}</strong></div></>:
        <span>An earlier review determines this launch tick.</span>}
      {obs&&<div className="th-row-evidence"><span>{reading(obs.value,obs.unit)}</span>
        <strong>{obs.issued} → {obs.arrived}</strong><small>{obs.evidence}</small></div>}
      <small>Report the original job record. This task cannot authorize a change.</small>
    </div>;
  }
  const q=s.members.every(m=>p.work[m.id].phase==="done")?reviewRequest(plan,p,t):undefined;
  const item=p.work[t.id],done=item.timedReview;
  return <div className="th-detail" aria-label="Review evidence">
    <div><strong>Round {mark.step+1}</strong><span>{s.members.length} {s.members.length===1?"observation":"observations"}</span></div>
    {s.members.map(m=>{
      const obs=record(p,m);
      return obs&&<div key={m.id} className="th-row-evidence">
        <span>{m.title} · {reading(obs.value,obs.unit)}</span>
        <strong>{obs.issued} → {obs.arrived}</strong><small>{obs.evidence}</small></div>;
    })}
    {q&&<>
      <div><span>Review tick</span><strong>{interval(q.earliest,q.latest)}</strong></div>
      <div><span>{q.bound.path}</span><strong>{limits(q.bound)}</strong></div>
      {q.handoff&&<div><span>{q.handoff.path} at handoff</span><strong>{limits(q.handoff)}</strong></div>}
      {q.next!==undefined&&<div><span>Next launch if approved</span><strong>Tick {q.next}</strong></div>}
    </>}
    {done&&<div className="th-row-evidence"><span>Reviewed at tick {done.checked}</span>
      <strong>{reading(done.reading,done.unit)}</strong><small>{done.evidence}</small>
      {done.handoff&&<small>Handoff · {reading(done.handoff.value,done.handoff.unit)}</small>}</div>}
    {item.phase==="rejected"&&<small>{item.result}</small>}
  </div>;
}

export function TimedForm({plan,task:t,project:p,act,busy,running}:Form){
  const {guest}=useCloud();
  const [first,issue]=useState(""),[last,complete]=useState("");
  const [reading,measure]=useState(""),[final,hand]=useState("");
  const [evidence,put]=useState(""),[amount,cost]=useState("0");
  const [reject,decline]=useState(false),[reason,note]=useState("");
  const o=timedRequest(plan,p,t);
  const q=reviewRequest(plan,p,t);
  if(!q&&!o)return null;
  const attempt=p.work[t.id].attempt;
  const paid=Number(amount)*1e6;
  const charged=Math.round(paid);
  const price=amount.trim()&&Number.isSafeInteger(charged)&&charged>=0&&charged<=t.costMicros&&Math.abs(paid-charged)<1e-7;
  const duplicate=Object.values(p.work).some(w=>w.evidence===evidence);
  const validRef=/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/.test(evidence)&&!duplicate;
  const validEntry=validRef&&valid(reading)&&tick(last)&&(o?tick(first):!q?.handoff||valid(final));
  const disabled=busy||(!!q&&!running)||!!o&&!price||(reject?!reason.trim():!validEntry);
  function submit(){
    if(disabled)return;
    const taskId=t.id;
    if(o){
      const data={ticket:o.ticket,unit:o.unit,issued:Number(first),arrived:Number(last),value:Number(reading),evidence};
      return act({op:"report",attempt,taskId,costMicros:charged,success:!reject,result:reject?reason:JSON.stringify(data)});
    }
    if(q){
      const data={checked:Number(last),reading:Number(reading),unit:q.bound.unit,evidence,
        ...(q.handoff&&{handoff:{value:Number(final),unit:q.handoff.unit}})};
      return act({op:"decide",taskId,approve:!reject,result:reject?reason:JSON.stringify(data)});
    }
  }
  function sample(){
    if(!guest)return;
    if(o){issue(String(o.issued));complete(String(o.earliest));measure(String(o.value));}
    if(q){
      complete(String(q.earliest));measure(String(q.bound.min??q.bound.max));
      if(q.handoff)hand(String(q.handoff.min??q.handoff.max));
    }
    put("example_"+t.id+"_"+attempt);
  }
  const field=(label:string,input:string,set:(v:string)=>void,whole=false)=>
    <InputGroup label={label}><Input density="compact" required aria-label={label} value={input}
      type="number" min={whole?0:undefined} step={whole?1:"any"} onChange={e=>set(e.target.value)}/></InputGroup>;
  return <form className="cloud-form th-fields" onSubmit={e=>{e.preventDefault();void submit();}}>
    {reject?<InputGroup label={q?"Reason for rejection":"Missing evidence"}>
      <Input density="compact" required aria-label="Reason" maxLength={320} value={reason} onChange={e=>note(e.target.value)}/>
    </InputGroup>:<>
      {guest&&<Action onClick={sample}>Fill example</Action>}
      {o&&field("Observed launch tick",first,issue,true)}
      {field(o?"Completion tick":"Review tick",last,complete,true)}
      {field(o?"Observed setting":"Measured reading",reading,measure)}
      {q?.handoff&&field("Handoff reading",final,hand)}
      <InputGroup label="Evidence reference" description={duplicate?"This reference has already been used.":"Use a unique record ID. Keep private details in the source."}>
        <Input aria-label="Evidence reference" required maxLength={120} density="compact" value={evidence} onChange={e=>put(e.target.value)}/>
      </InputGroup>
      <small>Report actual readings. A valid record outside the checked limits stops the project.</small>
    </>}
    {o&&<InputGroup label="Actual cost (USD)"><Input density="compact" required aria-label="Actual cost (USD)" type="number"
      min={0} step={.000001} max={t.costMicros/1e6} value={amount} onChange={e=>cost(e.target.value)}/></InputGroup>}
    <div className="cloud-actions">
      <Action primary type="submit" disabled={disabled}>{reject?(q?"Confirm rejection":"Report failure"):o?"Record observation":"Approve review"}</Action>
      <Action disabled={busy} onClick={()=>decline(!reject)}>{reject?"Back to record":o?"Record unavailable":"Reject review"}</Action>
    </div>
  </form>;
}
