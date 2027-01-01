"use client";

import {useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {assemble,type Assembly} from "@/domain/studio/assemble";
import {modify} from "@/domain/studio/modes/compile";
import {pack,type Report} from "@/domain/studio/modes/receipt";
import type {Decision,Request} from "@/domain/studio/modes/study";
import {prettyUnit} from "@/domain/studio/evaluate";
import {Head,Field,saveFile} from "../controls";
import {message,useStudio} from "../context";
import {useInstalled} from "./control";
import {Checks,Reader} from "./detail";
import {loadName,Matrix} from "./matrix";
import "../propagation/propagation.css";
import "./modes.css";

export function InstalledModes(){
  const {a}=useStudio();
  const [stamp,set]=useState({a,n:0});
  if(stamp.a!==a)set({a,n:stamp.n+1});
  return <Review key={stamp.n} a={a}/>;
}

function Declarations({a,editable}:{a:Assembly;editable:boolean}){
  const {enter,update}=useStudio();
  const [active,select]=useState<string>();
  return <details className="st-block im-plans">
    <summary>Installed plans</summary>
    {Array.from(a.scopes.values()).filter(s=>s.definition.modes).map(s=>{
      const spec=s.definition.modes!;
      return <div className="im-install" key={s.path}>
        <div className="pg-line">
          <div><b>{s.path||s.name}</b>
            <small>{s.definition.id} · {spec.cases.length} cases · {new Set(spec.cases.map(v=>v.rank)).size} layouts</small>
          </div>
          <div className="st-actions">
            <Action onClick={()=>enter(s.path,"Structure")}>Structure</Action>
            {editable&&(active===s.path?<>
              <Action onClick={()=>select(undefined)}>Cancel</Action>
              <Action primary onClick={()=>update(()=>modify(a,s.path),"Removed modes from "+(s.path||s.name),"Modes","")}>Confirm removal</Action>
            </>:<Action onClick={()=>select(s.path)} aria-label={"Remove modes from "+(s.path||s.name)}>Remove</Action>)}
          </div>
        </div>
        {active===s.path&&<p>Remove the rule from this local occurrence. Other copies retain it. Undo restores it.</p>}
        <details><summary>Rules for {s.path||s.name}</summary>
          {spec.cases.map((v,i)=><div key={i} className="im-install">
            <b>{loadName(i)} · #{v.rank}</b>
            <small>{v.values.map((x,j)=>spec.basis[j].path+" = "+x+" "+prettyUnit(spec.basis[j].unit)).join(" · ")}</small>
            {v.assignment.map((j,k)=><span key={k}>{spec.sources[j]} → {spec.targets[k]}</span>)}
          </div>)}
        </details>
      </div>;
    })}
  </details>;
}

function Paging({s,run}:{s:Report;run:(q:Request)=>void}){
  const [start,edit]=useState(s.summary.start);
  return <div className="st-block pg-line im-paging">
    <div className="st-actions"><Field label="Start index" inputMode="numeric" value={start} maxLength={25} onChange={e=>edit(e.target.value)}/>
      <Action onClick={()=>run({...s.request,start})}>Go</Action></div>
    {s.summary.capped&&<small>Page limited by simulation work.</small>}
    {s.summary.next&&<Action onClick={()=>run({...s.request,start:s.summary.next!})}>Next from #{s.summary.next}</Action>}
  </div>;
}

function Study({s}:{s:Report}){
  const [id,select]=useState(()=>s.rows.find(v=>v.status==="miss"||v.status==="invalid")?.id??s.rows[0].id);
  const r=s.rows.find(v=>v.id===id)!;
  const choose=(v:Decision)=>select(v.id);
  const child={r,s,choose};
  const t=s.summary;
  const target=useRef<HTMLDivElement>(null);
  return <>
    <div className="pg-summary" role="status">
      <b>{t.tested} / {t.total} combinations</b>
      <span data-mark="clear">{t.pass} passing</span>
      <span data-mark={t.miss?"blocked":undefined}>{t.miss} misses</span>
      {!!(t.invalid+t.unchecked)&&<span data-mark="blocked">{t.invalid+t.unchecked} unresolved</span>}
      {t.complete?<><span>{t.clear} clear</span><span>{t.conditional} with overlap</span></>:<span data-mark="conditional">Partial study</span>}
    </div>
    <div className="im-columns">
      <div className="im-left">
        <Matrix {...child}/>
        <div className="st-block im-copies">
          <div className="pg-line"><h3>Installed copies · #{r.id}</h3>
            <Action onClick={()=>target.current?.scrollIntoView({block:"start"})}>See checks</Action></div>
          {s.list.map(({path,definition,spec},i)=>{
            const item=spec.cases[r.cases[i]];
            return <div className="im-point" key={path}>
              <span>{path||definition}<small>{definition}</small></span>
              <div><span>{loadName(r.cases[i])} · layout #{item.rank}</span>
                <small>{r.localFailures[i]===undefined?"Unresolved":r.localFailures[i]+" local measurement misses"}</small></div>
            </div>;
          })}
          <small>{t.instances} copies · {t.definitions} source definitions · {t.readings} readings · cost {t.cost}</small>
        </div>
        <Reader key={r.id} {...child}/>
      </div>
      <div ref={target}><Checks key={r.id} {...child}/></div>
    </div>
    <div className="st-block"><small>Both time steps are checked on the assembled system. The closest clear case changes the fewest local loads. No active links change. Test only the modeled settings and errors.</small></div>
  </>;
}

function Review({a}:{a:Assembly}){
  const {load,change,notify}=useStudio();
  const {guest}=useCloud(),{role}=useShell();
  const allowed=guest||canEdit(role);
  const enabled=a.book.definitions.some(d=>d.modes);
  const {current,trial,pending,error,run,discard}=useInstalled(a,enabled);
  const file=useRef<HTMLInputElement>(null),root=useRef<HTMLDivElement>(null);
  const sheet=trial??current,s=sheet?.report;
  function download(){
    if(!sheet||pending)return;
    try{saveFile("fabric1-installed-"+sheet.report.expected.slice(3,13)+".json",pack(assemble(sheet.book),sheet.report));}
    catch(e){notify(message(e),true);}
  }
  return <div className="st-scroll pg im" role="region" aria-label="Installed modes" aria-busy={!!pending} ref={root}>
    <Head title="Installed modes" detail="Test local startup rules in their enclosing system.">
      <Action onClick={()=>change("Structure")}>Structure</Action>
      {enabled&&<Action onClick={()=>change("Scale")}>Joint capacity</Action>}
      <Action onClick={()=>change("Wiring")}>Wiring</Action>
      {!trial&&<>
        <Action disabled={!!pending} onClick={()=>file.current?.click()} aria-label="Open installed study">Open</Action>
        <input ref={file} hidden type="file" accept=".json,application/json" aria-label="Installed study file"
          onChange={e=>{
            const next=e.target.files?.[0];
            e.target.value="";
            if(next&&!pending)void run({},next);
          }}/>
      </>}
      {sheet&&<Action disabled={!!pending} onClick={download} aria-label="Export installed study">Export</Action>}
    </Head>
    {pending&&<div className="st-block pg-line" role="status">{pending}<Action onClick={discard}>Cancel</Action></div>}
    {error&&<div className="st-block" role="alert">{error} {s&&"Showing the previous study."}</div>}
    {trial&&<div className="st-block pg-line pg-preview">
      <div><h3>Replayed study</h3><small>Open replaces the local draft. Undo restores it.</small></div>
      <div className="st-actions"><Action onClick={discard}>Discard preview</Action>
        {allowed&&<Action primary onClick={()=>{load(trial.book);change("Modes");discard();}}>Open model</Action>}</div>
    </div>}
    {!trial&&enabled&&<Declarations a={a} editable={allowed&&!pending}/>}
    {!trial&&!s&&!pending&&(enabled?<div className="st-block"><Action onClick={()=>run({})}>Retry study</Action></div>:
      <div className="st-block st-list"><h3>No mode sets</h3>
        <p>In Wiring, open Fallbacks and keep a complete plan with multiple load cases. Reuse it by inserting the saved system into another assembly.</p>
        <a href="https://docs.admetos.si/pipes/lab#/studio?example=twin&view=modes" target="_blank" rel="noopener noreferrer">Open Twin cooling yards in a new tab</a>
      </div>)}
    {current&&<div hidden={!!pending||!!trial}>
      {!current.report.summary.complete&&<Paging s={current.report} key={current.report.expected} run={q=>{void run(q);if(root.current)root.current.scrollTop=0;}}/>}
      <Study s={current.report} key={"p:"+current.report.expected}/>
    </div>}
    {trial&&!pending&&<Study s={trial.report} key={"trial:"+trial.report.expected}/>}
  </div>;
}
