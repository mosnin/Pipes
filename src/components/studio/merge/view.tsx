"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {ChevronRight} from "@/components/ui/icon";
import {Head,Menu,saveFile,toggleList} from "../controls";
import type {Sheet} from "./worker";
import {useReview,type Controller,type Library} from "./use-merge";
import {Sources,OpenFile} from "./sources";
import {Lanes,TITLES,fmt} from "./shared";
import {Resources} from "./resources";
import {Events} from "./events";
import {Replay} from "./signals";
import {Edits} from "./edits";
import {Alternatives} from "./alternatives";
import {Decision} from "./decision";
import "./review.css";

const tabs=["Overview","Changes","Resources","Events","Signals","Targets","Alternatives","Decision"] as const;
type Tab=typeof tabs[number];

const amount=(n:number,unit:string)=>n+" "+unit+(n===1?"":"s");

function Overview({sheet:s,view}:{sheet:Sheet;view:(t:Tab)=>void}){
  const r=s.outcome;
  if(!r)return null;
  const grid=r.replay.grids[0],lang=r.language;
  const over=r.pools.filter(p=>(p.entries[3]?.margin??0)<0);
  const sample=over[0]??r.pools[0];
  const peak=Math.max(1,...(sample?.entries??[]).flatMap(e=>e?[e.limit,e.peak]:[]));
  const rows:[Tab,string,string,boolean][]=[
    ["Changes","Field changes",amount(s.rows.length,"edit")+" · "+amount(s.conflicts,"conflict")+" · "+amount(Object.keys(s.file.picks).length,"choice"),false],
    ["Resources","Resource limits",over.length?over.length+" over capacity":amount(r.pools.length,"pool")+" · "+amount(r.controls.length,"setting"),!!over.length],
    ["Events","Event sequences",lang?amount(lang.witnesses.length,"example")+" · "+amount(lang.states,"state")+(lang.closed?"":" · incomplete"):"No state machines",!!lang&&lang.status!=="preserved"],
    ["Signals","Signal changes",grid?grid.changed+" of "+grid.signals.length+" signals differ":r.replay.reason??"No numerical replay",["different","unknown"].includes(r.replay.status)],
    ["Targets","Original targets",grid?amount(grid.measures.length,"measurement")+" · "+grid.measures.filter(m=>m.passes[3]===false).length+" failed":"No measurements",!!grid?.measures.some(m=>m.passes[3]===false)]
  ];
  return <>
    <div className="rv-dual">
      <section>
        <div className="rv-row"><h3>Review findings</h3><span>{r.flags.length} {r.flags.length===1?"needs":"need"} attention</span></div>
        {rows.map(([tab,name,detail,warn])=>
          <SurfaceButton surface="revisionLine" key={tab} onClick={()=>view(tab)}>
            <span className="rv-item"><strong>{name}</strong></span>
            <span data-flag={warn||undefined}>{detail}</span><ChevronRight/>
          </SurfaceButton>)}
      </section>
      <section className="rv-side">
        {sample?<><div className="rv-row"><h3>{sample.name}</h3><span>{sample.comparable?sample.unit:"Different units or scope"}</span></div>
          <div className="rv-bars" role="group" aria-label="Demand and capacity">
            {sample.entries.map((e,i)=><div className="rv-bar" key={i} data-flag={!!e&&e.margin<0||undefined}>
              <span>{TITLES[i]}</span>
              <div className="rv-track" aria-hidden="true">{e&&sample.comparable&&<>
                <i style={{width:100*Math.min(e.limit,e.peak)/peak+"%"}}/>
                {e.margin<0&&<em style={{left:100*e.limit/peak+"%",width:-100*e.margin/peak+"%"}}/>}
                <b style={{left:100*e.limit/peak+"%"}}/>
              </>}</div>
              <strong>{e?fmt(e.peak)+" / "+fmt(e.limit):"—"}</strong>
            </div>)}
          </div>
          <div className="rv-row rv-wrap"><span>Peak demand / limit</span>
            <Action onClick={()=>view("Resources")}>Inspect settings</Action></div>
          {sample.jointOverrun&&<p className="st-block">Both drafts fit separately. Together they exceed the shared limit by <b>{fmt(-sample.entries[3]!.margin)} {sample.unit}</b>.</p>}
        </>:<div className="st-block st-list">
          <h3>Evidence scope</h3>
          <p>{lang?lang.expanded+" event states explored. ":""}{grid?grid.samples+" signal samples compared. ":""}No resource pools declared.</p>
          <Action onClick={()=>view("Changes")}>Review field choices</Action>
        </div>}
      </section>
    </div>
    <div className="rv-row rv-wrap">
      <div className="rv-item"><strong>Compare alternatives</strong>
        <small>Find which changes can work together and what it costs to withdraw others.</small></div>
      <Action onClick={()=>view("Alternatives")}>{s.study?"View alternatives":"Find alternatives"}</Action>
    </div>
    {lang?.witnesses[0]&&<div className="rv-row rv-wrap">
      <div className="rv-item"><strong>{lang.witnesses[0].actual[3]?"New sequence":"Lost sequence"}</strong>
        <small>{lang.witnesses[0].events.slice(0,5).join(" → ")||"Initial condition"}{lang.witnesses[0].events.length>5?" …":""}</small></div>
      <Action onClick={()=>view("Events")}>Trace events</Action>
    </div>}
  </>;
}

function ReviewBody({sheet:s,library,controller:c}:{sheet:Sheet;library:Library;controller:Controller}){
  const [tab,view]=useState<Tab>(()=>s.study||(c.alternatives&&s.outcome&&!Object.keys(s.file.picks).length)?"Alternatives":s.outcome?"Overview":"Changes");
  const active=s.outcome?tab:"Changes";
  const base=s.file.books[0];
  const scenarios=base.scenarios?.filter(x=>s.file.books.every(b=>b.scenarios?.some(y=>y.id===x.id)))??[];
  const title=base.definitions.find(d=>d.id===base.root)!.name;
  const label=s.pending?s.pending+" unresolved":s.error?"Invalid combination":s.outcome?.flags.length?"Review needed":"Checks complete";
  return <>
    <Head title="Version review" detail={title+" · "+amount(s.editCount,"change")}>
      <Action disabled={c.busy||library.busy} onClick={()=>c.choose(true)}>Choose versions</Action>
      <OpenFile controller={c}/>
      <Action disabled={c.busy} onClick={()=>saveFile("fabric1-review.json",JSON.stringify(s.file))}>Export review</Action>
      {active!=="Decision"&&<Action disabled={c.busy||!s.candidate} primary onClick={()=>view("Decision")}>Save draft</Action>}
    </Head>
    <Lanes sheet={s}/>
    <div className="rv-row rv-tabs">
      {toggleList(s.outcome?tabs:["Changes"] as const,active,view,"Version checks")}
      <span data-flag={!!(s.pending||s.error||s.outcome?.flags.length)||undefined}>{label}</span>
    </div>
    {s.pending>0&&<p className="st-block" role="status">Choose a version for each conflict. Evidence will run when all choices are resolved.</p>}
    {s.error&&<p className="st-block" role="alert">{s.error} Adjust the related edits below.</p>}
    {scenarios.length>0&&["Overview","Signals","Targets"].includes(active)&&<div className="rv-row">
      <Menu label="Replay scenario" options={[{value:"-",label:"Model only"},...scenarios.map(x=>({value:x.id,label:x.name}))]}
        value={s.file.scenario??"-"} disabled={c.busy} choose={v=>void c.run({books:s.file.books,picks:s.file.picks,scenario:v==="-"?undefined:v})}/>
    </div>}
    {active==="Overview"&&<Overview sheet={s} view={view}/>}
    {active==="Changes"&&<Edits sheet={s} controller={c}/>}
    {s.outcome&&active==="Resources"&&<Resources result={s.outcome}/>}
    {s.outcome&&active==="Events"&&<Events result={s.outcome}/>}
    {s.outcome&&(active==="Signals"||active==="Targets")&&<Replay result={s.outcome} targets={active==="Targets"}/>}
    {active==="Alternatives"&&<Alternatives key={s.outcome?.expected} sheet={s} controller={c}/>}
    {active==="Decision"&&<Decision key={s.outcome?.expected} sheet={s} controller={c} library={library}/>}
  </>;
}

export function MergeReview({library}:{library:Library}){
  const c=useReview(library);
  return <div className="st-scroll rv" aria-busy={c.busy} role="region" aria-label="Version review">
    {c.issue&&<p className="st-block" role="alert">{c.issue}</p>}
    {c.busy&&<div className="rv-row rv-working" role="status">Checking versions…<Action onClick={c.cancel}>Cancel check</Action></div>}
    {c.select||(!c.sheet&&!c.busy)?<Sources controller={c} library={library}/>:c.sheet&&
      <ReviewBody key={c.sheet.stamp+(c.sheet.study?.reference??"")} sheet={c.sheet} library={library} controller={c}/>}
  </div>;
}
