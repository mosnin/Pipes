"use client";

import {useState} from "react";
import {SurfaceButton} from "@/components/ui/button";
import {Input,Textarea} from "@/components/ui/input";
import {Select} from "@/components/ui/select";
import type {Plan,Task} from "@/domain/cloud/plan";
import type {Command,Project} from "@/domain/cloud/runtime";
import type {TurnOrigin} from "@/domain/cloud/turn-plan";
import {checkDecisions,turnLog} from "@/domain/cloud/turn-log";
import {agreementFor} from "@/domain/cloud/coordinated/blocks";
import {turnReceipt,turnRequest,turnSequence} from "@/domain/cloud/turns";
import {instanceOf,type Hierarchy} from "@/domain/cloud/hierarchy";
import {Action,CloudLink,InputGroup,State} from "./ui";
import {useCloud} from "./data";
import "./turns.css";

const letter=(i:number)=>"ABCD"[i];
const compact=(ref:string)=>ref.length>22?ref.slice(0,10)+"…"+ref.slice(-5):ref;
const plural=(n:number)=>n+(n===1?" order":" orders");
const time=(n:number)=>Number(n.toPrecision(7));

export function TurnSource({origin:r}:{origin:TurnOrigin}){
  return <section className="study-origin" aria-label="Dispatch source">
    <div className="cloud-bar">
      <div className="cloud-actions"><strong>{r.candidate?"Candidate":"Reference"} policy</strong>
        <small>{r.kept} / {plural(r.orders)} retained</small>
        <small>{r.verified?"State checks passed":"Review state checks"} · {r.paired?"two resolutions":"single step"}</small>
        {!!r.overlap&&<small>Repeated orders {r.overlap}</small>}
        {!!r.unknown&&<small>Unresolved {r.unknown}</small>}
      </div>
      <div className="cloud-actions">
        <CloudLink className="ref" href={"/studio?id="+r.source}>Source system</CloudLink>
        <CloudLink className="ref" href={"/studio?study="+r.study}>Experiment</CloudLink>
      </div>
    </div>
  </section>;
}

type Props={plan:Plan;project?:Project;selected?:string;pick:(id:string)=>void;hierarchy?:Hierarchy;states?:Record<string,string>};

export function TurnLedger({plan,project,selected,pick,hierarchy,states}:Props){
  const starts=plan.tasks.filter(t=>t.turn?.table);
  const current=plan.tasks.find(t=>t.id===selected);
  const task=current&&turnSequence(plan,current)?current:starts[0];
  const log=turnLog(plan,task,project)!;
  const {entry,sequence,recorded,remaining,slots,rows,unit,streams,review,output,order,released}=log;
  const caption=order!==undefined?"Order "+order+" · "+sequence:sequence?"Prefix "+sequence:"No turns recorded";
  const gate=(id:string)=>states?.[id]??project?.work[id].phase;
  const instance=instanceOf(hierarchy,entry);
  const downstream=plan.tasks.filter(t=>t.needs.includes(output));
  const steps=[[review,"Human review"],[output,"Approved order"]];
  const finish=log.reviewState==="rejected"?"Rejected":released?"Released":!project?"One human review":
    project.state==="failed"||project.state==="canceled"?"Stopped":
    order===undefined?"Collecting evidence":log.waitingFor?"Waiting for other sequences":"Held for review";
  function download(){
    if(!project)return;
    const row={format:"fabric1.turn-record.v1",project:project.id,rev:project.rev,version:project.version,
      ...(instance?{instance}:{}),...log};
    const url=URL.createObjectURL(new Blob([JSON.stringify(row,null,2)],{type:"application/json"}));
    const a=document.createElement("a");
    a.href=url;a.download="turn-record.json";a.click();window.setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  return <section className="tr-ledger" aria-label="Turn ledger">
    {starts.length>1&&(starts.length<=8?<div className="tr-groups" role="group" aria-label="Turn sequences">
      {starts.map(t=>{
        const group=turnSequence(plan,t)!;
        const label=instanceOf(hierarchy,t.id)?.names.join(" / ")||t.title;
        const path=group.tasks.map(k=>project?.work[k.id]?.turn).map(r=>r?letter(r.lane):"·").join("");
        const next=group.tasks.find(k=>!project?.work[k.id]?.turn)??(gate(group.output.id)==="done"?group.output:group.review);
        return <SurfaceButton key={t.id} aria-pressed={entry===t.id} onClick={()=>pick(next.id)} aria-label={"Open "+label}>
          <span>{label}</span>
          {project?<small><b>{path}</b> · {gate(next.id)==="done"?"Released":gate(next.id)}</small>:
            <small>{group.table.slots} turns</small>}
        </SurfaceButton>;
      })}
    </div>:<Select size="sm" aria-label="Turn sequence" value={entry} onValueChange={pick}
      options={starts.map(t=>({value:t.id,label:instanceOf(hierarchy,t.id)?.path||t.id}))}/> )}
    <div className="tr-heading">
      <div><strong>{project?caption:slots+" turns · "+plural(remaining)}</strong>
        <small>{project?recorded+" / "+slots+" turns · "+finish:"One choice per turn · "+finish.toLowerCase()}</small></div>
      {project&&<Action onClick={download}>Export ledger</Action>}
    </div>
    <div className="tr-key">{streams.map((s,i)=><span key={i}><b>{letter(i)}</b> {s.source} · {s.batch} per batch</span>)}</div>
    <div className="tr-sheet" data-project={!!project}>
      <div className="tr-line tr-label"><span>Turn</span><span>Owner</span>
        <span className="tr-options">{streams.map((_,i)=><span key={i}>{letter(i)}</span>)}</span>
        <span>{project?"Evidence":"Task"}</span></div>
      {rows.map(r=>{
        const active=r.task===selected,stage=gate(r.task);
        return <SurfaceButton type="button" surface="turn" key={r.task}
          aria-pressed={active} onClick={()=>pick(r.task)} data-ready={stage==="ready"||stage==="leased"}
          aria-label={"Turn "+r.turn+" · "+r.role+(r.lane!==undefined?" · "+letter(r.lane)+" · "+r.evidence:"")}>
          <span><b>{r.turn}</b></span>
          <span><strong>{r.owner==="fixed"?"Fixed":r.role}</strong><small>{time(r.at)+" "+unit}</small></span>
          <span className="tr-options">{streams.map((_,i)=>{
            const n=r.choices?.find(([lane])=>lane===i)?.[1];
            return <span key={i} data-picked={r.lane===i} data-viable={!!n} title={r.choices?n?letter(i)+" · "+plural(n):"Unavailable":"Waiting for prior choices"}>
              {r.choices?n??"×":"·"}
            </span>;
          })}</span>
          <span>{r.evidence?<><strong title={r.evidence}>{compact(r.evidence)}</strong><small>{letter(r.lane!)} · Batch {r.batch} · {plural(r.kept!)}</small></>:stage?<State value={stage}/>:<small>{r.owner==="dispatcher"?"Choose response":r.owner==="fixed"?"Verify fixed input":"Read request"}</small>}</span>
        </SurfaceButton>;
      })}
      <div className="tr-tail">{steps.map(([id,label])=><SurfaceButton key={id} type="button" onClick={()=>pick(id)}
        aria-pressed={id===selected}><strong>{label}</strong>{gate(id)&&<State value={gate(id)!}/>}</SurfaceButton>)}</div>
    </div>
    {!!downstream.length&&<div className="cloud-actions">
      <small>After this review</small>
      {downstream.map(t=><Action aria-pressed={selected===t.id} onClick={()=>pick(t.id)} key={t.id}>
        {t.title}{gate(t.id)?" · "+gate(t.id):""}</Action>)}
    </div>}
    <small>{agreementFor(plan,entry)?"Numbers count local orders behind each permitted choice. Later waves can narrow them. See Coordination for joint counts.":
      "Cells count the orders still possible after each choice."} × excludes a stream. A dot waits for earlier choices. Times follow the model clock.</small>
    {project&&<small>{order===undefined?plural(remaining)+" still possible.":released?"The reviewed order is available downstream.":"The transcript stays closed without approval."} The export includes evidence IDs.</small>}
  </section>;
}

export function ApprovedOrder({plan,project,task,hierarchy}:{plan:Plan;project:Project;task:Task;hierarchy?:Hierarchy}){
  const log=turnLog(plan,task,project)!;
  const part=instanceOf(hierarchy,task.id);
  return <div className="tr-output">
    <small>{part?.names.join(" / ")||task.title}</small>
    <strong>Order {log.order} · {log.sequence}</strong>
    <details>
      <summary>{log.rows.length} evidence references</summary>
      {log.rows.map(row=><small key={row.task}>{row.turn} · {row.evidence}</small>)}
    </details>
  </div>;
}

export function TurnSummary({plan,project,task}:{plan:Plan;project:Project;task:Task}){
  const [result,show]=useState<{key:string;value:string;ok:boolean}>();
  const log=turnLog(plan,task,project);
  if(!log)return null;
  const complete=log.order!==undefined;
  const key=project.rev+"."+log.entry;
  async function verify(){
    try{
      const {checked,failures}=await checkDecisions(project,log!);
      const ok=!failures.length;
      show({key,ok,value:ok?checked+(checked===1?" decision matches.":" decisions match.")+
        " Verify original requests and worker identities separately.":"Check decision references on turns "+failures.join(", ")+"."});
    }catch{show({key,ok:false,value:"Could not check these references on this device."});}
  }
  return <div className="tr-summary">
    <strong>{complete?"Order "+log.order+" · "+log.sequence:"Prefix "+(log.sequence||"empty")}</strong>
    <small>{log.released?"Approved transcript":log.reviewState==="rejected"?"Review declined. No transcript was released.":
      log.waitingFor?"Independent review waits for "+log.waitingFor+(log.waitingFor===1?" more turn.":" more turns."):
      complete?"Review the order and original evidence.":"Only recorded turns appear here."}</small>
    {log.rows.some(r=>r.evidence?.startsWith("retain."))&&<>
      <Action onClick={verify}>Recheck decisions</Action>
      {result?.key===key&&<small role={result.ok?"status":"alert"}>{result.value}</small>}
    </>}
    {log.rows.filter(r=>r.lane!==undefined).map(r=>{
      const holder=project.work[r.task].holder;
      return <div key={r.task}>
        <b>{r.turn} · {letter(r.lane!)} · {r.stream} · Batch {r.batch}</b>
        {r.evidence!.length>22?<details><summary>{compact(r.evidence!)} · {time(r.at)} {log.unit}</summary>
          <small>{r.evidence}</small></details>:<small>{r.evidence} · {time(r.at)} {log.unit}</small>}
        <small>{r.role} · {holder??"Recorded"}</small>
      </div>;
    })}
  </div>;
}

type InputProps={plan:Plan;task:Task;project:Project;act:(command:Command)=>Promise<void>;busy:boolean;running:boolean};
export function TurnForm({plan,task,project,act,busy,running}:InputProps){
  const {guest}=useCloud();
  const q=turnRequest(plan,project,task),taskId=task.id,attempt=project.work[taskId].attempt;
  const [lane,select]=useState<number>(),[ref,reference]=useState(""),[charge,price]=useState("0");
  const [failed,hold]=useState(false),[reason,explain]=useState("");
  const costMicros=Math.round(Number(charge)*1e6);
  const receipt={ticket:q.ticket,lane,evidence:ref.trim()};
  const duplicate=ref.trim()&&turnSequence(plan,task)!.tasks.some(t=>project.work[t.id].turn?.evidence===ref.trim());
  const valid=charge!==""&&Number.isSafeInteger(costMicros)&&costMicros>=0&&costMicros<=task.costMicros&&
    (failed?!!reason.trim():!duplicate&&turnReceipt.safeParse(receipt).success);
  return <form className="cloud-form" onSubmit={e=>{
    e.preventDefault();
    if(busy||!valid)return;
    const result=failed?reason.trim():JSON.stringify(receipt);
    void act({op:"report",taskId,attempt,success:!failed,result,costMicros});
  }}>
    {failed?<InputGroup label="Reason"><Textarea aria-label="Reason" required density="compact" maxLength={2048} rows={3}
      value={reason} onChange={e=>explain(e.target.value)}/></InputGroup>:<>
      <div className="tr-heading"><div><strong>{q.prefix?"After "+q.prefix:"First request"} · {plural(q.kept)}</strong>
        <small>Model clock {time(q.at)} {q.unit} · Turn {q.turn} of {q.slots}</small></div></div>
      <div className="tr-pick" role="group" aria-label="Available streams">
        {q.choices.map(c=><SurfaceButton key={c.lane} type="button" onClick={()=>select(c.lane)} aria-pressed={lane===c.lane}
          aria-label={"Choose "+letter(c.lane)}><b>{letter(c.lane)}</b>
          <span><strong>{c.source}</strong><small>Batch {c.batch} · {c.commands} {c.commands===1?"command":"commands"} · {plural(c.kept)}</small></span></SurfaceButton>)}
      </div>
      <InputGroup label="Evidence reference" description={duplicate?"Use a new reference.":guest?"Use fictional IDs like sample_1.":"Letters, numbers, dots, dashes and underscores."}>
        <Input aria-label="Evidence reference" density="compact" required maxLength={96} value={ref} onChange={e=>reference(e.target.value)}/>
      </InputGroup>
    </>}
    <InputGroup label="Actual cost (USD)">
      <Input aria-label="Actual cost (USD)" type="number" density="compact" required min={0} step={.000001} max={task.costMicros/1e6}
        value={charge} onChange={e=>price(e.target.value)}/>
    </InputGroup>
    <div className="cloud-actions">
      <Action type="submit" disabled={busy||!valid} primary>{failed?"Report failure":"Record turn"}</Action>
      <Action disabled={busy} onClick={()=>hold(!failed)}>{failed?"Back to choice":"No evidence"}</Action>
      {running&&<Action disabled={busy} onClick={()=>act({op:"renew",taskId,attempt,leaseSeconds:300})}>Renew lease</Action>}
    </div>
  </form>;
}
