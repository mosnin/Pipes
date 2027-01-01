"use client";

import {useRef,useState} from "react";
import {Input} from "@/components/ui/input";
import {Segmented} from "@/components/ui/segmented";
import {Select} from "@/components/ui/select";
import type {Plan} from "@/domain/cloud/plan";
import type {Project} from "@/domain/cloud/runtime";
import {capacity,isReady} from "@/domain/cloud/runtime";
import type {Group} from "@/domain/cloud/signals/protocol";
import {assignmentRows,compareReceipt,draftPass,seal,type Envelope,type SignalRole} from "@/domain/cloud/signals/pass";
import {rehearse} from "@/domain/cloud/signals/rehearse";
import {checkedJson} from "@/domain/cloud/rule";
import {Action,cost} from "./ui";
import "./signal-pass.css";

type Props={project:Project;plan:Plan;group:Group;guest:boolean;conflict:boolean};
type Check=ReturnType<typeof compareReceipt>;
type View={comparison:Check;local:boolean;stamps?:number};
type Trial="middle"|"lower"|"upper"|"loss"|"lag";
function download(name:string,value:unknown){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:"application/json"}));
  link.download=name;
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
const short=(ref:string)=>ref.slice(0,13)+"…"+ref.slice(-6);
const utc=(n:number)=>new Date(n).toISOString().replace("T"," ").slice(0,19)+" UTC";
function Evidence({comparison,local,stamps}:View){
  const {report,rows,confirmed}=comparison;
  const checked=report.status==="complete"&&confirmed===rows.length;
  return <section className="sp-evidence" aria-label="Pass results">
    <div className="sp-row">
      <div role="status"><strong>{local?"Rehearsal":"Receipt"} · {checked?"Matched":"Check required"}</strong>
        <small>{local?"Isolated copy":"Current project"} · {confirmed} of {rows.length} confirmed</small></div>
      <Action onClick={()=>download(local?"rehearsal.json":"receipt.json",report)}>Save receipt</Action>
    </div>
    <div className="sp-count">
      <span><small>Work calls</small><strong>{report.calls}</strong></span>
      <span><small>Reported</small><strong>{cost(report.committedMicros)}</strong></span>
      <span><small>Unresolved</small><strong>{cost(report.unresolvedMicros)}</strong></span>
    </div>
    <div className="sp-results">
      {rows.map(r=><div key={r.task}>
        <span>{r.task} · {r.attempt}</span><span>{r.state}</span><span>{r.check}</span>
      </div>)}
    </div>
    <small>{local?stamps+" evidence records in memory. No project changes.":"Only task, attempt and evidence references can be checked against the project. The file is unsigned."}
      {" "}{!checked?"Check the ledger before retrying. ":""}<span title={report.reference}>{short(report.reference)}</span>
    </small>
  </section>;
}
export function SignalPassPanel({project,group,plan,guest,conflict}:Props){
  const ready=(side:SignalRole)=>project.state==="running"&&!conflict?
    (side==="Collector"?group.samples:group.controls).filter(t=>isReady(project,t)).map(t=>t.id):[];
  const [side,setSide]=useState<SignalRole>(()=>ready("Collector").length?"Collector":"Controller");
  const [selected,setSelected]=useState(()=>ready(side));
  const [minutes,setMinutes]=useState("5");
  const [parallel,setParallel]=useState("2");
  const [test,setTest]=useState<Trial>("middle");
  const [evidence,setEvidence]=useState<View>();
  const [exported,setExported]=useState<Envelope>();
  const [error,warn]=useState("");
  const [busy,setBusy]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const members=assignmentRows(group,project,side);
  const available=ready(side);
  const totals=capacity(project,plan);
  const ceiling=members.reduce((n,t)=>n+(selected.includes(t.task)?t.cap:0),0);
  const slots=Math.min(selected.length,Number(parallel),plan.policy.parallelism);
  const blocked=busy||selected.length===0||ceiling>totals.remaining||conflict;
  function clear(){
    warn("");setEvidence(undefined);setExported(undefined);
  }
  function choose(role:SignalRole){
    setSide(role);setSelected(ready(role));setTest("middle");clear();
  }
  async function prepare(save:boolean,now:number){
    setBusy(true);clear();
    try{
      const pass=draftPass(group,project,plan,{side,ready:available,selected,now,
        minutes:Number(minutes),parallel:Number(parallel),sample:guest});
      if(save){
        const file=await seal(pass);
        download(file.reference+".json",file);
        setExported(file);
      }else{
        const r=await rehearse(project,plan,pass,{loss:test==="loss",lagMs:test==="lag"?61000:0,
          reading:test==="lower"||test==="upper"?test:"middle"});
        setEvidence({comparison:r.comparison,stamps:r.receipts,local:true});
      }
    }catch(e){
      warn(e instanceof Error&&e.message==="shorten_pass"?"Choose fewer tasks to keep the pass under 192 KiB.":
        "Could not prepare this pass. Check the project, validity window and task eligibility.");
    }finally{setBusy(false);}
  }
  async function inspect(file:File){
    setBusy(true);clear();
    try{
      if(file.size>32768)throw Error("size");
      const comparison=compareReceipt(group,project,checkedJson(await file.text()),guest);
      setEvidence({comparison,local:false});
    }catch{warn("Use a dispatch receipt from this round, version and environment, up to 32 KiB.");}
    finally{setBusy(false);}
  }

  return <section aria-label="Worker pass" className="sp-panel">
    <div className="sp-row">
      <Segmented<SignalRole> disabled={busy} size="sm" label="Worker role" value={side} onValueChange={choose}
        options={[{value:"Collector",label:"Collectors"},{value:"Controller",label:"Controllers"}]}/>
      <input ref={input} type="file" hidden accept=".json,application/json" aria-label="Dispatch receipt" onChange={e=>{
        const f=e.target.files?.[0];e.target.value="";if(f)void inspect(f);
      }}/>
      <Action disabled={busy} onClick={()=>input.current?.click()}>Check receipt</Action>
    </div>
    <small>{side==="Collector"?"Read the selected instruments after claiming each task.":"Check each exact value against its own subscriptions and rule table."}
      {" "}Use separate identities for the two roles and human review.</small>
    <div className="sr-sheet">
      <div className="sr-cap"><strong>{selected.length} of {members.length} selected</strong>
        {available.length>0&&<Action disabled={busy} onClick={()=>{
          clear();setSelected(selected.length===available.length?[]:available);
        }}>{selected.length===available.length?"Clear selection":"Select ready"}</Action>}
      </div>
      {members.map(t=>{
        const enabled=available.includes(t.task);
        const status=project.work[t.task].phase;
        return <label className="sp-task" key={t.task} data-enabled={enabled}>
          <Input type="checkbox" density="compact" aria-label={"Include "+t.path} checked={selected.includes(t.task)}
            disabled={!enabled||busy} onChange={e=>{
              clear();setSelected(e.target.checked?[...selected,t.task]:selected.filter(id=>id!==t.task));
            }}/>
          <span><strong>{t.path}</strong><small>{t.task} · {enabled?"Attempt "+t.attempt:status==="pending"?"Waiting":status}</small></span>
          <span>{t.kind==="collect"?t.lo+" to "+t.hi+" "+t.unit:t.observes.length?t.observes.join(" · "):"Fixed"}
            <small>{t.kind==="collect"?Math.floor(t.freshMs/1000)+" s window":t.rules.length+" verified "+(t.rules.length===1?"rule":"rules")}</small>
          </span>
          <span>{cost(t.cap)}<small>Limit</small></span>
        </label>;
      })}
    </div>
    {available.length>0?<><div className="sp-options">
      <div><small>Spend limit</small><strong>{cost(ceiling)}</strong></div>
      <div><small>Expires within</small>
        <Select aria-label="Pass duration" disabled={busy} size="sm" value={minutes} onValueChange={v=>{clear();setMinutes(v);}}
          options={["1","5","15"].map(n=>({value:n,label:n+" min"}))}/></div>
      <div><small>Parallel limit</small>
        <Select aria-label="Parallel limit" disabled={busy} size="sm" value={parallel} onValueChange={v=>{clear();setParallel(v);}}
          options={["1","2","3","4"].map(n=>({value:n,label:n}))}/></div>
      <div><small>Rehearsal case</small>
        <Select aria-label="Rehearsal case" disabled={busy} size="sm" value={test} onValueChange={v=>{clear();setTest(v as Trial);}}
          options={[{value:"middle",label:side==="Collector"?"Midpoints":"Check rules"},
            ...(side==="Collector"?[{value:"lower",label:"Lower bounds"},{value:"upper",label:"Upper bounds"}]:[]),
            {value:"loss",label:"Lost reply"},{value:"lag",label:"Expired lease"}]}/></div>
    </div>
      {ceiling>totals.remaining&&<small role="alert">Only {cost(totals.remaining)} remains. Reduce the selection.</small>}
      <div className="sp-row"><small>{slots} parallel · 60 s leases · {guest?"Sample only":"Approval required"}</small>
        <div className="cloud-actions">
          <Action disabled={blocked} onClick={()=>void prepare(true,Date.now())}>Export pass</Action>
          <Action primary disabled={blocked} onClick={()=>void prepare(false,Date.now())}>Rehearse</Action>
        </div>
      </div>
      <small>{guest?"Sample passes cannot run on Workers.":"Review and approve the exported pass separately. Keep it private."}
        {" "}The project deadline and reading validity can shorten the window. Rehearsals use a project copy.</small></>:
      <small>{conflict?"Resolve the ledger conflict first.":"No eligible tasks for this role. Check dependencies, leases and project status."}</small>}
    {error&&<small role="alert">{error}</small>}
    {exported&&<div role="status" className="sp-export">
      <strong>{guest?"Sample pass":"Unsigned pass"} · {short(exported.reference)}</strong>
      <small>Expires {utc(exported.pass.before)} · Revision {project.rev}</small>
      <details><summary>Dispatch reference</summary><code>{exported.reference}</code></details>
    </div>}
    {evidence&&<Evidence {...evidence}/>}
  </section>;
}
