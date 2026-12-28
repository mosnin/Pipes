"use client";
import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import { recourseSchema, type Recourse } from "@/domain/studio/format";
import { agreements } from "@/domain/studio/joint/model";
import type { Search } from "@/domain/studio/recourse/search";
import { useStudio } from "../context";
import { Field,Menu } from "../controls";

type Edit={path:string;cuts:string;error:string;drift:string;fee:string;seenBy:string[]};
type Props={initial?:Recourse;s?:Search;busy:boolean;submit:(p:Recourse)=>void};
function text(v?:number){return v===undefined?"":String(v);}
function number(v:string){return v.trim()?Number(v):NaN;}
export function Plan({initial,s,busy,submit}:Props){
  const {a,change}=useStudio();
  const [signals,set]=useState<Edit[]>(()=>initial?.signals.map(c=>({...c,
    cuts:c.cuts.join(", "),error:text(c.error),drift:text(c.drift),fee:text(c.fee)}))??[]);
  const [spans,limit]=useState<Record<string,string>>(()=>Object.fromEntries(
    Object.entries(initial?.spans??{}).map(([k,v])=>[k,text(v)])));
  const [budget,price]=useState(text(initial?.budget));
  const [life,time]=useState(text(initial?.horizon??0));
  const [available,choose]=useState("");
  const [selected,select]=useState(0);
  const [issue,warn]=useState("");
  let controls=s?.controls.map(c=>c.path)??[], inputs=s?.inputs??[];
  if(!s)try{
    const m=agreements(a);
    controls=m.design.controls.map(c=>c.path);
    inputs=m.spec.inputs;
  }catch{/* The worker reports missing controls and requirements. */}
  const options=inputs.filter(b=>!signals.some(c=>c.path===b.path));
  const next=options.find(c=>c.path===available)??options[0];
  const c=signals[selected];
  const input=inputs.find(i=>i.path===c?.path);
  const update=(patch:Partial<Edit>)=>set(signals.map((v,i)=>i===selected?{...v,...patch}:v));
  const add=()=>{
    if(!next)return;
    select(signals.length);
    set([...signals,{path:next.path,cuts:String(next.lo/2+next.hi/2),error:"0",drift:"0",fee:"0",seenBy:[]}]);
  };
  const remove=()=>{set(signals.filter((_,i)=>i!==selected));select(0);};
  const send=()=>{
    const parsed=recourseSchema.safeParse({signals:signals.map(v=>({...v,
      fee:number(v.fee),error:number(v.error),drift:number(v.drift),cuts:v.cuts.split(",").map(number)})),
      horizon:number(life),budget:budget.trim()?number(budget):undefined,
      spans:Object.fromEntries(Object.entries(spans).filter(([,v])=>v.trim()).map(([p,v])=>[p,number(v)]))});
    if(!parsed.success)return warn(parsed.error.issues.slice(0,2).map(i=>i.path.join(".")+" · "+i.message).join(" / "));
    warn("");submit(parsed.data);
  };
  return <form className="sig-plan" onSubmit={e=>{e.preventDefault();send();}}>
    <div className="st-strip">
      <h3>Information available before a decision</h3>
      <Action disabled={busy} onClick={()=>change("Joint")}>Edit joint controls</Action>
      <Action primary type="submit" disabled={busy||!controls.length}>Check plan</Action>
    </div>
    {issue&&<p className="iv-warning" role="alert">{issue}</p>}
    <div className="iv-layout">
      <div>
        <div className="sig-fields">
          <Field type="number" label="Horizon" min={0} required value={life} onChange={e=>time(e.target.value)}/>
          <Field type="number" label="Fee budget" min={0} placeholder="No limit" value={budget} onChange={e=>price(e.target.value)}/>
        </div>
        {next&&signals.length<5&&<div className="sig-fields sig-add">
          <Menu label="Available input" value={next.path} options={options.map(t=>t.path)} choose={choose}/>
          <Action disabled={busy} onClick={add}>Add signal</Action>
        </div>}
        {c&&<>
          <div className="sig-fields sig-add">
            <Menu label="Edit signal" value={String(selected)} options={signals.map((q,i)=>({value:String(i),label:q.path}))}
              choose={v=>select(Number(v))}/>
            <Action disabled={busy} onClick={remove}>Remove signal</Action>
          </div>
          <div className="sig-fields">
            <Field label="Thresholds" value={c.cuts} required onChange={e=>update({cuts:e.target.value})}/>
            <Field type="number" min={0} label="Fee" value={c.fee} required onChange={e=>update({fee:e.target.value})}/>
            <Field type="number" min={0} label="Reading error" value={c.error} required onChange={e=>update({error:e.target.value})}/>
            <Field type="number" min={0} label="Drift per time unit" value={c.drift} required onChange={e=>update({drift:e.target.value})}/>
          </div>
          <p className="iv-note">Enter up to four increasing thresholds{input?" between "+input.lo+" and "+input.hi:""}, separated by commas.
            Measurement uncertainty adds the reading error and drift over the horizon.</p>
          <div className="st-strip"><h3>Subscribers to {c.path}</h3><small>{c.seenBy.length} selected</small></div>
          {controls.map(p=><label key={p} className="sig-toggle">
            <Input type="checkbox" density="compact" checked={c.seenBy.includes(p)}
              aria-label={"Share "+c.path+" with "+p}
              onChange={e=>update({seenBy:e.target.checked?[...c.seenBy,p]:c.seenBy.filter(v=>v!==p)})}/>
            <span>{p}</span>
          </label>)}
        </>}
        {!c&&<p className="iv-note">Add an independent input to price its measurement. The empty plan checks fixed controls alone.</p>}
      </div>
      <aside className="iv-side">
        <div className="st-strip"><h3>Maximum change in each command</h3></div>
        <p className="iv-note">A span caps the distance between any two requests to a control. Zero holds it fixed. Leave blank for the full installed range.</p>
        {controls.map(p=><div key={p} className="sig-span">
          <span>{p}</span>
          <Input type="number" density="compact" step="any" min={0} placeholder="Full range" value={spans[p]??""}
            aria-label={"Span "+p} onChange={e=>limit({...spans,[p]:e.target.value})}/>
        </div>)}
        <p className="iv-note">Checking a plan compares all affordable signal sets. Keep it in the draft to retain its thresholds, prices and subscriptions.</p>
      </aside>
    </div>
  </form>;
}
