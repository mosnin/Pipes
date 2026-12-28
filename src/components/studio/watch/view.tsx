"use client";

import { useEffect, useRef, useState } from "react";
import { Action, CloudLink } from "@/components/cloud/ui";
import { Download } from "@/components/ui/icon";
import { packetLimit, targets, type Plan } from "@/domain/studio/watch/report";
import { useStudio } from "../context";
import { Head, Menu, saveFile, toggleList } from "../controls";
import { Design } from "./design";
import { Player } from "./player";
import { Decisions } from "./decisions";
import type { Ready, Reply, Request } from "./worker";
import "./watch.css";

const pages=["Readings","Decisions","Replay","Review"] as const;
type Page=typeof pages[number];
type Job=Request["job"];

export function Watch(){
  const {a,change}=useStudio();
  const choices=targets(a);
  const [page,visit]=useState<Page>("Readings");
  const [data,set]=useState<Ready>();
  const [job,send]=useState<Job|null>(choices.length?{}:null);
  const [issue,warn]=useState("");
  const picker=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    if(!job)return;
    const w=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
    let active=true;
    w.onmessage=({data:r}:MessageEvent<Reply>)=>{
      if(!active)return;
      if("error" in r)warn(r.error);
      else {set(r);warn("");}
      send(null);
    };
    w.onerror=()=>{
      if(active){warn("The calculation stopped. Check the system and try again.");send(null);}
    };
    w.postMessage({job,book:a.book});
    return ()=>{active=false;w.terminate();};
  },[job,a.book]);
  if(!choices.length)return <div className="st-block st-list">
    <h2>Sensor policy</h2>
    <p>Choose a system with a state machine and a checkpoint. Add a return rule or try two readings on a carrier sorter.</p>
    <div className="st-actions"><Action onClick={()=>change("States")}>Check states</Action>
      <CloudLink href="/studio?example=sorter&view=watch">Carrier sorter</CloudLink></div>
  </div>;
  const load=(next:Job)=>{warn("");send(next);};
  const busy=job!==null;
  const r=data?.report,x=r?.x;
  const edit=(plan:Plan)=>load({plan});
  const best=r?.design.selected;
  const name="sensor-"+data?.file.expected.slice(4,14);
  return <div className="wt-board" aria-busy={busy}>
    <Head title="Sensor policy">
      <input ref={picker} hidden type="file" accept=".json" aria-label="Sensor review file" disabled={busy}
        onChange={async e=>{
          const f=e.target.files?.[0];e.target.value="";
          if(!f||busy)return;
          if(f.size>packetLimit)return warn("Choose a review up to 3 MiB.");
          try{const raw=await f.text();visit("Review");load({raw});}
          catch{warn("Could not read this review.");}
        }}/>
      <Action onClick={()=>picker.current?.click()} disabled={busy}>Check file</Action>
      <Action disabled={!data||busy} onClick={()=>data&&saveFile(name+".json",JSON.stringify(data.file))}>
        <Download/>Export review</Action>
      {busy&&<Action onClick={()=>send(null)}>Stop</Action>}
    </Head>
    {issue&&<p className="st-block" role="alert">{issue}</p>}
    {busy&&<p className="st-block" role="status">Checking sensor choices and replaying concrete outcomes…</p>}
    {!data&&!busy&&<div className="st-block"><Action onClick={()=>load({})}>Check again</Action></div>}
    {data&&r&&x&&<div inert={busy}>
      <div className="wt-top">
        <Menu label="Recurring checkpoint" value={r.plan.rule}
          options={choices.map(c=>({label:c.name,value:c.id}))}
          choose={rule=>{visit("Readings");edit({...r.plan,rule});}}/>
        <div className="wt-outcome">
          <strong data-result={x.status} role="status">{x.status==="unknown"?"Incomplete check":x.status==="ready"?"Verified controller":"No guaranteed return"}</strong>
          <span>Cost {r.cost}{x.status==="ready"?" · "+x.device.memory.length+" memory states · "+x.review.worst+" events off target":x.status==="impossible"?" · "+x.arena.nodes.length+" positions":""}</span>
        </div>
        {best&&best.mask!==r.plan.mask&&<Action onClick={()=>edit({...r.plan,mask:best.mask})}>{r.design.status==="minimum"?"Use minimum":"Use selection"} · {best.cost}</Action>}
      </div>
      <div className="wt-tools">
        {toggleList(pages,page,visit,"Sensor analysis")}
        {x.status==="ready"&&<Action onClick={()=>saveFile("controller-"+data.file.device!.slice(4,14)+".json",JSON.stringify(x.device))}><Download/>Export controller</Action>}
      </div>
      {x.status==="unknown"&&<p className="st-block">Stopped at {x.reason}. No policy has been established.</p>}
      {page==="Readings"&&<Design report={r} edit={edit} decisions={()=>visit("Decisions")}/>}
      {page==="Decisions"&&x.status!=="unknown"&&<Decisions report={r} x={x} key={data.file.expected}/>}
      {page==="Replay"&&x.status!=="ready"&&<div className="st-block st-list">
        <p>Choose a verified set of readings to replay a controller.</p>
        <Action onClick={()=>visit("Readings")}>Choose readings</Action>
      </div>}
      {page==="Replay"&&x.status==="ready"&&<Player x={x} key={data.file.device!}/>}
      {page==="Review"&&<Review data={data}/>}
    </div>}
  </div>;
}

function Review({data:{report:r,file}}:{data:Ready}){
  const x=r.x;
  return <div className="wt-columns">
    <div className="st-block st-list">
      <h3>Concrete replay</h3>
      {x.status==="ready"?<>
        <p>Every admitted outcome keeps the machine outside forbidden states. The check combined {x.device.memory.length} controller states with {r.p.positions.length} machine states. It visited {x.review.pairs} reachable pairs and followed {x.review.outcomes} transitions.</p>
        <p>Initial distance {x.review.initial} events. Every reachable position is within {x.review.worst} events of a checkpoint. A checkpoint itself has distance zero.</p>
        <h3>Longest stretch off target</h3>
        <code>{x.review.stretch.map(s=>s.event??("M"+(s.memory+1))).join(" → ")}</code>
        <p>This trace includes the underlying machine events. Share only the controller when private states and event identities must stay inside the design team.</p>
      </>:<p>{x.status==="unknown"?"The check reached a resource limit.":"No strategy meets this contract with the selected readings. Inspect the decisions for a forced outcome."}</p>}
      <h3>Model assumptions</h3>
      <p>Every transition reports exactly once. A command must be enabled in every active state still possible. An outside event can preempt it. A missed or reordered reading invalidates the replay.</p>
      <p>The checkpoint applies after every history. Check other requirements, timing, cost estimates, failure modes and the installation separately. These files send no commands.</p>
    </div>
    <div className="st-block st-list">
      <h3>System version</h3><code>{file.source}</code>
      <h3>Review</h3><code>{file.expected}</code>
      {file.device&&<><h3>Controller</h3><code>{file.device}</code></>}
      <p>Check file repeats the calculation against the open version. References identify content. They carry no approval or execution grant.</p>
    </div>
  </div>;
}
