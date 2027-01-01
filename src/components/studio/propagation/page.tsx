"use client";
import {useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import type {Book,Propagation} from "@/domain/studio/format";
import type {Proof,Stable} from "@/domain/studio/propagation/record";
import {useStudio} from "../context";
import {Head,saveFile,toggleList} from "../controls";
import {usePropagation} from "./control";
import {focus,show,tabs,tone,verdict,type Tab} from "./format";
import {Edit} from "./edit";
import {Evidence} from "./evidence";
import {Response} from "./chart";
import {Paths} from "./paths";
import {Changes,Comparison} from "./changes";
import "./propagation.css";

function Headline({p,exact,jump}:{p:Proof;exact:boolean;jump:(tab:Tab)=>void}){
  return <div className="pg-summary" role="status">
    <b data-pg={tone(p.status)}>{verdict[p.status]}</b>
    {p.mode==="response"?<>
      <span>{p.env.checked} monitored</span><span>{p.env.breached.length} can breach</span>
      <span>{p.env.open.length} unresolved</span>
      {p.env.upper.multiple&&<span>Safe scale <b>{show(p.env.upper.multiple,exact)} ×</b></span>}
      {p.options.some(x=>x.forecast)&&<Action onClick={()=>jump("Changes")}>Compare changes</Action>}
    </>:<span>Pivot {p.obstruction.index+1} · {p.coordinates[p.obstruction.index].path}</span>}
  </div>;
}
function Result({p,test,edit,top}:{p:Proof;test?:(i:number)=>void;edit?:()=>void;top:()=>void}){
  const [id,pick]=useState(()=>p.mode==="response"?focus(p):0);
  const [exact,toggle]=useState(false);
  const [tab,select]=useState<Tab>(p.mode==="response"?"Response":"Evidence");
  const jump=(t:Tab)=>{select(t);top();};
  const state=p.mode==="response"?{p,id,pick,exact,jump}:undefined;
  return <>
    <Headline p={p} exact={exact} jump={jump}/>
    <div className="pg-nav pg-line">
      {state?toggleList(tabs,tab,jump,"Propagation views"):<h3>Evidence</h3>}
      <Action aria-pressed={exact} onClick={()=>toggle(!exact)}>{exact?"Decimals":"Fractions"}</Action>
    </div>
    {state&&tab==="Response"&&<Response {...state}/>}
    {state&&tab==="Paths"&&<Paths {...state}/>}
    {state&&tab==="Changes"&&<Changes p={state.p} exact={exact} test={test} edit={edit}/>}
    {tab==="Evidence"&&<Evidence p={p} exact={exact}/>}
  </>;
}
function Forecast({before,after}:{before:Stable;after:Stable}){
  return <details>
    <summary>Compare all {before.coordinates.length} bounds</summary>
    <Comparison p={before} exact={false} values={after.env.bound}/>
  </details>;
}
export function PropagationPage({back,histories}:{back:()=>void;histories:()=>void}){
  const {a,load,change,update,notify}=useStudio();
  const {guest}=useCloud(),{role}=useShell();
  const c=usePropagation(a.book);
  const canWrite=guest||canEdit(role);
  const file=useRef<HTMLInputElement>(null),panel=useRef<HTMLDivElement>(null);
  const [editor,edit]=useState<Book>();
  const {current,trial,title,error,busy}=c;
  const sheet=trial??current;
  const p=sheet?.proof;
  const imported=title==="Imported report";
  const editing=!!current&&!trial&&(editor===a.book||!current.proof);
  const top=()=>panel.current?.scrollTo({top:0});
  function save(){
    if(!p||!sheet)return;
    const text=JSON.stringify({format:p.format,book:sheet.book,proof:p});
    if(new TextEncoder().encode(text).length>3*1024*1024)return notify("The report exceeds the 3 MiB replay limit.",true);
    saveFile("feedback-"+p.expected.slice(3,11)+".json",text);
  }
  function apply(){
    if(!trial||busy||!canWrite||error)return;
    if(imported){load(trial.book);change("Stability");}
    else if(!update(()=>trial.book,title,"Stability",""))return;
    edit(undefined);c.reset();top();
  }
  function open(f?:File){
    if(!f)return;
    top();
    void c.run(async()=>{
      if(f.size>3*1024*1024)throw Error("Choose a report up to 3 MiB.");
      return {text:await f.text()};
    },"Imported report");
  }
  function submit(plan:Propagation){
    top();void c.run({book:a.book,plan},"Updated load plan");
  }
  function test(option:number){
    if(!p||trial||busy||p.mode!=="response")return;
    top();
    const row=p.options[option];
    void c.run({book:a.book,choice:{option,expected:p.expected}},row.path+" · "+row.from+" → "+row.value);
  }
  function modify(){edit(a.book);top();}
  return <div ref={panel} className="st-scroll pg" aria-label="Feedback propagation" role="region" aria-busy={busy}>
    <Head title="Feedback propagation" detail={a.root.name+" · Persistent rate changes"}>
      <Action onClick={back}>Stability</Action>
      {!trial&&<>
        {current&&!editing&&<Action onClick={histories} disabled={busy}>Load histories</Action>}
        {current&&!editing&&<Action onClick={modify} disabled={busy}>Edit loads</Action>}
        <Action onClick={()=>file.current?.click()} disabled={busy}>Open report</Action>
        <input type="file" aria-label="Feedback report" accept=".json,application/json" hidden ref={file}
          onChange={e=>{open(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/>
      </>}
      {p&&!editing&&<Action onClick={save} disabled={busy}>Export report</Action>}
    </Head>
    {busy&&<div className="st-block pg-line" role="status">Checking bounds…<Action onClick={c.cancel}>Cancel</Action></div>}
    {error&&<div className="st-block" role="alert">{error} {current&&"The previous result is unchanged."}</div>}
    {!sheet&&!busy&&<div className="st-block st-list">
      <p>Use fixed affine rates with stocks or finite lag stages. For nonlinear responses, simulate a disturbance.</p>
      <div className="st-actions"><Action onClick={()=>void c.run({book:a.book})}>Retry</Action>
        <Action onClick={()=>change("Response")}>Shock response</Action></div>
      <a href="https://docs.admetos.si/pipes/lab#/studio?example=rework&view=stability&panel=propagation"
        target="_blank" rel="noopener noreferrer">Open Rework network</a>
    </div>}
    {trial&&p&&<div className="st-block pg-preview">
      <div className="pg-line">
        <div><h3>{title} · Preview</h3>
          <p>{imported?"Recomputed from file. Opening this system replaces the current draft.":current?.proof?
            verdict[current.proof.status]+" → "+verdict[p.status]+". The model is unchanged.":"The model is unchanged."}</p>
        </div>
        <div className="st-actions">
          <Action onClick={()=>{c.reset();top();}}>Discard preview</Action>
          {canWrite&&<Action primary onClick={apply} disabled={busy||!!error}>{imported?"Open model":"Use in model"}</Action>}
        </div>
      </div>
      {trial.before?.mode==="response"&&p.mode==="response"&&<Forecast before={trial.before} after={p}/>}
    </div>}
    {editing&&current&&<>
      {current.invalid&&<div className="st-block" role="alert">{current.invalid}</div>}
      <Edit s={current} busy={busy} send={submit} cancel={()=>{edit(undefined);c.reset();top();}}/>
    </>}
    {p&&!editing&&<Result key={p.expected} p={p} test={trial||busy?undefined:test} edit={trial?undefined:modify} top={top}/>}
  </div>;
}
