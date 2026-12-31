"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { ArrowLeft, ArrowRight } from "@/components/ui/icon";
import { Textarea } from "@/components/ui/input";
import type { Report } from "@/domain/studio/interfaces/model";
import { signal, signals } from "@/domain/studio/interfaces/machine";
import { access, mermaid, readHistory, type Overview } from "@/domain/studio/interfaces/reduce";
import { Menu, saveFile, toggleList } from "../controls";
import { useSize } from "../context";
import type { Output } from "./observer-worker";

type Ready=Extract<Output,{kind:"ready"}>;
export function Observer({report:r}:{report:Report}) {
  const [reply,set]=useState<Output>();
  useEffect(()=>{
    const w=new Worker(new URL("./observer-worker.ts",import.meta.url),{type:"module"});
    w.onmessage=({data}:{data:Output})=>set(data);
    w.onerror=()=>set({kind:"issue",message:"Cannot build the event diagram."});
    w.postMessage({before:r.before.machine,after:r.after.machine});
    return ()=>w.terminate();
  },[r]);
  const [side,select]=useState<"Reference"|"Candidate">("Candidate");
  if(!reply)return <p className="st-block" role="status">Merging equivalent observations…</p>;
  if(reply.kind==="issue")return <p className="st-block" role="alert">{reply.message}</p>;
  const key=side==="Reference"?"before":"after";
  return <div>
    <div className="if-strip">
      {toggleList(["Reference","Candidate"] as const,side,select,"Event model")}
      <strong>{r[key].name}</strong>
      {reply.before.id===reply.after.id&&<span>Identical event model</span>}
    </div>
    <Monitor model={reply[key]} key={side} />
  </div>;
}

const caption=(id:string)=>signal(id)?signals[id]:id;
function MapView({model:m,state,stop,step}:{model:Overview;state:number;stop:boolean;step:(event:string)=>void}) {
  const [offset,show]=useState(0);
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref);
  const events=m.profile.states[state],rows=stop?[]:events.slice(offset,offset+6);
  const height=rows.length?rows.length*67+40:125;
  const x=w<440?37:67;
  const y=height/2;
  const input=new Set(m.profile.ports.filter(p=>p.role==="input").map(p=>p.id));
  return <>
    <div ref={ref} className="if-fan" style={{height}} aria-label="Next observable events">
      <svg aria-hidden width={w} height={height}>
        {rows.map((e,i)=>{
          const yy=i*67+53.5;
          const d=Math.min(100,w*.23);
          return <g key={e.event}>
            <path d={`M ${x} ${y} C ${x+d} ${y},${x+d*.25} ${yy},${x+d} ${yy} H ${w-x-30}`}
              stroke="var(--text-tertiary)" strokeDasharray={e.ready==="sometimes"?"4 4":undefined} fill="none"/>
            <path d={`M ${w-x-33} ${yy-3.5} l 6 3.5 -6 3.5`} fill="var(--text-secondary)"/>
          </g>;
        })}
      </svg>
      <span className="if-origin" style={{left:x,top:y}}>S{state+1}</span>
      {stop&&<span className="if-finished">End of this history</span>}
      {rows.map(({event,to,ready},i)=>{
        const role=signal(event)?"Observation":input.has(event)?"Input":"Reply";
        const type=ready==="sometimes"?"conditional":ready==="always"?"always ready":"possible";
        const target=to===undefined?"End":"S"+(to+1);
        return <SurfaceButton key={event} surface="interfaceBranch" aria-label={"Observe "+event+" · "+target}
          style={{top:i*67+27.5,left:x+24,right:x-26}} onClick={()=>step(event)} title={event}>
          <span className="if-node-label" style={{maxWidth:Math.min(242,Math.max(96,w-2*x-95))}}>
            <strong className="st-clip">{caption(event)}</strong><small>{role} · {type}</small>
          </span>
          <span className="if-dest" data-here={to===state}>{target}</span>
        </SurfaceButton>;
      })}
    </div>
    {events.length>6&&!stop&&<div className="if-strip">
      <Action aria-label="Previous transitions" disabled={!offset} onClick={()=>show(offset-6)}><ArrowLeft/></Action>
      <span>{offset+1}–{offset+rows.length} of {events.length} events</span>
      <Action aria-label="More transitions" disabled={offset+rows.length>=events.length} onClick={()=>show(offset+6)}><ArrowRight/></Action>
    </div>}
  </>;
}

function parse(text:string) {
  return text.trim()?text.trim().split(/[\s,]+/):[];
}

function Monitor({model}:{model:Ready["before"]}) {
  const {id,overview:m}=model;
  const {profile:p}=m;
  const [text,write]=useState("");
  // Reject an oversized paste as a whole. A silently truncated history can
  // appear to pass even when its final event is impossible.
  const bound=useMemo(()=>Math.max(65536,(Math.max(32,...p.ports.map(port=>port.id.length))+1)*p.states.length),[p]);
  const items=useMemo(()=>text.length<=bound?parse(text):[],[text,bound]);
  const over=text.length>bound||items.length>12000;
  const events=useMemo(()=>over?[]:items,[over,items]);
  const trace=useMemo(()=>readHistory(p,events),[p,events]);
  const {state,stop,conditional,ended}=trace;
  const first=Math.floor(state/50)*50;
  const move=(items:string[])=>write(items.join(" "));
  const file="observer-"+id.slice(4,14);
  const start=stop?.i??events.length;
  const total=p.states.length;
  const positions=p.states.slice(first,first+50);
  return <div>
    <div className="if-strip">
      <span>{m.raw} internal {m.raw===1?"state":"states"}</span>
      <span>{m.observed} observation {m.observed===1?"set":"sets"}</span>
      <strong>{total} {total===1?"distinct state":"distinct states"}</strong>
    </div>
    {!over&&<MapView key={state} model={m} state={state} stop={ended}
      step={event=>move([...events.slice(0,start),event])}/>}
    <div className="if-strip">
      <h3>Event history</h3>{!over&&<span>At S{state+1} · {m.groups[state].length} {m.groups[state].length===1?"observation set":"observation sets"}</span>}
      <Action disabled={!events.length} onClick={()=>move(events.slice(0,-1))}>Back one</Action>
      <Action disabled={!text} onClick={()=>write("")}>Reset</Action>
    </div>
    <div className="st-block st-list">
      <Textarea aria-label="Observed event IDs" rows={2} value={text} placeholder="Enter event IDs in order, separated by spaces"
        onChange={e=>write(e.target.value)} />
      <div aria-live="polite">
        {over?<p role="alert">History too long. Use up to 12,000 events and {bound} characters. This sequence has not been checked.</p>:
          stop?<p role="alert">Stopped at event {stop.i+1} · {stop.event}. {stop.reason==="after_end"?"This history already ended.":"This event is unavailable."}</p>:
          <p>{events.length?(ended?"Completed history":"Possible history"):"Choose a branch or paste a recorded sequence."}</p>}
        {conditional.length>0&&<p className="if-warn">Input {conditional.slice(0,8).map(x=>x+1).join(", ")}{conditional.length>8?"…":""} could be refused. Continuing assumes acceptance.</p>}
      </div>
      <p>Dashed branches depend on private state. Selecting a branch replaces any invalid suffix. This model sends no commands.</p>
    </div>
    {!over&&<div className="if-pages">
      {total>50&&<Menu label="State range" value={String(first)} choose={v=>move(access(m,+v))}
        options={Array.from({length:Math.ceil(total/50)},(_,i)=>({value:String(i*50),label:i*50+1+"–"+Math.min(i*50+50,total)}))}/>}
      <Menu label="Show shortest path" options={positions.map((row,i)=>({label:"S"+(first+i+1)+" · "+row.length+" events",value:String(first+i)}))}
        value={String(state)} choose={v=>move(access(m,+v))}/>
      <Action onClick={()=>move(access(m,state))}>Use shortest path</Action>
    </div>}
    <div className="st-block st-list">
      <h3>Portable event model</h3>
      <code>{id}</code>
      <p>States merge only when future events and readiness agree. The identifier includes public event IDs and ownership. It excludes timing, internal state names and credentials.</p>
      <div className="st-actions">
        <Action onClick={()=>saveFile(file+".json",JSON.stringify(p))}>Export event model</Action>
        <Action onClick={()=>saveFile(file+".mmd",mermaid(p),"text/plain")}>Export Mermaid</Action>
      </div>
    </div>
  </div>;
}
