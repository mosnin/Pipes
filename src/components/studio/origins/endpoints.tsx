"use client";

import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Action } from "@/components/cloud/ui";
import type { Audit } from "@/domain/studio/boundary/audit";
import type { Door } from "@/domain/studio/origins/ledger";
import type { Selection } from "@/domain/studio/origins/solve";
import { number, useStudio } from "../context";
import { TimeEntry } from "../balance/balance-controls";

type Ports={inputs:Door[];outputs:Door[]};
export type Request={from?:Selection;to?:Selection};
type Which=keyof Request;
const label={from:"Input",to:"Output"};
function title(d:Door){
  const role={open:"Opening",close:"Closing",add:"Added",remove:"Removed",carry:"Held",send:"Sent",receive:"Received",
    direct:"",numeric:"Residual"}[d.kind];
  return (role?role+" · ":"")+d.name;
}
function ChooseMany({side,b,doors,selected,done,close}:{
  side:Which;b:Audit;doors:Door[];selected:Selection;done:(q:Selection)=>void;close:()=>void;
}){
  const {a}=useStudio();
  const [keys,set]=useState(selected.keys);
  const [start,first]=useState(selected.first??b.first);
  const [end,last]=useState(selected.last??b.last);
  const [filter,search]=useState("");
  const heading=label[side],times=b.history.times;
  const items=filter?doors.filter(d=>(d.key+" "+d.name).toLowerCase().includes(filter.toLowerCase())):doors;
  return <div className="so-pick">
    <div className="so-line">
      <h3>{heading} window · {a.book.time.unit}</h3>
      <TimeEntry label={heading+" start"} i={start-b.first} lo={0} hi={end-b.first-1} times={times} edit={k=>first(k+b.first)}/>
      <TimeEntry label={heading+" end"} i={end-b.first} lo={start-b.first+1} hi={b.steps} times={times} edit={k=>last(k+b.first)}/>
      <SurfaceButton surface="balanceLink" onClick={()=>{first(b.first);last(b.last);}}>Reset time</SurfaceButton>
    </div>
    <p>Choose up to 64 entries. Listed totals cover the full balance interval. Only movements inside this window are included.</p>
    {doors.length>9&&<Input aria-label={"Filter "+side+" entries"} density="compact" placeholder="Find a stock or transfer"
      type="search" value={filter} onChange={e=>search(e.target.value)}/>}
    <div className="so-items">{items.map(d=>{
      const on=keys.includes(d.key);
      return <SurfaceButton surface="originPort" aria-label={"Include "+d.key} aria-pressed={on} key={d.key} disabled={!on&&keys.length>=64}
        onClick={()=>set(on?keys.filter(k=>k!==d.key):[...keys,d.key])}>
        <i aria-hidden="true">{on?"✓":""}</i><span><b>{title(d)}</b><small>{d.key}</small></span>
        <span className="so-right">{number(d.total)}</span>
      </SurfaceButton>;
    })}</div>
    {!items.length&&<p>No matching entries</p>}
    <div className="so-line">
      <small>{keys.length} selected</small>
      <div className="so-right so-line"><Action onClick={close}>Cancel</Action>
        <Action primary disabled={!keys.length} onClick={()=>done({keys,first:start,last:end})}>Trace selection</Action>
      </div>
    </div>
  </div>;
}

export function Endpoints({ports,b,request,change}:{ports:Ports;b:Audit;request:Request;change:(x:Request)=>void}){
  const [open,edit]=useState<Which>();
  const list=(side:Which)=>side==="from"?ports.inputs:ports.outputs;
  const selected=(side:Which)=>request[side]??{keys:[list(side)[0].key]};
  function apply(side:Which,entry:Selection){
    edit(undefined);change({...request,[side]:entry});
  }
  return <>
    <div className="so-ports">{(["from","to"] as const).map(side=>{
      const d=selected(side),many=d.keys.length>1,doors=list(side);
      const lo=d.first??b.first,hi=d.last??b.last;
      return <section key={side} aria-label={label[side]+" selection"}>
        <div className="so-line">
          <h3>{label[side]}</h3>
          {(lo!==b.first||hi!==b.last)&&<small>{number(b.history.times[lo-b.first])} – {number(b.history.times[hi-b.first])}</small>}
          <SurfaceButton surface="balanceLink" aria-expanded={open===side} aria-label={"Group and time for "+label[side].toLowerCase()}
            onClick={()=>edit(open===side?undefined:side)}>Group & time</SurfaceButton>
        </div>
        <Select size="sm" aria-label={"Trace "+label[side].toLowerCase()} value={many?"group":d.keys[0]}
          options={[...(many?[{label:d.keys.length+" selected",value:"group"}]:[]),...doors.map(p=>({value:p.key,label:title(p)+" · "+p.path}))]}
          onValueChange={v=>{if(v!=="group")apply(side,{keys:[v]});}}/>
      </section>;
    })}</div>
    {open&&<ChooseMany key={open} b={b} side={open} doors={list(open)} selected={selected(open)}
      close={()=>edit(undefined)} done={v=>apply(open,v)}/>}
  </>;
}
