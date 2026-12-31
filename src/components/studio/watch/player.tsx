"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { Result } from "@/domain/studio/watch/check";
import type { Reading } from "@/domain/studio/watch/plant";
import { follow, lines, reading } from "@/domain/studio/watch/report";
import { saveFile } from "../controls";
import { Pager } from "./design";

type Ready=Extract<Result,{status:"ready"}>;
const schema=z.array(reading).max(512);
const command=(s:string|null)=>s??"Wait for input";

function Strip({x,log,states}:{x:Ready;log:Reading[];states:number[]}){
  const {device:d}=x;
  const fields=d.view.fields;
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const node=scroll.current;
    if(node)node.scrollLeft=node.scrollWidth;
  },[log]);
  const cols=states.slice(-6).map((mem,i,arr)=>{
    const step=states.length-arr.length+i;
    return {mem,step,input:log[step-1],command:d.memory[mem].command};
  });
  // Compact timing table. One column per report, fixed row labels.
  return <div ref={scroll} className="wt-scroll" tabIndex={0} aria-label="Controller event history">
    <table className="wt-timing">
      <thead><tr><th scope="col">Step</th>{cols.map(c=><th scope="col" key={c.step}>{c.step||"Start"}</th>)}</tr></thead>
      <tbody>
        <tr><th scope="row">Event</th>{cols.map(c=><td key={c.step}>{c.input?.event??"—"}</td>)}</tr>
        {fields.map((field,i)=><tr key={field}>
          <th scope="row">{field||"Root"}</th>
          {cols.map(c=><td key={c.step}>{c.input?.values[i]??"—"}</td>)}
        </tr>)}
        <tr><th scope="row">Memory</th>{cols.map(c=><td key={c.step}>M{c.mem+1}</td>)}</tr>
        <tr><th scope="row">Command</th>{cols.map(c=><td key={c.step}>{command(c.command)}</td>)}</tr>
      </tbody>
    </table>
  </div>;
}

export function Player({x}:{x:Ready}){
  const [log,set]=useState<Reading[]>([]);
  const [raw,type]=useState("");
  const [warning,warn]=useState("");
  const [start,page]=useState(0);
  const d=x.device;
  const replay=useMemo(()=>follow(d,log),[d,log]);
  const current=replay.memory.at(-1)!;
  const row=d.memory[current];
  const stop=replay.failed;
  const ended=stop===undefined&&log.at(-1)?.event==="#done";
  const done=ended||stop!==undefined;
  function load(next:Reading[]){
    set(next);warn("");page(0);
  }
  function open(){
    try{
      if(raw.length>512*1024)throw new Error();
      load(schema.parse(JSON.parse(raw)));
    }catch{warn("Use up to 512 JSON readings with event and values, within 512 KiB. The current replay is unchanged.");}
  }
  return <div className="wt-columns wt-player">
    <div>
      <div className="wt-row">
        <h3>Controller replay</h3><small>{replay.memory.length-1} accepted</small>
        <Action className="wt-push" disabled={!log.length} onClick={()=>load(log.slice(0,-1))}>Back one</Action>
        <Action onClick={()=>{type("");load([]);}}>Reset</Action>
      </div>
      <div className="wt-status st-block">
        {stop!==undefined?<div role="alert">Stopped at reading {stop+1}. No matching outcome. Check the history before continuing.</div>:
          <div role="status"><small>Memory M{current+1} of {d.memory.length}</small>
            <strong>{ended?"Complete":command(row.command)}</strong></div>}
      </div>
      <Strip x={x} log={log} states={replay.memory}/>
      <div className="st-block st-list">
        <p>Only selected readings and the controller’s commands appear here. The table shows the last six steps. Each arrival or acknowledgement advances memory once.</p>
        <div className="st-actions">
          <Action onClick={()=>saveFile("readings.json",JSON.stringify(log))}>Export readings</Action>
          <Action onClick={()=>saveFile("readings.jsonl",lines(log),"application/x-ndjson")}>Export numbered log</Action>
          <Action onClick={()=>type(JSON.stringify(log,null,2))}>Use current log</Action>
        </div>
        <Textarea aria-label="Reading history" rows={4} placeholder='[{"event":"#tick","values":[]}]' value={raw} onChange={e=>type(e.target.value)}/>
        <div className="st-actions"><Action disabled={!raw} onClick={open}>Check history</Action></div>
        {warning&&<p role="alert">{warning}</p>}
      </div>
    </div>
    <div>
      <div className="wt-row"><h3>Next report</h3><small>{done?0:row.on.length}</small></div>
      {log.length>=512&&<p className="st-block">Reached 512 readings. Export the history before restarting.</p>}
      {!done&&row.on.slice(start,start+6).map(({reading:v,to},i)=>
        <SurfaceButton key={i} surface="watchChoice" disabled={log.length>=512}
          aria-label={"Report "+[v.event,...v.values].join(" ")} onClick={()=>load([...log,v])}>
          <span><strong>{v.event}</strong>
            {v.values.map((value,j)=><small key={j}>{d.view.fields[j]||"Root"} · {value}</small>)}
          </span><span>→ M{to+1}</span>
        </SurfaceButton>)}
      {!done&&<Pager label="reports" start={start} go={page} total={row.on.length} size={6}/>}
      <div className="st-block st-list">
        <p>Choose the observation that arrived. #tick means an outside event whose name was hidden. A named command means it was acknowledged.</p>
        <p>Review the person or device responsible for each reading separately. This rehearsal sends no commands.</p>
      </div>
    </div>
  </div>;
}
