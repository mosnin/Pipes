"use client";
import { Input } from "@/components/ui/input";
import {useMemo,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {bytes} from "@/domain/studio/diagnosis/record";
import type {Request,Study} from "@/domain/studio/diagnosis/model";
import type {Ready as Comparison} from "../equivalence/types";
import {useStudio} from "../context";
import {CheckTabs} from "../checks";
import {Head,saveFile,toggleList} from "../controls";
import {startingPlan,useLab} from "./use-lab";
import {Evidence,counted} from "./evidence";
import {Readings} from "./readings";
import {Edit} from "./edit";
import "./tests.css";

type Panel="Plan"|"Readings"|"Designs"|"Tests"|"Source";
export function TestPlan({comparison,back}:{comparison?:Comparison;back:()=>void}){
  const {a}=useStudio();
  const base=useMemo(()=>startingPlan(a,comparison),[a,comparison]);
  const {ready,busy,issue,run,cancel,warn,revision}=useLab(a,base);
  const [page,set]=useState<Panel>("Plan");
  const [previous,closed]=useState<typeof ready>();
  // A completed calculation always returns to the verified result. A
  // rejected edit keeps its own inputs and the previous plan separate.
  const tab=ready===previous?page:"Plan";
  const change=(value:Panel)=>{set(value);closed(ready);warn("");};
  const input=useRef<HTMLInputElement>(null);
  const r=ready?.result;
  const compute=(plan:Request)=>run({plan});
  const selected=r?.study.choice;
  const title=r?[counted(r.plan.designs.length,"design"),counted(r.plan.tests.length,"test"),counted(r.study.names.length,"station")].join(" · "):
    "Choose tests to distinguish competing designs.";
  const open=async(f:File)=>{
    if(f.size>bytes)return warn("Choose a test plan under 256 KiB.");
    try{const text=await f.text();run({text});}catch{warn("Could not read the test plan.");}
  };
  const writing=tab==="Tests"||tab==="Designs"||tab==="Source";
  return <div className="st-scroll iv dx" aria-busy={busy}>
    <CheckTabs/>
    <Head title="Experiment design" detail={title}>
      <Action onClick={back}>Compare responses</Action>
      <input hidden ref={input} type="file" aria-label="Saved experiment plan" accept=".json,application/json"
        disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void open(file);}}/>
      <Action disabled={busy} onClick={()=>input.current?.click()}>Open plan</Action>
      {ready&&!writing&&<Action disabled={busy} onClick={()=>saveFile("experiment-plan.json",JSON.stringify(ready.file,null,2))}>Export plan</Action>}
    </Head>
    <div className="iv-nav">
      {toggleList(["Plan","Readings","Designs","Tests","Source"] as const,tab,change,"Experiment design")}
      {r&&selected&&!writing&&<span className="dx-indicator" data-status={r.study.status} role="status">
        {r.study.status==="ready"?(r.study.exact?"Minimum verified":"Covered"):
          r.study.status==="impossible"?"No complete plan":r.study.status==="over budget"?"Over budget":"Precision limit"}
        {" · "}{selected.pairs} of {counted(r.study.rows.length,"pair")} covered
      </span>}
      {writing&&<small>Apply updates to replace the plan. Changing tabs discards edits.</small>}
    </div>
    {busy&&<div className="st-strip" role="status">Checking every combination…<Action onClick={cancel}>Cancel</Action></div>}
    {issue&&<p role="alert" className="iv-warning">{issue}{r&&!writing?" Showing the last checked plan.":""}</p>}
    {!r&&!writing&&!busy&&<div className="dx-notice">
      <p>Start with a system that uses affine stock rates. Use the same physical inputs and readings in every design.</p>
      <Action onClick={()=>change("Source")}>Edit source</Action>
    </div>}
    {writing&&<Edit key={tab} tab={tab} original={r?.plan??base} apply={compute} busy={busy} close={()=>change("Plan")} warn={warn}/>}
    {r&&ready&&<Review key={revision} r={r} source={ready.file.source} tab={tab} reference={ready.file.expected} busy={busy} change={change} apply={compute}/>}
  </div>;
}

type Access={r:Study;tab:Panel;source:string;reference:string;busy:boolean;change:(p:Panel)=>void;apply:(q:Request)=>void};
function Review({r,tab,source,reference,busy,change,apply}:Access){
  const [data,write]=useState<Record<string,string>>({});
  const [mode,choose]=useState<number|null>(null);
  const [pair,select]=useState(()=>Math.max(0,r.study.rows.findIndex(v=>{
    let x=v.seen,n=0;
    for(;x;x&=x-1)n++;
    return n<r.study.need;
  })));
  if(tab==="Readings")return <Readings r={r} mode={mode} setMode={m=>{choose(m);write({});}} data={data} write={write} back={()=>change("Plan")}/>;
  if(tab!=="Plan")return null;
  return <>
    <Limits r={r} busy={busy} apply={apply}/>
    <Evidence r={r} source={source} reference={reference} pair={pair} select={select} apply={apply} busy={busy} start={()=>change("Readings")}/>
  </>;
}

function Limits({r,busy,apply}:Pick<Access,"r"|"busy"|"apply">){
  const {plan,study:s}=r;
  const entries=[["budget","Budget",32_000_000],["missing","Missing stations",15],["faulty","Faulty stations",7]] as const;
  const [values,set]=useState(()=>entries.map(([k])=>String(plan[k])));
  const dirty=values.some((v,i)=>v!==String(plan[entries[i][0]]));
  return <form className="dx-limits" onSubmit={e=>{
    e.preventDefault();if(!dirty||busy)return;
    const [budget,missing,faulty]=values.map(Number);
    apply({...plan,budget,missing,faulty});
  }}>
    {entries.map(([k,title,max],i)=><label key={k}>{title}
      <Input density="compact" type="number" value={values[i]} min={0} max={max} step={1} required aria-label={title}
        onChange={e=>set(values.map((x,j)=>i===j?e.target.value:x))}/>
    </label>)}
    <Action disabled={busy||!dirty} type="submit" primary={dirty}>Recalculate</Action>
    <small>{dirty?"Showing applied limits until recalculation.":s.need+" separating "+(s.need===1?"station":"stations")+" needed per pair"}</small>
  </form>;
}
