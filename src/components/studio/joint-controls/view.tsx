"use client";
import { useRef, useState } from "react";
import { Action, canEdit } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { useShell } from "@/components/shell/preferences";
import { sameContent } from "@/domain/studio/composition";
import { agreements } from "@/domain/studio/joint/model";
import { bytes } from "@/domain/studio/joint/record";
import type { Joint } from "@/domain/studio/format";
import { CheckTabs } from "../checks";
import { useStudio } from "../context";
import { Head, saveFile, toggleList } from "../controls";
import { fraction } from "../invariance/display";
import { Conditions } from "./conditions";
import { Explorer } from "./region";
import { Replay } from "./replay";
import { Plan } from "./plan";
import { useJoint } from "./use-joint";
import "../invariance/limits.css";
import "./coordination.css";

const tabs=["Region","Limits","Proof","Replay","Plan"] as const;
type Tab=typeof tabs[number];
export function JointView(){
  const {a}=useStudio();
  const {guest}=useCloud();
  const {role}=useShell();
  const {data,busy,issue,warn,run,cancel}=useJoint();
  const [exact,show]=useState(false);
  const [tab,select]=useState<Tab>("Region");
  const [sent,set]=useState<Joint>();
  const input=useRef<HTMLInputElement>(null);
  const root=useRef<HTMLDivElement>(null);
  const installed=a.root.definition.joint;
  const current=data?.result;
  const design=data?.file.design;
  const draft=!!data&&!sameContent(installed,design);
  const count=data?Object.keys(data.file.pins).length:0;
  const canSave=!!current?.best&&!issue&&!busy&&(guest||canEdit(role));
  const offered=data?.command;
  const changed=offered?.result.values.some((v,i)=>v.cmp(current!.start.values[i]));
  const active=sent&&!busy&&!issue&&design&&sameContent(sent,design)?"Region":tab;
  const view=(v:Tab)=>{select(v);set(undefined);};
  const fmt=(v:Parameters<typeof fraction>[0])=>fraction(v,exact);
  const initial=()=>{
    try{return agreements(a).design;}catch{return installed;}
  };
  const reset=()=>{root.current?.scrollTo({top:0});};
  const replay=(row:string)=>{
    view("Replay");
    reset();
    if(data)run({kind:"trace",file:data.file,row});
  };
  return <div ref={root} className="st-scroll iv jc" aria-busy={!!busy}>
    <CheckTabs/>
    <Head title="Joint controls" detail={current?current.problem.axes.length+" controls · "+current.problem.rows.length+" inequalities · "+
      (draft?"Trial plan":"Installed plan"):"Coordinate independent settings across nested systems."}>
      <input type="file" ref={input} hidden aria-label="Joint replay file" accept=".json,application/json" onChange={async e=>{
        const file=e.target.files?.[0];
        e.target.value="";
        if(!file)return;
        if(file.size>bytes)return warn("Choose a replay file up to 512 KiB.");
        try{
          const text=await file.text();
          view("Region");
          run({kind:"restore",text});
        }catch{warn("Could not open this replay.");}
      }}/>
      <Action disabled={!!busy} onClick={()=>input.current?.click()}>Open replay</Action>
      {data&&<Action disabled={!!busy} onClick={()=>saveFile("joint-"+data.file.expected.slice(4,12)+".json",JSON.stringify(data.file))}>Export replay</Action>}
      {data&&canSave&&active!=="Plan"&&draft&&!count&&<Action onClick={()=>run({kind:"save",file:data.file,save:"design"})}>Keep plan</Action>}
      {data&&canSave&&active!=="Plan"&&changed&&<Action primary onClick={()=>run({kind:"save",file:data.file,save:"allocation"})}>Apply to draft</Action>}
    </Head>
    {busy&&<div className="st-strip" role="status">{busy==="trace"?"Comparing allocations…":"Checking joint limits…"}<Action onClick={cancel}>Cancel</Action></div>}
    {issue&&<p role="alert" className="iv-warning">{issue}{data?" Showing the last completed analysis.":""}</p>}
    {data&&current&&<>
      <dl className="iv-facts" aria-live="polite">
        <div data-bad={!current.best}><dt>Allocation</dt><dd>{current.best?"Feasible":"Conflict"}</dd></div>
        <div><dt>Current cost</dt><dd>{fmt(current.start.cost)}</dd></div>
        <div><dt>Lowest cost</dt><dd>{current.best?fmt(current.best.cost):"—"}</dd></div>
        <div data-bad={!!current.start.failures.length}><dt>Current violations</dt><dd>{current.start.failures.length}</dd></div>
      </dl>
      <div className="iv-nav">
        {toggleList(tabs,active,view,"Joint analysis")}
        <Action aria-pressed={exact} onClick={()=>show(!exact)}>{exact?"Decimals":"Fractions"}</Action>
      </div>
      {current.best&&!offered&&<p className="iv-note">No decimal version of this allocation passed the exact check. Review the fractions or adjust the plan.</p>}
      {offered&&offered.extra.n>0n&&<p className="iv-note">The checked decimal allocation costs {fmt(offered.result.cost)} after rounding.</p>}
      <div key={data.file.expected}>
        {active==="Region"&&<Explorer data={data} exact={exact} busy={!!busy} inspect={()=>view("Proof")}
          check={(pins,pair)=>{view("Region");run({kind:"solve",design,pins,pair:pair??data.pair});}}/>}
        {(active==="Limits"||active==="Proof")&&<Conditions key={active} data={data} exact={exact}
          busy={!!busy} proof={active==="Proof"} replay={replay}/>}
        {active==="Replay"&&<Replay data={data} exact={exact} busy={!!busy} run={replay}/>}
      </div>
    </>}
    {!data&&!busy&&<p className="iv-note">Use independent constants as controls. Each stock needs operating limits.
      {" "}<a href="https://docs.admetos.si/pipes/lab#/studio?example=regional&view=joint" target="_blank" rel="noopener noreferrer">Open regional service</a></p>}
    {(active==="Plan"||(!data&&(!busy||!!sent)))&&<Plan key={data?.file.expected??"configure"}
      initial={sent??design??initial()} busy={!!busy} submit={v=>{reset();set(v);run({kind:"solve",design:v});}}/>}
  </div>;
}
