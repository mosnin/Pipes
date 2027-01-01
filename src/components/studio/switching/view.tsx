"use client";
import {useLayoutEffect,useRef,useState} from "react";
import {Action,canEdit} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {useShell} from "@/components/shell/preferences";
import {bytes,certificate,encode} from "@/domain/studio/switching/record";
import type {Switching} from "@/domain/studio/format";
import {useStudio} from "../context";
import {CheckTabs} from "../checks";
import {Head,saveFile,toggleList} from "../controls";
import {useSwitching} from "./use-switching";
import {Curve,Regimes,Threshold} from "./plot";
import {Policy,Experiment} from "./policy";
import {Evidence} from "./evidence";
import {csv,fmt,label,color} from "./display";
import "./switching.css";

const tabs=["Handoffs","Holds","Proof","Policy","Replay"] as const;
type Tab=typeof tabs[number];
export function SwitchView({fixed,compare}:{fixed:()=>void;compare:()=>void}){
  const {a}=useStudio();
  const {guest}=useCloud();
  const {role}=useShell();
  const {data,busy,issue,warn,run,cancel}=useSwitching();
  const [tab,select]=useState<Tab>(a.book.switching?"Handoffs":"Policy");
  const input=useRef<HTMLInputElement>(null),scroll=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{scroll.current?.scrollTo({top:0});},[tab]);
  const r=data?.result,t=data?.trace;
  const live=!!busy;
  const at=r?.names.find(v=>v.path===r.scope);
  const detail=r?at?.name+" · "+r.states.length+(r.states.length===1?" state":" states")+" · "+r.edges+(r.edges===1?" transition":" transitions"):"Check the operating regimes and allowed transitions";
  const candidate=data?.canSave&&!issue&&(guest||canEdit(role));
  const solve=(plan:Switching,scope="")=>{
    select("Handoffs");
    run({kind:"solve",problem:{plan,scope}});
  };
  const title="switching-"+data?.file.expected.slice(4,12);
  const download=()=>{
    if(!data)return;
    const body=encode(certificate(data.file,data.result));
    if(new TextEncoder().encode(body).length>bytes)return warn("Use the compact replay for certificates above 2 MiB.");
    saveFile(title+"-certificate.json",body);
  };
  const test=()=>{if(r?.floor)solve(r.floor.plan,r.scope);};
  return <div ref={scroll} className="st-scroll iv fb swt" aria-busy={live}>
    <CheckTabs/>
    <Head title="Regime changes" detail={detail}>
      <input hidden ref={input} type="file" accept=".json" aria-label="Switching replay" disabled={live} onChange={async e=>{
        const f=e.target.files?.[0];e.target.value="";
        if(!f||busy)return;
        if(f.size>bytes)return warn("Open a switching file up to 2 MiB.");
        try{const text=await f.text();select("Handoffs");run({kind:"restore",text});}
        catch{warn("Could not read this switching file.");}
      }}/>
      <Action onClick={fixed}>Fixed settings</Action>
      <Action onClick={compare}>Compare responses</Action>
      <Action disabled={live} onClick={()=>input.current?.click()}>Open replay</Action>
      {data&&<Action disabled={live} onClick={()=>saveFile(title+".json",encode(data.file))}>Export replay</Action>}
      {data&&candidate&&<Action primary disabled={live} onClick={()=>run({kind:"save",file:data.file})}>Keep policy</Action>}
    </Head>
    {busy&&<div className="st-strip" role="status">Checking transitions…<Action onClick={cancel}>Cancel</Action></div>}
    {issue&&<p className="iv-warning" role="alert">{issue}{data?" The previous result is still visible.":""}</p>}
    {data&&r&&<>
      <div className="iv-nav">
        {toggleList(tabs,tab,select,"Switching analysis")}
        {tab==="Proof"?<Action disabled={live} onClick={download}>Export certificate</Action>:
          t&&tab==="Handoffs"?<Action disabled={live} onClick={()=>csv(t,r)}>Export CSV</Action>:null}
      </div>
      <div className="swt-status" aria-live="polite" data-tone={color(r)}>
        <strong>{label[r.outcome]}</strong>
        <span>{r.modes.filter(m=>m.verdict==="decaying").length} of {r.modes.length} fixed regimes decay</span>
        {r.witness&&<span>Mode gain &gt; {Math.floor(r.witness.bound.lower*10000)/10000}× per cycle</span>}
        {r.scope&&<span>Outside deviations held at zero</span>}
        {r.floor?<Action onClick={test} disabled={live}>Test {fmt(r.floor.hold,12)} {r.unit} floor</Action>:
          r.scope?<Action onClick={()=>solve(r.plan)} disabled={live}>Test full system</Action>:
          <Action onClick={()=>select(tab==="Proof"?"Handoffs":"Proof")}>{tab==="Proof"?"Show response":"Check evidence"}</Action>}
      </div>
      <div key={data.file.expected}>
        {tab==="Handoffs"&&<div className="swt-inspect">
          <Regimes r={r} busy={live} change={scope=>solve(r.plan,scope)} edit={()=>select("Policy")} details={()=>select("Holds")}/>
          <div className="iv-side">
            {data.warning&&<p role="alert" className="iv-warning">{data.warning}</p>}
            {t?<Curve key={data.file.expected+JSON.stringify([t.input,t.amplitude,t.repeats,t.curve.schedule])} r={r} t={t}
              adjust={()=>select("Replay")}/>:<div className="iv-note"><Action onClick={()=>select("Replay")}>Choose another cycle</Action></div>}
          </div>
        </div>}
        {tab==="Holds"&&<Threshold r={r} busy={live} test={test} edit={()=>select("Policy")}/>}
        {tab==="Proof"&&<Evidence r={r}/>}
        {tab==="Replay"&&<Experiment r={r} t={t} busy={live} simulate={trace=>{
          select("Handoffs");run({kind:"solve",problem:{plan:r.plan,scope:r.scope},trace});
        }}/>}
      </div>
    </>}
    {(tab==="Policy"||(!r&&!busy))&&<Policy key={data?.file.expected??"initial"} r={r} busy={live} solve={solve}/>}
  </div>;
}
