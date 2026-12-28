"use client";
import { useRef, useState } from "react";
import { Action, canEdit } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { useShell } from "@/components/shell/preferences";
import { sameContent } from "@/domain/studio/composition";
import { bytes } from "@/domain/studio/recourse/record";
import type { Recourse } from "@/domain/studio/format";
import { CheckTabs } from "../checks";
import { useStudio } from "../context";
import { Head, saveFile, toggleList } from "../controls";
import { fraction } from "../invariance/display";
import { HandOff } from "./handoff";
import { Compare } from "./compare";
import { Reports } from "./reports";
import { Proof } from "./proof";
import { Plan } from "./plan";
import { useSignals } from "./use-signals";
import "../invariance/limits.css";
import "./signals.css";

const tabs=["Compare","Readings","Proof","Plan","Project"] as const;
type Tab=typeof tabs[number];
export function SignalView(){
  const {a}=useStudio();
  const {guest,params}=useCloud();
  const {role}=useShell();
  const {data,busy,issue,warn,run,cancel}=useSignals();
  const [exact,show]=useState(false);
  const [tab,select]=useState<Tab>(params.get("panel")==="round"?"Project":"Compare");
  const [sent,set]=useState<Recourse>();
  const input=useRef<HTMLInputElement>(null);
  const root=useRef<HTMLDivElement>(null);
  const installed=a.book.recourse;
  const s=data?.result;
  const plan=s?.plan;
  const fixed=s?.trials[0];
  const draft=!!s&&!sameContent(installed,plan);
  const saveable=draft&&!issue&&!busy&&(guest||canEdit(role));
  const active=sent&&!busy&&!issue&&plan&&sameContent(sent,plan)?"Compare":tab;
  const view=(v:Tab)=>{select(v);set(undefined);};
  const fmt=(v:Parameters<typeof fraction>[0])=>fraction(v,exact);
  const reset=()=>root.current?.scrollTo({top:0});
  const focus=(t:Tab)=>{view(t);reset();};
  return <div ref={root} className="st-scroll iv sig" aria-busy={!!busy}>
    <CheckTabs/>
    <Head title="Signal planning" detail={s?s.channels.length+" signals · "+s.controls.length+" controls · "+
      (draft?"Trial plan":"Installed plan"):"Choose what each controller can observe."}>
      <input type="file" ref={input} hidden aria-label="Signal replay file" accept=".json,application/json" onChange={async e=>{
        const file=e.target.files?.[0];
        e.target.value="";
        if(!file)return;
        if(file.size>bytes)return warn("Choose a replay file up to 512 KiB.");
        try{
          const text=await file.text();
          view("Compare");
          run({kind:"restore",text});
        }catch{warn("Could not open this replay.");}
      }}/>
      <Action disabled={!!busy} onClick={()=>input.current?.click()}>Open replay</Action>
      {data&&<Action disabled={!!busy} onClick={()=>saveFile("signal-"+data.file.expected.slice(4,12)+".json",JSON.stringify(data.file))}>Export replay</Action>}
      {data&&saveable&&active!=="Plan"&&active!=="Project"&&<Action primary onClick={()=>run({kind:"save",file:data.file})}>Keep plan</Action>}
    </Head>
    {busy&&<div className="st-strip" role="status">Checking every affordable signal set…<Action onClick={cancel}>Cancel</Action></div>}
    {issue&&<p role="alert" className="iv-warning">{issue}{data?" Showing the last completed analysis.":""}</p>}
    {data&&s&&<>
      <dl className="iv-facts" aria-live="polite">
        <div><dt>Signal sets</dt><dd>{s.trials.length}</dd></div>
        <div data-bad={fixed?.status==="infeasible"}><dt>Fixed cost</dt><dd>{fixed?.status==="optimal"?fmt(fixed.total):"Conflict"}</dd></div>
        <div data-bad={!s.winner}><dt>Best total</dt><dd>{s.winner?fmt(s.winner.total):"No plan"}</dd></div>
        <div><dt>Savings per decision</dt><dd>{s.savings?fmt(s.savings):"—"}</dd></div>
      </dl>
      <div className="iv-nav">
        {toggleList(tabs,active,view,"Signal analysis")}
        <Action aria-pressed={exact} onClick={()=>show(!exact)}>{exact?"Decimals":"Fractions"}</Action>
      </div>
      <div key={data.file.expected}>
        {active==="Compare"&&<Compare s={s} exact={exact} busy={!!busy} inspect={inspect=>{
          if(inspect!==s.trial.key){view("Compare");run({kind:"solve",plan,inspect});}
        }} rules={()=>focus("Readings")} proof={()=>focus("Proof")}/>}
        {active==="Readings"&&<Reports s={s} exact={exact}/>}
        {active==="Project"&&<HandOff data={data} exact={exact} busy={!!busy||!!issue} draft={draft} keep={()=>run({kind:"save",file:data.file})}/>}
        {active==="Proof"&&<Proof s={s} exact={exact}/>}
      </div>
    </>}
    {!data&&!busy&&<p className="iv-note">Use joint controls with operating limits and independent inputs.
      {" "}<a href="https://docs.admetos.si/pipes/lab#/studio?example=shifting&view=signals" target="_blank" rel="noopener noreferrer">Open shifting demand</a></p>}
    {(active==="Plan"||(!data&&(!busy||!!sent)))&&<Plan key={data?.file.expected??"configure"} s={s}
      initial={sent??plan??installed} busy={!!busy} submit={v=>{reset();set(v);run({kind:"solve",plan:v});}}/>}
  </div>;
}
