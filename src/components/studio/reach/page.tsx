"use client";
import {useLayoutEffect,useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import type {Proof} from "@/domain/studio/reach/record";
import {useStudio} from "../context";
import {Head,saveFile,toggleList} from "../controls";
import {useHistory} from "../load-control";
import {at,status,tone,type Grid} from "./format";
import {Inspect} from "./inspect";
import {Forecast,Method,SearchGrid} from "./review";
import "../propagation/propagation.css";
import "./reach.css";

const tabs=["Replay","Peaks","Settings","Evidence"] as const;
type Tab=typeof tabs[number];
const size=3*1024*1024;

function Clock({p,choose,busy}:{p:Proof;choose?:(grid:Partial<Grid>)=>void;busy:boolean}){
  const {count,refine}=p.grid;
  const room=count<4096&&count*2*p.states.length**3<=1_500_000;
  return <div className="pg-line lh-grid">
    <div>
      <b><span className="lh-wide">{count} cells · </span>{at(p,1)} {p.unit} <span className="lh-wide">each</span><span className="lh-mobile">steps</span></b>
      <small><span className="lh-wide">Checked through </span>{at(p,count)} {p.unit}<span className="lh-wide">{p.tail?" with a tail bound":" · finite interval"}</span><span className="lh-mobile"> horizon</span></small>
    </div>
    {choose&&<div className="st-actions">
      {refine<5&&room&&<Action disabled={busy} onClick={()=>choose({count:count*2,refine:refine+1})}
        title="Double resolution over the same interval">Refine</Action>}
      {room&&<Action disabled={busy} onClick={()=>choose({count:count*2})}>Double horizon</Action>}
      {!room&&refine<5&&<Action disabled={busy} onClick={()=>choose({refine:refine+1})}>Halve step and horizon</Action>}
      {(refine||count!==(p.states.length>14?256:512))?
        <Action disabled={busy} onClick={()=>choose({refine:0,count:p.states.length>14?256:512})}>Reset grid</Action>:null}
    </div>}
  </div>;
}

export function Histories({feedback,back}:{feedback:()=>void;back:()=>void}){
  const {a,load,change,update,notify,historyInput}=useStudio();
  const {guest}=useCloud(),{role}=useShell();
  const allowed=guest||canEdit(role);
  const file=useRef<HTMLInputElement>(null),root=useRef<HTMLDivElement>(null);
  const [exact,toggle]=useState(false),[tab,select]=useState<Tab>("Replay");
  const c=useHistory(a.book,historyInput);
  const {current,trial,error,busy}=c;
  const sheet=trial??current,p=sheet?.proof;
  const top=()=>root.current?.scrollTo({top:0});
  useLayoutEffect(()=>{root.current?.scrollTo({top:0});},[tab,trial]);
  const jump=select;
  function exportFile(){
    if(!sheet||!p)return;
    const detail={format:p.format,book:sheet.book,proof:p,input:{grid:p.grid,search:p.search}};
    const text=JSON.stringify(detail);
    if(new TextEncoder().encode(text).length>size)return notify("The record exceeds the replay limit. Choose a smaller grid.",true);
    saveFile("load-history-"+p.expected.slice(3,11)+".json",text);
  }
  function open(f?:File){
    if(!f||busy)return;
    jump("Replay");
    void c.run(async()=>{
      if(f.size>size)throw Error("Choose a history file up to 3 MiB.");
      return {text:await f.text()};
    },"Imported history");
  }
  function test(){
    if(!p?.search||!p.run?.pick||busy||trial)return;
    const {path,from,value}=p.run.pick;
    jump("Replay");
    void c.run({book:a.book,choice:{grid:p.grid,base:p.source,search:p.search,expected:p.expected}},path+" · "+from+" → "+value);
  }
  function useDraft(){
    if(!trial||busy||error||!allowed)return;
    const input={grid:trial.proof.grid,search:trial.proof.search};
    if(!trial.before){load(trial.book,undefined,input);change("Stability");}
    else if(!update(()=>trial.book,c.title,"Stability","",input))return;
    c.reset();jump("Replay");
  }
  function choose(grid:Partial<Grid>){
    if(!p||busy||trial)return;
    top();
    void c.run({book:a.book,input:{grid:{...p.grid,...grid}}});
  }
  const modify=trial?undefined:choose;
  return <div className="st-scroll pg lh" role="region" aria-label="Load histories" ref={root} aria-busy={busy}>
    <Head title="Load histories" detail={a.root.name+" · Time-varying disturbances"}>
      <Action onClick={back}>Stability</Action>
      {!trial&&<>
        <Action aria-label="Feedback propagation" onClick={feedback}><span className="lh-wide">Feedback propagation</span><span className="lh-mobile">Loads</span></Action>
        <Action aria-label="Open history" onClick={()=>file.current?.click()} disabled={busy}>Open<span className="lh-wide">history</span></Action>
        <input ref={file} hidden type="file" accept=".json,application/json" aria-label="Load history file"
          onChange={e=>{open(e.currentTarget.files?.[0]);e.currentTarget.value="";}}/>
      </>}
      {p&&<Action aria-label="Export history" onClick={exportFile} disabled={busy}>Export<span className="lh-wide">history</span></Action>}
    </Head>
    {busy&&<div className="pg-line st-block" role="status">Bounding signed rates…<Action onClick={c.cancel}>Cancel</Action></div>}
    {error&&<div className="st-block" role="alert">{error} {current&&"The previous result is unchanged."}</div>}
    {!sheet&&!busy&&<div className="st-block st-list">
      <p>Use 1 to 16 fixed affine states. Set rate and deviation limits in Feedback propagation.</p>
      <div className="st-actions"><Action onClick={feedback}>Review loads</Action>
        <Action onClick={()=>void c.run({book:a.book})}>Retry</Action></div>
      <a href="https://docs.admetos.si/pipes/lab#/studio?example=drift&view=stability&panel=histories"
        target="_blank" rel="noopener noreferrer">Open Rotating frames</a>
    </div>}
    {trial&&p&&<div className="st-block pg-preview">
      <div className="pg-line">
        <div><h3>{c.title} · Preview</h3>
          <p>{trial.before?"Rebuilt and checked every monitored limit. The draft is unchanged.":"Recomputed from file. Opening this system replaces the current draft."}</p>
        </div>
        <div className="st-actions">
          <Action onClick={()=>{c.reset();jump(trial.before?"Settings":"Replay");}}>Discard preview</Action>
          {allowed&&<Action primary onClick={useDraft} disabled={busy||!!error}>{trial.before?"Use in model":"Open model"}</Action>}
        </div>
      </div>
      {trial.before&&<details><summary>Compare all {p.states.length} coordinates</summary>
        <Forecast p={trial.before} values={p.states.map(r=>r.peak)} exact={exact}/></details>}
    </div>}
    {p&&<>
      <div className="pg-summary" role="status">
        <b data-pg={tone(p.status)}>{status[p.status]}</b>
        <span className="lh-wide">{p.states.filter(r=>r.limit).length} monitored</span>
        <span>{p.states.filter(r=>r.status==="breach").length} can breach</span>
        {!!p.changing.length&&<span>{p.changing.length} {p.changing.length===1?"needs":"need"} varying input</span>}
        {!!p.plan.options.length&&!trial&&p.status!=="within"&&tab!=="Settings"&&<Action className="lh-wide" onClick={()=>jump("Settings")}>Compare settings</Action>}
      </div>
      <div className="pg-nav pg-line">
        {toggleList(tabs,tab,jump,"Load history views")}
        <Action aria-pressed={exact} onClick={()=>toggle(!exact)}>{exact?"Decimals":"Fractions"}</Action>
      </div>
      <Clock p={p} choose={modify} busy={busy}/>
      <div key={p.expected}>
        {(tab==="Replay"||tab==="Peaks")&&<Inspect p={p} exact={exact} envelope={tab==="Peaks"} choose={modify} busy={busy}/>}
        {tab==="Settings"&&<SearchGrid p={p} exact={exact} busy={busy} edit={trial?undefined:feedback}
          test={trial?undefined:test} search={trial?undefined:search=>{top();void c.run({book:a.book,input:{grid:p.grid,search}});}}/>}
        {tab==="Evidence"&&<Method p={p} exact={exact}/>}
      </div>
    </>}
  </div>;
}
