"use client";

import {useEffect,useRef,useState} from "react";
import {Select} from "@/components/ui/select";
import {SurfaceButton} from "@/components/ui/button";
import {instanceOf,type Hierarchy} from "@/domain/cloud/hierarchy";
import type {Plan,Task} from "@/domain/cloud/plan";
import type {Project} from "@/domain/cloud/runtime";
import {checkedJson} from "@/domain/cloud/checked-json";
import {
  observationOrder,drills,rehearseOrder,compareObservation,type Drill
} from "@/domain/cloud/timed/order";
import {
  sealObservation,type ObservationOrder
} from "../../../../integrations/fabric1/observations.mjs";
import {useCloud} from "../data";
import {Action,Notice,State} from "../ui";
import {reading} from "./timeline";
import "./observer.css";

type Case={project:Project;plan:Plan;task:Task;sample:boolean};
type Props=Pick<Case,"plan"|"project">&{selected?:string;choose:(id:string)=>void;
  states?:Record<string,string>;edit:boolean;hierarchy?:Hierarchy};
type Exercise=Awaited<ReturnType<typeof rehearseOrder>>;
const fees=(n:number)=>"$"+(n/1_000_000).toFixed(6).replace(/0{1,4}$/,"");
const notes:Record<Drill,string>={
  "Valid record":"The setting and timing agree. The seat is complete. A person must review the round.",
  "Different setting":"The Worker reports the actual setting. Fabric1 retains the mismatch and stops the project.",
  "Late completion":"Completion is one tick beyond the permitted window. The project stops with the original record.",
  "Lost reply":"The service stored the record. Retrying the same report retrieves its receipt without paying again.",
  "Unknown receipt":"Both replies went missing. The project recorded the job in this exercise. Check the ledger before releasing the reserve.",
  "Stale lease":"The lease closed before reporting. Check the task and any expiry charge before assigning another attempt."
};
const labels={recorded:"Recorded",stopped:"Stopped",check:"Check",held:"Held",unavailable:"Unavailable"};

function save(name:string,value:unknown){
  const href=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:"application/json"}));
  const a=document.createElement("a");
  a.href=href;a.download=name+".json";a.click();
  window.setTimeout(()=>URL.revokeObjectURL(href),1500);
}

function Practice({rows,sample}:{rows:Exercise[];sample:boolean}){
  const [index,select]=useState(0);
  const {record,report,file,phase,spent}=rows[index];
  return <section className="ob-drills" aria-label="Failure rehearsal">
    <div className="th-line"><strong>Local rehearsal</strong><small>Six copies · no project changes</small></div>
    <div className="ob-grid ob-head" aria-hidden="true">
      <span>Case</span><span>Receipt</span><span>Calls</span><span>Confirmed</span><span>At risk</span>
    </div>
    {rows.map(({report:r},i)=><SurfaceButton type="button" surface="observerEvent" key={drills[i]}
      aria-label={drills[i]} aria-pressed={index===i} onClick={()=>select(i)}>
      <strong>{drills[i]}</strong><span data-status={r.status}>{labels[r.status]}</span>
      <span><small>Calls</small>{r.calls}</span><span><small>Confirmed</small>{fees(r.committedMicros)}</span>
      <span><small>At risk</small>{fees(r.unresolvedMicros)}</span>
    </SurfaceButton>)}
    <div className="ob-verdict" role="status">
      <div className="th-line"><strong>{drills[index]}</strong>
        <span>Simulated ledger · {phase} · {fees(spent)}</span></div>
      <span>{notes[drills[index]]}</span>
      <small>{record.evidence} · {record.issued} → {record.arrived} · Setting {reading(record.value,record.subject.unit)}</small>
      {sample&&<div className="ob-actions">
        <Action onClick={()=>save("receipt-"+drills[index].replaceAll(" ","-").toLowerCase(),report)}>Save sample receipt</Action>
        <Action onClick={()=>save("record-"+file.order.subject.task,record)}>Save sample record</Action>
      </div>}
    </div>
    <small>Calls count claim and report attempts. Discovery and evidence reads are separate. At risk is the maximum unconfirmed cost.</small>
  </section>;
}

function Prepare({plan,task,project,sample}:Case){
  const [minutes,set]=useState("5"),[busy,wait]=useState(false);
  const [file,show]=useState<ObservationOrder>(),[rows,list]=useState<Exercise[]>([]);
  const [error,fail]=useState(""),[notice,note]=useState("");
  const [expired,mark]=useState(false);
  useEffect(()=>{
    if(!file)return;
    const timer=window.setTimeout(()=>mark(true),Math.max(0,file.order.before-Date.now()-15000));
    return ()=>clearTimeout(timer);
  },[file]);
  async function prepare(){
    wait(true);fail("");note("");
    try{
      const order=observationOrder(project,plan,task,Date.now(),Number(minutes),sample);
      const sealed=await sealObservation(order);
      const runs=await Promise.all(drills.map(d=>rehearseOrder(project,plan,order,d)));
      if(runs.some(x=>x.report.status==="held"||x.report.status==="unavailable"))throw Error("unavailable");
      mark(false);show(sealed);list(runs);
    }catch{
      show(undefined);list([]);
      fail("Refresh the project and check its deadline, available seats and remaining budget.");
    }finally{wait(false);}
  }
  async function copy(){
    if(!file)return;
    try{await navigator.clipboard.writeText(file.reference);note("Reference copied.");}
    catch{note("Select the order reference below to copy it.");}
  }
  return <>
    <div className="ob-intro">
      <div><strong>{sample?"Rehearse an observation":"Prepare one observation"}</strong>
        <small>{sample?"Sample files work only in this preview.":"A trusted operator must approve this order in private storage."} No commands go to equipment.</small></div>
      <div className="ob-actions">
        <Select aria-label="Order lifetime" size="sm" value={minutes} onValueChange={n=>{set(n);show(undefined);list([]);note("");}}
          disabled={busy} options={Array.from({length:15},(_,i)=>({label:(i+1)+" min",value:String(i+1)}))}/>
        <Action primary disabled={busy} onClick={prepare}>{busy?"Checking…":file?"New order":"Prepare order"}</Action>
      </div>
    </div>
    <Notice>{error}</Notice>
    {file&&<>
      <section aria-label="Order files" className="ob-files">
        <div className="th-line"><strong>{sample?"Sample order":"Private order"}</strong>
          <small>Expires {new Date(file.order.before).toISOString().slice(11,19)} UTC</small></div>
        <code>{file.reference}</code>
        {expired?<Notice role="status">Too little time remains for a new lease. Check the journal before creating another order.</Notice>:
          <div className="ob-actions">
            <Action onClick={()=>save(file.reference,file)}>Save order</Action>
            <Action onClick={()=>save("lookup-"+task.id,file.order.subject)}>Save lookup</Action>
            <Action onClick={copy}>Copy reference</Action>
          </div>}
        {notice&&<small role="status">{notice}</small>}
        <small>Give the lookup to the record reader. It identifies the job, units and clock. The target and expected timing stay private.</small>
      </section>
      <Practice key={file.reference} rows={rows} sample={sample}/>
    </>}
  </>;
}

type Comparison=Awaited<ReturnType<typeof compareObservation>>;
function Compare({plan,project,task,sample}:Case){
  const input=useRef<HTMLInputElement>(null);
  const [result,check]=useState<Comparison>(),[issue,note]=useState(""),[busy,wait]=useState(false);
  async function read(files:File[]){
    check(undefined);note("");wait(true);
    try{
      if(files.length<2||files.length>3||files.some(f=>f.size>8192))
        throw Error("file_size");
      let order:unknown,receipt:unknown,record:unknown;
      for(const file of files){
        const s=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
        const o=checkedJson(s,true);
        if(!o||typeof o!=="object")throw Error("json");
        if("order" in o&&!order)order=o;
        else if("format" in o&&o.format==="fabric1.observation-receipt.v1"&&!receipt)receipt=o;
        else if("format" in o&&o.format==="fabric1.observed-job.v1"&&!record)record=o;
        else throw Error("format");
      }
      if(!order||!receipt)throw Error("format");
      check(await compareObservation(project,plan,task,sample,order,receipt,record));
    }catch(e){
      const code=e instanceof Error?e.message:"";
      note(code==="check_original_record"?"This source record differs from the receipt.":
        code==="record_conflict"?"The project contains different evidence. Check the private journal.":
        code==="status_conflict"?"The project outcome or charge differs from the receipt.":
        code==="file_size"?"Choose two or three files, each at most 8 KiB.":
        "Check the original order, receipt, workspace and selected attempt. Use each file once.");
    }finally{wait(false);}
  }
  return <section className="ob-files" aria-label="Compare records">
    <div className="th-line"><strong>Compare with project</strong>
      <input type="file" hidden multiple ref={input} accept=".json,application/json" aria-label="Order, receipt and optional record"
        onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value="";if(files.length)void read(files);}}/>
      <Action disabled={busy} onClick={()=>input.current?.click()}>{busy?"Checking files…":"Check files"}</Action>
    </div>
    <small>Select the order and receipt together. Optionally include the original record. Files stay on this device.</small>
    <Notice>{issue}</Notice>
    {result&&<div className="ob-verdict" role="status">
      <strong>{result.matched?"Project evidence matches":result.seen?"No matching receipt":"No matching project record yet"}</strong>
      <span>{labels[result.report.status]} · {result.report.calls} calls · Task charged {fees(result.spent)}</span>
      {result.attached&&<span>Source record matches the receipt.</span>}
      {result.report.status==="check"&&<span>Check the private journal before releasing {fees(result.report.unresolvedMicros)}.</span>}
      <small>Matching evidence does not establish authorship or approve a review.</small>
    </div>}
  </section>;
}

export function ObserverPanel({plan,selected,choose,project,states,edit,hierarchy}:Props){
  const {guest}=useCloud();
  const jobs=plan.tasks.filter(t=>t.timed?.kind==="observe");
  const task=jobs.find(t=>t.id===selected)??jobs.find(t=>states?.[t.id]==="ready")??jobs[0];
  if(!task||task.timed?.kind!=="observe")return null;
  const item=project.work[task.id];
  const state=states?.[task.id]??item.phase;
  const ready=state==="ready"&&project.state==="running";
  const props={plan,project,task,sample:guest};
  const label=(t:Task)=>{
    const where=instanceOf(hierarchy,t.id)?.names.join(" / ");
    return [where,t.timed&&"R"+(t.timed.step+1),t.title,t.timed?.kind==="observe"&&"Seat "+(t.timed.seat+1)].filter(Boolean).join(" · ");
  };
  return <section className="th-ledger ob-work" aria-label="Observer orders">
    <div className="th-line">
      <div><strong>Handoff observer</strong><small>{guest?"Sample workspace":"Private workspace"} · Read-only observation</small></div>
      <State value={state}/>
    </div>
    <Select size="sm" aria-label="Observation seat" value={task.id} onValueChange={choose}
      options={jobs.map(t=>({value:t.id,label:label(t)}))}/>
    <div className="th-stats">
      <div><small>Round</small><strong>{task.timed.step+1}</strong></div>
      <div><small>Seat</small><strong>{task.timed.seat+1}</strong></div>
      <div><small>{ready?"Next attempt":"Attempt"}</small><strong>{item.attempt+(ready?1:0)}</strong></div>
      <div><small>Limit per attempt</small><strong>{fees(task.costMicros)}</strong></div>
    </div>
    {ready&&edit?<Prepare key={task.id+"-"+item.attempt} {...props}/>:
      <small>{!edit?"An editor can create an order for a ready seat.":project.state==="paused"?"Resume the project to prepare orders.":
        state==="pending"?"The previous review determines when this job can be observed.":"This seat cannot take a new order. Use the original files to check the result."}</small>}
    <Compare key={task.id+"-"+project.rev} {...props}/>
  </section>;
}
