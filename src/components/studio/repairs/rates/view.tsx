"use client";

import {calculation} from "@/components/studio/calculation";

import {useEffect,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Index,RepairModel} from "@/domain/studio/repairs/model";
import {reviewRates,type RateStudy} from "@/domain/studio/repairs/rates/review";
import {rateMetrics} from "../../../../../integrations/fabric1/repair-metrics.mjs";
import type {Log} from "../../../../../integrations/fabric1/clocks.mjs";
import type {Reply,Source,Task} from "./worker";
import {message} from "../../context";
import {saveFile,toggleList} from "../../controls";
import {pct,time} from "../plot";
import {RateTable,Validation,modes,type Mode,score,gain} from "./table";
import {Timeline} from "./timeline";
import "./rates.css";

type Entry={study:RateStudy;log?:Log;title:string};
type Loading={source:Source};
const save=(name:string,data:unknown)=>saveFile("fabric1-"+name+".json",JSON.stringify(data,null,2));

export function RatePanel({index,request,demo,apply}:{
  index:Index;request:string;demo:boolean;apply:(m:RepairModel)=>void;
}){
  const [job,load]=useState<Loading|null>(demo?{source:"Stable"}:null);
  const [mode,visit]=useState<Mode>("Failures");
  const [selected,pick]=useState(0);
  const [entry,replace]=useState<Entry>();
  const [changing,setChanging]=useState(false);
  const [error,warn]=useState("");
  const [coverage,choose]=useState("95");
  const file=useRef<HTMLInputElement>(null);
  const input=index.model;
  const parts=index.groups.flatMap(g=>g.causes);
  const {study,log,title}=entry??{};
  const s=study?.summary,e=study?.evidence;
  const interval=(Number(coverage)/100) as .90|.95|.99;
  useEffect(()=>{
    if(!job)return;
    let active=true;
    const {source}=job;
    const worker=calculation<Reply>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    function stop(error:string){
      if(!active)return;
      load(null);warn(error);
    }
    worker.onerror=reason=>stop(reason);
    worker.onmessage=async({data}:MessageEvent<Reply>)=>{
      if(!active)return;
      if("error" in data)return stop(data.error);
      try{
        const result=await reviewRates(index,request,data.evidence,interval);
        if(!active)return;
        replace({study:result,log:data.log,title:typeof source==="string"?source+" example":
          data.log?"Imported log":"Imported totals"});
        load(null);pick(0);visit("Failures");warn("");
      }catch(e){stop(message(e));}
    };
    const task:Task={source,request};
    worker.start(task);
    return ()=>{active=false;worker.terminate();};
  },[index,request,job,interval]);
  function start(source:Source){
    warn("");load({source});
  }
  async function updateCoverage(next:string){
    choose(next);
    if(!entry)return;
    setChanging(true);
    try{
      const result=await reviewRates(index,request,entry.study.evidence,(Number(next)/100) as .90|.95|.99);
      replace({...entry,study:result});warn("");
    }catch(e){warn(message(e));}finally{setChanging(false);}
  }
  async function metrics(){
    if(!e||!s)return;
    try{
      save("rate-metrics",await rateMetrics(e,request,index.groups,s.coverage));
    }catch{warn("Check the exposure evidence and try again.");}
  }
  function template(){
    save("clock-log",{format:"fabric1.clock-log.v1",request,basis:"synthetic",crews:input.crews,
      sizes:index.sizes,duration:48*3600000,split:24*3600000,initial:"?".repeat(parts.length),changes:[]});
  }
  const busy=!!job||changing;
  const altered=!!s&&s.coverage!==interval;
  return <section className="fcr" aria-label="Rate evidence">
    <div className="frr-padded fcr-top">
      <div className="frr-line">
        <div><h3>Rate evidence</h3><p>Fit rates on the first period. Check the proposal on later observations.</p></div>
        <div className="st-actions">
          <a className="ref" href="https://docs.admetos.si/pipes/repair-rates" target="_blank" rel="noreferrer">Guide</a>
          <Action onClick={template}>Log template</Action>
          <Action disabled={busy} onClick={()=>file.current?.click()}>Load evidence</Action>
          <input hidden aria-label="Import clock data" ref={file} type="file" accept=".json,application/json"
            onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)start(f);}}/>
        </div>
      </div>
      <div className="frr-line">
        <div className="fcr-samples">
          <div className="fcr-control" role="group" aria-label="Coverage">
            <span>Coverage</span>
            {["90","95","99"].map(v=><Action key={v} disabled={busy} aria-pressed={coverage===v}
              onClick={()=>void updateCoverage(v)}>{v}%</Action>)}
          </div>
          {demo&&<>
            <Action disabled={busy} onClick={()=>start("Stable")}>Stable example</Action>
            <Action disabled={busy} onClick={()=>start("Changed")}>Changed example</Action>
          </>}
          {job&&<Action onClick={()=>load(null)}>Cancel</Action>}
        </div>
        {study&&s&&<Action disabled={busy||altered||!s.changed} onClick={()=>apply(study.candidate)}>Try draft in study</Action>}
      </div>
      {busy&&<span role="status">Reading the observations on this device…</span>}
      {error&&<span role="alert" className="frr-alert">{error}{entry?" Showing the last valid result.":""}</span>}
      {altered&&!busy&&<p className="frr-alert">Showing {s!.coverage*100}% intervals. Load the source again for the new setting.</p>}
      {!entry&&!busy&&<p>Start with the template for this request. It uses ? for every initial state. Record all transitions in group order. An unobserved cause contributes no exposure.</p>}
      {s&&e&&<div className="fcr-context" data-source={e.basis}>
        <strong>{title}</strong><span>{e.basis==="synthetic"?"Synthetic data":"Marked as observed"}</span>
        <span>Fit {time(e.split/3600000)}</span><span>Later {time((e.duration-e.split)/3600000)}</span>
        <span>{e.changes.toLocaleString("en-US")} changes</span>
      </div>}
    </div>
    {s&&e&&study&&<>
      <div className="fcr-summary frr-padded">
        <div><small>Time observed</small><strong>{pct(s.fit.observed)}</strong><small>{time(s.fit.gap)} unknown</small></div>
        <div><small>Original outside range</small><strong>{s.flagged} of {s.clocks}</strong><small>{s.retained} held unchanged</small></div>
        <div><small>Events in fit</small><strong>{s.fit.failures} failures</strong><small>{s.fit.repairs} repairs</small></div>
        <div><small>Later period</small><strong data-preferred={s.validation}>{score[s.validation]}</strong><small>{gain(s.gain)} nats</small></div>
      </div>
      {s.coincident>0&&<p className="frr-alert frr-padded">{s.coincident} events share a timestamp. Check timing resolution and common causes.</p>}
      {toggleList(modes,mode,visit,"Measurement views")}
      {(mode==="Failures"||mode==="Repairs")&&<RateTable model={index} study={study}
        repairs={mode==="Repairs"} focus={selected} pick={pick}/>}
      {mode==="Later period"&&<Validation index={index} study={study}/>}
      {mode==="History"&&<div className="frr-padded">{log?
        <Timeline key={s.reference} log={log} parts={parts}/>:
        <p>Totals contain no event times. Load the original clock log to inspect individual windows.</p>}</div>}
      {mode==="Files"&&<div className="frr-padded fcr-export">
        <div className="frr-line">
          <h3>Review files</h3>
          <div className="st-actions">
            {log&&e.basis==="synthetic"&&title?.endsWith("example")&&<Action onClick={()=>save("clock-log",log)}>Save example log</Action>}
            <Action onClick={()=>save("clock-totals",e)}>Export totals</Action>
            <Action onClick={()=>save("draft-rates",study.candidate)}>Save draft</Action>
          </div>
        </div>
        <p>Only the totals are needed to repeat a review. They include time in each state, counts, crew limits and content references. Verify the references independently. Files do not certify their origin.</p>
        <div className="frr-line">
          <h3>MLflow</h3>
          <div className="st-actions">
            <a className="ref" href="https://docs.admetos.si/pipes/repair-tracking" target="_blank" rel="noreferrer">MLflow guide</a>
            <Action disabled={busy||altered} onClick={()=>void metrics()}>Export metrics</Action>
          </div>
        </div>
        <p>The local file includes rates, staffing, counts and exposure totals. It excludes identifiers and event times. Review it before sharing.</p>
        <div className="fcr-id">
          <span>Model request</span><code>{request}</code><span>Log</span><code>{e.log}</code>
          <span>Totals</span><code>{e.reference}</code>
        </div>
        <h3>Cause order</h3>
        <ol start={0}>{parts.map((key,i)=><li key={i}>{key}</li>)}</ol>
      </div>}
      <div className="frr-padded fcr-notes">
        <p>Intervals cover the {s.clocks} rates together under constant rates, interchangeable parts and observation independent of unseen events. Set coverage and split before collecting data.</p>
        <p>Check the later score and any gaps before trying a draft. Leaving this panel clears the loaded log. Trying a draft only changes the local study.</p>
      </div>
    </>}
    {!study&&!busy&&<div className="frr-padded fcr-export">
      <h3>Cause order · one entry per independent cause</h3>
      <ol start={0}>{parts.map((key,i)=><li key={i}>{key}</li>)}</ol>
      <code>{request}</code>
    </div>}
  </section>;
}
