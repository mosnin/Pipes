"use client";
import {useMemo,useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {assemble,type Assembly} from "@/domain/studio/assemble";
import type {Request} from "@/domain/studio/wiring/compile";
import {starting,exportStudy,maxBytes,type Proof} from "@/domain/studio/wiring/record";
import {Head,saveFile,toggleList} from "../controls";
import {message,useStudio} from "../context";
import {useSearch} from "./control";
import {count,label,load,rank,score,tone} from "./format";
import {Bottleneck,Inspect} from "./matrix";
import {Candidates,Explain,Loads} from "./review";
import {Loops} from "./loops";
import {wiringProof} from "@/domain/studio/wiring/lean";
import {Setup} from "./setup";
import {sameContent} from "@/domain/studio/composition";
import {rotating} from "@/domain/studio/wiring/contingency";
import {Fallbacks} from "./fallbacks";
import type {WiringInput} from "../context";
import "../propagation/propagation.css";
import "./wiring.css";
import "./fallbacks.css";

const tabs=["Links","Matrix","Loops","Loads","Why","Fallbacks"] as const;
type Tab=typeof tabs[number];

export function Wiring(){
  const {a,scope,wiringInput}=useStudio();
  // A model revision gets its own worker. A result can never be offered
  // against a later undo, imported file or change of system.
  const [stamp,mark]=useState({a,id:0});
  if(stamp.a!==a)mark({a,id:stamp.id+1});
  return <Review key={stamp.id} a={a} path={scope.path} prior={wiringInput}/>;
}

function Review({a,path,prior}:{a:Assembly;path:string;prior?:WiringInput}){
  const {load:open,update,change,notify}=useStudio();
  const {guest,params}=useCloud(),{role}=useShell();
  const allowed=guest||canEdit(role);
  const [mode]=useState(()=>prior?!!prior.settings:params.get("panel")==="fallbacks");
  const rotation=useMemo(()=>!path?rotating(a):undefined,[a,path]);
  const [q]=useState(()=>prior?.request??(mode&&rotation||starting(a,path)));
  const [initial]=useState(()=>prior||q.sources.length&&q.targets.length&&q.sources.length<=12&&q.targets.length<=12?
    {book:a.book,request:q}:undefined);
  const {current,trial,busy,progress,error,search,cancel,clear}=useSearch(initial);
  const [editing,edit]=useState(false);
  const [attempt,keep]=useState<Request>();
  const [id,pick]=useState<{p:Proof;rank:number}>();
  const [picked,view]=useState<Tab>(mode?"Fallbacks":"Links");
  const sheet=trial??current,p=sheet?.proof,checked=trial?.preview;
  const imported=trial&&!checked;
  const [replayTab,inspectFile]=useState<{p:Proof;tab:Tab}>();
  const shown=sheet?.report?(replayTab?.p===sheet.proof?replayTab.tab:"Fallbacks"):picked;
  const c=p?.candidates.find(r=>r.rank===(checked?.rank??(id&&id.p===p?id.rank:undefined)))??p?.candidates[0];
  const file=useRef<HTMLInputElement>(null),root=useRef<HTMLDivElement>(null);
  const top=()=>{if(root.current)root.current.scrollTop=0;};
  const visible=!!p&&!editing;
  function run(request:Request){
    keep(request);edit(false);pick(undefined);top();
    void search({book:a.book,request});
  }
  function choose(row:{rank:number}){
    if(!busy&&!checked&&p)pick({p,rank:row.rank});
  }
  function exportFile(){
    if(!p||!sheet||busy)return;
    try{saveFile("fabric1-wiring-"+p.expected.slice(3,13)+".json",exportStudy(assemble(sheet.book),p));}
    catch(e){notify(message(e),true);}
  }
  function lean(){
    if(!p||busy)return;
    try{saveFile("Wiring.lean",wiringProof(p,c?.rank),"text/plain");}
    catch(e){notify(message(e),true);}
  }
  function read(f?:File){
    if(!f||busy)return;
    keep(undefined);edit(false);top();
    void search(async()=>{
      if(f.size>maxBytes)throw Error("Choose a wiring study up to 3 MiB.");
      return {text:await f.text()};
    },"Replaying file");
  }
  function review(){
    if(!p||!c||busy||trial||!allowed||c.status!=="pass")return;
    top();
    void search({book:a.book,request:p.request,check:{rank:c.rank,expected:p.expected}},"Rechecking layout");
  }
  function apply(){
    if(!trial||busy||!allowed||error)return;
    if(checked){
      if(!update(()=>checked.book,"Applied wiring #"+checked.rank,"Structure",trial.proof.request.scope))return;
    }else{
      open(trial.book,undefined,undefined,{request:trial.proof.request,settings:trial.report?.plan.settings});change("Wiring");
    }
    clear();
  }
  const modify=busy||trial?undefined:run;
  const objective=p?.request.objective;
  const summary=p?.summary;
  const system=useMemo(()=>imported&&sheet?assemble(sheet.book):a,[imported,sheet,a]);
  const goal=objective?system.goals[objective.reading]:undefined;
  const plans=!!c&&!checked&&shown==="Fallbacks";
  function section(t:Tab){
    if(sheet?.report)inspectFile({p:sheet.proof,tab:t});
    else view(t);
  }
  return <div className="st-scroll pg fw" ref={root} role="region" aria-label="Wiring study" aria-busy={!!busy}>
    <Head title="Wiring" detail={((p?.request.scope??q.scope)||sheet?.book.definitions.find(d=>d.id===sheet.book.root)?.name||a.root.name)+" · Signal connections"}>
      <Action onClick={()=>change("Structure")}>Structure</Action>
      {!trial&&a.book.definitions.some(d=>d.modes)&&<Action onClick={()=>change("Modes")}>Installed modes</Action>}
      {!trial&&<>
        <Action disabled={!!busy} onClick={()=>file.current?.click()} aria-label="Open wiring study">Open</Action>
        <input type="file" hidden ref={file} aria-label="Wiring file" accept=".json,application/json"
          onChange={e=>{read(e.target.files?.[0]);e.target.value="";}}/>
      </>}
      {visible&&<Action disabled={!!busy} aria-label="Export wiring study" onClick={exportFile}>Export</Action>}
      {visible&&!trial&&<Action disabled={!!busy} onClick={()=>{edit(true);top();}}>Configure</Action>}
    </Head>
    {busy&&<div className="st-block pg-line" role="status">{busy} {progress??"…"}<Action onClick={cancel}>Cancel</Action></div>}
    {error&&<div className="st-block" role="alert">{error} {p&&"Showing the previous study."}</div>}
    {(editing||!p&&!busy)&&<>
      {!p&&<div className="st-block">
        <h3>Find connections between components</h3>
        <p>Select sibling outputs and open inputs. Fabric1 compares legal layouts against the full system, including its parent checks.</p>
        <a href="https://docs.admetos.si/pipes/lab#/studio?example=yard&view=wiring" target="_blank" rel="noopener noreferrer">Open Cooling yard in a new tab</a>
      </div>}
      <Setup a={a} request={(error&&attempt)||p?.request||q} run={run} close={p?()=>edit(false):undefined}/>
    </>}
    {visible&&summary&&sheet&&<>
      {trial&&<div className="st-block pg-line pg-preview">
        <div><h3>{checked?"Reviewed draft #"+checked.rank:"Replayed file"}</h3>
          <small>{checked?"Applying changes this occurrence in the local draft.":"Opening replaces the local draft. Undo restores it."}</small>
          {checked&&<details><summary>Candidate identity</summary>{checked.checked}</details>}
        </div>
        <div className="st-actions">
          <Action onClick={()=>{clear();view("Links");}}>Discard preview</Action>
          {allowed&&<Action primary disabled={!!busy||!!error} onClick={apply}>{checked?"Apply to draft":"Open model"}</Action>}
        </div>
      </div>}
      <div className="pg-summary" role="status">
        <b data-pg={summary.passes?"good":"warn"}>{summary.passes} passing{plans?" all loads":""}</b>
        <span>{count(summary.sampled)} / {count(summary.total)} tested</span>
        <span>{summary.complete?"Complete":"Partial"}{summary.capped?" · compute limit":""}</span>
        <span>{p.request.loads.length+1} load cases</span>
        {!!summary.invalid&&<span>{summary.invalid} invalid</span>}
        {!!summary.unchecked&&<span>{summary.unchecked} unchecked</span>}
      </div>
      <Bottleneck p={p}/>
      {c&&!checked&&<>
        {plans&&<div className="pg-nav">{toggleList(tabs,shown,section,"Wiring views")}</div>}
        <Fallbacks key={sheet.report?.policy??p.expected} a={system} p={p} active={plans} busy={!!busy} editable={allowed&&!trial}
          preset={sheet.report?.plan.settings??(prior?.settings&&sameContent(p.request,q)&&!trial?prior?.settings:undefined)}
          replay={sheet.report?.policy} choose={r=>{choose({rank:r});section("Links");top();}}
          rotate={!trial&&rotation&&!sameContent(rotation,p.request)?()=>run(rotation):undefined}/>
      </>}
      {!plans&&<div className="fw-layout" data-empty={!c}>
        {c&&!checked&&<Candidates p={p} c={c} select={choose} modify={modify}/>}
        <div className="fw-body" data-solo={!!checked}>
          {c&&<>
            <div className="st-block fw-head">
              <div className="pg-line">
                <h3>{rank(c)} · <span data-pg={tone(c.status)}>{label[c.status]}</span>{c.objective!==undefined&&" · "+score(c)}</h3>
                {allowed&&c.status==="pass"&&!trial&&<Action primary disabled={!!busy} onClick={review}>Review draft</Action>}
              </div>
              <small>{goal?goal.name+" · "+(objective?.direction==="min"?"Minimize maximum":"Maximize minimum"):"Checks only"}
                {c.worst!==undefined?" · "+load(p.request,c.worst):""}</small>
              {c.issue&&<p data-pg="warn">{c.issue}</p>}
            </div>
            <div className="pg-nav">{toggleList(checked?tabs.filter(v=>v!=="Fallbacks"):tabs,shown,section,"Wiring views")}</div>
          </>}
          {(!c||shown==="Links"||shown==="Matrix")&&<Inspect p={p} c={c} key={p.expected+":"+c?.rank+":"+shown}
            select={choose} modify={modify} readOnly={!!checked} links={shown==="Links"}/>}
          {c&&shown==="Loops"&&<Loops p={p} c={c} key={p.expected+":"+c.rank} book={sheet.book}/>}
          {c&&shown==="Loads"&&<Loads p={p} c={c} book={sheet.book}/>}
          {(!c||shown==="Why")&&<div className="st-block pg-line">
            <span>{c?"Check the assignment and its forcing locks.":"Check that no legal assignment exists."}
              <small>Lean 4 verifies the finite connection table only. Indices start at zero.</small>
            </span>
            <Action onClick={lean} disabled={!!busy}>Lean proof</Action>
          </div>}
          {c&&shown==="Why"&&<Explain p={p} c={c} select={choose} modify={modify} readOnly={!!checked}/>}
        </div>
      </div>}
    </>}
  </div>;
}
