"use client";

import {useEffect,useRef,useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import {instanceOf,type Hierarchy} from "@/domain/cloud/hierarchy";
import type {Plan,Task} from "@/domain/cloud/plan";
import type {Project,Command} from "@/domain/cloud/runtime";
import {groups,memberReview,type Group} from "@/domain/cloud/signals/protocol";
import {matchSnapshot,snapshot} from "@/domain/cloud/signals/file";
import {signalRequest,roundState} from "@/domain/cloud/signals/round";
import {Action,CloudLink,InputGroup,State,duration,time,short} from "./ui";
import {useCloud} from "./data";
import "./signal-round.css";
import {SignalPassPanel} from "./signal-pass";

type Props={plan:Plan;project?:Project;selected?:string;pick:(id:string)=>void;hierarchy?:Hierarchy;states?:Record<string,string>};
type StateRow=ReturnType<typeof roundState>;
const display=(value:string)=>{
  const [n,d="1"]=value.split("/");
  const decimal=Number(n)/Number(d);
  return value.includes("/")&&Number.isFinite(decimal)?Number(decimal.toPrecision(6))+" · "+value:value;
};
const clock=(ms:number)=>new Date(ms).toISOString().slice(11,19)+" UTC";
function Remaining({at}:{at:number}){
  const [now,tick]=useState<number>();
  useEffect(()=>{
    const read=()=>tick(Date.now());
    const id=window.setInterval(read,1000);
    const start=window.setTimeout(read,0);
    return ()=>{window.clearInterval(id);window.clearTimeout(start);};
  },[]);
  const seconds=now===undefined?undefined:Math.max(0,Math.ceil((at-now)/1000));
  return <time dateTime={new Date(at).toISOString()} title={time(at)}>
    {seconds===undefined?clock(at):seconds===0?"Window closed":Math.floor(seconds/60)+"m "+String(seconds%60).padStart(2,"0")+"s to review"}
  </time>;
}
async function exportRound(p:Project,state:StateRow){
  const report=await snapshot(p,state);
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  const a=document.createElement("a");
  a.href=url;
  a.download="signal-round.json";
  a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function Files({project,state}:{project:Project;state:StateRow}){
  const file=useRef<HTMLInputElement>(null);
  const [message,warn]=useState("");
  const [busy,setBusy]=useState(false);
  async function compare(f:File){
    if(f.size>512*1024)return warn("Use an export under 512 KiB.");
    setBusy(true);
    try{
      const check=await matchSnapshot(project,state,await f.text());
      warn(check==="matched"?"Export matches this revision.":check==="same-round"?"Round matches. The project revision is different.":
        check==="conflict"?"Conflicting receipts. Hold this round.":"Different record. Check the project and review.");
    }catch{warn("Could not check this export.");}finally{setBusy(false);}
  }
  return <>
    <Action onClick={()=>void exportRound(project,state).catch(()=>warn("Could not save this round."))}>Export round</Action>
    <input ref={file} hidden type="file" aria-label="Round file" accept=".json,application/json" onChange={e=>{
      const f=e.target.files?.[0];
      e.target.value="";
      if(f)void compare(f);
    }}/>
    <Action disabled={busy} onClick={()=>file.current?.click()}>Compare export</Action>
    {message&&<small role="status">{message}</small>}
  </>;
}
const pending=(g:Group,p?:Project)=>[...g.samples,...g.controls,g.review].find(t=>p?.work[t.id]?.phase!=="done")??g.review;

export function SignalLedger(props:Props){
  const {plan,project,selected,hierarchy,pick}=props;
  const all=groups(plan);
  const active=plan.tasks.find(t=>t.id===selected);
  const match=active&&memberReview(plan,active);
  const group=all.find(g=>g.review.id===match?.id)??all[0];
  if(!group)return null;
  return <section className="sr-ledger" aria-label="Signal rounds">
    {all.length>1&&<div className="sr-picker">
      <span>Round {all.indexOf(group)+1} of {all.length}</span>
      <Select aria-label="Signal round" size="sm" value={group.review.id}
        options={all.map((g,i)=>({value:g.review.id,label:(i+1)+" · "+(instanceOf(hierarchy,g.review.id)?.names.join(" / ")||g.review.id)}))}
        onValueChange={id=>pick(pending(all.find(g=>g.review.id===id)!,project).id)}/>
    </div>}
    <Ledger key={group.review.id} {...props} group={group}/>
  </section>;
}
function Ledger({group,plan,project,selected,pick,states}:Props&{group:Group}){
  const {review,samples,controls}=group;
  const {guest}=useCloud();
  const spec=review.signal;
  const state=project?roundState(plan,project,group):undefined;
  const [preview,test]=useState(spec.costs[0].key);
  const [worker,showWorker]=useState(false);
  const key=state?state.key:preview;
  const amount=spec.costs.find(q=>q.key===key)?.total;
  const phase=(task:Task)=>states?.[task.id]??project?.work[task.id]?.phase;
  const done=project&&["completed","canceled","failed"].includes(project.state);
  const status=state?.records==="conflict"?"Receipt conflict":state?.approved?"Reviewed":!project?"Design":done?"Stopped":state?.complete?"Review due":"Collecting";
  const row=(t:Task)=>({onClick:()=>pick(t.id),"aria-pressed":selected===t.id,"aria-label":t.title,"data-ready":phase(t)==="ready"});
  const index=(i:number)=>state?state.receipts[i].index:preview[i+1];
  return <>
    <div className="sr-heading">
      <div><strong>Decision window</strong><small>{status} · {spec.horizon} {spec.unit} including {spec.request.hold} {spec.unit} hold</small></div>
      <div className="cloud-actions">
        {state?.validThrough&&!state.approved&&!done&&<Remaining at={state.validThrough}/>}
        <CloudLink className="ref" href={"/studio?id="+spec.request.source+"&view=signals&inspect="+spec.request.inspect}>Source {short(spec.request.source)}</CloudLink>
        {project&&<Action aria-expanded={worker} onClick={()=>showWorker(!worker)}>{worker?"Close pass":"Worker pass"}</Action>}
        {project&&state&&<Files key={review.id+":"+project.rev} {...{project,state}}/>}
      </div>
    </div>
    <div className="sr-totals">
      <div><small>{project?"Modeled cost":"Scenario cost"}</small><strong>{amount===undefined?"Waiting":display(amount)}</strong></div>
      <div><small>Worst case</small><strong>{display(spec.worst)}</strong></div>
      <div><small>Signal fees included</small><strong>{display(spec.fee)}</strong></div>
    </div>
    {!project?<div className="sr-preview"><span>Test a category combination</span>
      <Select aria-label="Category combination" size="sm" value={preview} onValueChange={test}
        options={spec.costs.map(c=>({value:c.key,label:c.key.slice(1).split("").join(" · ")}))}/>
    </div>:guest?<small className="sr-note">Sample project · Simulate team uses the supplied readings or the middle of each range. Costs here are model values. Worker charges are tracked separately.</small>:null}
    {project&&worker&&<SignalPassPanel key={project.id+"-"+project.rev} {...{project,group,guest,plan}} conflict={state?.records==="conflict"}/>}
    <div className="sr-sheet">
      <div className="sr-cap"><b>Shared readings</b><small>{state?state.receipts.filter(r=>r.evidence).length+" / "+samples.length+" recorded":"One per collector task"}</small></div>
      {samples.map((t,i)=>{
        const {signal:s}=t,r=state?.receipts[i];
        return <SurfaceButton surface="signal" key={t.id} {...row(t)}>
          <span><strong>{i+1} · {s.path}</strong><small>{s.lo} to {s.hi} {s.unit} · ±{s.error}</small></span>
          <span><small>Category</small><strong>{index(i)??"—"}</strong></span>
          <span>{phase(t)?<State value={phase(t)!}/>:<strong>Cuts at {s.cuts.join(", ")}</strong>}
            <small>{r?.evidence??duration(s.freshMs)+" for review"}</small></span>
        </SurfaceButton>;
      })}
      <div className="sr-cap"><b>Local decisions</b><small>{state?state.decisions.filter(d=>d.confirmed).length+" / "+controls.length+" confirmed":"Subscribed inputs in column order"}</small></div>
      {controls.map((t,i)=>{
        const s=t.signal,d=state?.decisions[i];
        const visible=s.observes.map(path=>spec.order.indexOf(path));
        const local=visible.map(index).join("")||"*";
        const exact=d?d.exact:s.rules.find(r=>r.key===local)?.exact;
        return <SurfaceButton surface="signal" key={t.id} {...row(t)}>
          <span><strong>{s.path}</strong><small>{phase(t)??(s.observes.length?"Conditional":"Fixed in advance")}</small></span>
          <span className="sr-grid">{samples.map(({signal:q},j)=>
            <span key={q.path} data-on={visible.includes(j)} title={q.path+" · "+(visible.includes(j)?"subscribed":"hidden")}>
              {visible.includes(j)?(index(j)??"?"):"–"}
            </span>)}</span>
          <span><strong>{exact===undefined?"Waiting":display(exact)}</strong><small>{exact!==undefined?s.unit:null}{d?.evidence?" · "+d.evidence:""}</small></span>
        </SurfaceButton>;
      })}
      <SurfaceButton surface="signal" {...row(review)}>
        <span><strong>Independent review</strong><small>{state?.closedAt?time(state.closedAt):"Summary only"}</small></span>
        <span><small>Case</small><strong>{key??"—"}</strong></span>
        <span><State value={phase(review)??"approval"} label={phase(review)??"Human"}/></span>
      </SurfaceButton>
    </div>
    <small className="sr-note">Columns follow reading order. A dash hides that reading from the assigned controller. Approval records the modeled cost and evidence window. It cannot issue an action.</small>
  </>;
}

type Detail={plan:Plan;task:Task;project:Project};
export function SignalReview({plan,task,project}:Detail){
  const s=task.signal;
  if(!s)return null;
  const item=project.work[task.id];
  if(s.kind==="collect")return <div className="sr-facts">
    <strong>One shared reading</strong>
    <small>Range {s.lo} to {s.hi} {s.unit} · ±{s.error} error</small>
    <small>Upper cuts {s.cuts.join(", ")} · A reading on a cut belongs to the lower category.</small>
    {item.sample&&<><span>Category {item.sample.index} · {item.evidence}</span>
      <small>Sampled {clock(item.sample.takenAt)} · Review by {clock(item.sample.validThrough)}</small></>}
  </div>;
  if(s.kind==="confirm") {
    const ready=s.observes.every((_,i)=>project.work[task.needs[i]].sample);
    const job=ready?signalRequest(plan,project,task):undefined;
    return <div className="sr-facts">
      <strong>{s.observes.length?"Local rule":"Fixed before collection"}</strong>
      {job?.kind==="confirm"?<>
        {job.posts.map(p=><small key={p.path}>{p.path} · Category {p.index} · Review by {clock(p.validThrough)}</small>)}
        <span>Modeled command · {job.exact} {s.unit}</span>
        {item.evidence&&<small>Confirmed · {item.evidence}</small>}
      </>:<small>Waiting on {s.observes.join(", ")}</small>}
    </div>;
  }
  const group=groups(plan).find(g=>g.review.id===task.id)!;
  const state=roundState(plan,project,group);
  return <div className="sr-facts">
    {state.records==="conflict"&&<p role="alert">Receipts disagree with the model. Hold this round.</p>}
      <strong>{state.approved?"Reviewed":"Model review"} · {state.key??"Pending readings"}</strong>
    {state.total&&<span>Modeled cost {display(state.total)} · Worst case {display(state.worst)}</span>}
    <small>Required hold {state.hold} {state.timeUnit} · {state.validThrough?"Review by "+time(state.validThrough):"Window starts at the first reading"}</small>
    {state.receipts.map(r=><span key={r.id}>{r.path} · {r.index===undefined?"Pending":"Category "+r.index+" · "+r.evidence}</span>)}
    {state.decisions.map(d=><span key={d.id}>{d.control} · {d.confirmed?d.exact+" "+d.unit+" · "+d.evidence:"Pending"}</span>)}
    <small>Only an independent person can release this summary. No commands are sent.</small>
    {item.signalNote&&<p>{item.signalNote}</p>}
  </div>;
}

type InputProps=Detail&{act:(command:Command)=>Promise<void>;busy:boolean;running:boolean};
export function SignalForm({plan,project,task,act,busy,running}:InputProps){
  const {guest}=useCloud();
  const q=signalRequest(plan,project,task);
  const [value,change]=useState(""),[when,setTime]=useState("");
  const [proof,edit]=useState(""),[charge,setCost]=useState("0");
  const [failed,hold]=useState(false);
  if(!q)return null;
  const taskId=task.id,attempt=project.work[task.id].attempt;
  const costMicros=Math.round(Number(charge)*1e6);
  const validCost=!!charge&&costMicros>=0&&costMicros<=task.costMicros&&Number.isSafeInteger(costMicros);
  const evidence=proof.trim();
  const duplicate=!!evidence&&Object.values(project.work).some(r=>r.evidence===evidence);
  const observed=Number(value),atMs=Number(when);
  const goodTime=!!when&&Number.isSafeInteger(atMs)&&atMs<=8640000000000000&&q.kind==="collect"&&atMs>=(q.issuedAt??Infinity);
  const valid=q.kind==="confirm"||goodTime&&value!==""&&Number.isFinite(observed)&&!(observed===0&&/[1-9]/.test(value.split(/[eE]/)[0]));
  const allowed=running&&validCost&&(failed||valid&&!duplicate&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/.test(evidence));
  const receipt={ticket:q.ticket,evidence,...(q.kind==="collect"?{value:observed,unit:q.unit,atMs}:{key:q.key,exact:q.exact})};
  return <form className="cloud-form" onSubmit={e=>{
    e.preventDefault();
    if(!allowed||busy)return;
    void act({op:"report",taskId,attempt,success:!failed,costMicros,result:failed?"Evidence unavailable":JSON.stringify(receipt)});
  }}>
    {failed?<small>The failed attempt still counts toward the budget. It cannot supply evidence.</small>:<>
      {q.kind==="collect"?<>
        <InputGroup label={"Reading"+(q.unit?" · "+q.unit:"")} description={"Review window "+duration(q.freshMs)+" from observation, allowing for the required hold."}>
          <Input aria-label="Reading" type="number" step="any" required density="compact" value={value}
            onChange={e=>{change(e.target.value);if(guest)setTime(String(Date.now()));}}/>
        </InputGroup>
        <InputGroup label="Capture time (Unix ms)" description={when&&goodTime?"Captured "+clock(atMs):"Use the actual reading time after claiming the task."}>
          <Input aria-label="Capture time (Unix ms)" type="number" step={1} min={q.issuedAt} max={8640000000000000} required
            density="compact" value={when} onChange={e=>setTime(e.target.value)}/>
        </InputGroup>
        {!guest&&<Action onClick={()=>setTime(String(Date.now()))}>Reading taken now</Action>}
        <small>The project keeps the category and evidence reference. The raw reading is discarded.</small>
      </>:<small>Confirm the exact model value above. This receipt records a decision and cannot send an action.</small>}
      <InputGroup label="Evidence reference" description={duplicate?"That reference has already been used.":guest?"Use a unique sample ID.":"Use an opaque ID. Keep sensitive evidence in its source system."}>
        <Input aria-label="Evidence reference" required density="compact" maxLength={96} invalid={duplicate}
          pattern={"[a-zA-Z0-9][a-zA-Z0-9_.\\-]{0,95}"} value={proof} onChange={e=>edit(e.target.value)}/>
      </InputGroup>
    </>}
    <InputGroup label="Actual cost (USD)" description="Worker cost only">
      <Input aria-label="Actual cost (USD)" type="number" density="compact" required min={0} step={.000001} max={task.costMicros/1e6}
        value={charge} onChange={e=>setCost(e.target.value)}/>
    </InputGroup>
    <div className="cloud-actions">
      <Action primary type="submit" disabled={busy||!allowed}>{failed?"Report failure":q.kind==="collect"?"Record reading":"Confirm command"}</Action>
      <Action disabled={busy} onClick={()=>hold(!failed)}>{failed?"Back to evidence":"No evidence"}</Action>
    </div>
  </form>;
}
