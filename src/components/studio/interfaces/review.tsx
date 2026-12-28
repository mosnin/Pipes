"use client";

import { useState } from "react";
import { Action, canEdit } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { useShell } from "@/components/shell/preferences";
import { join, unprefix } from "@/domain/studio/format";
import type { Side } from "@/domain/studio/interfaces/model";
import { useStudio } from "../context";
import type { Ready } from "./worker";

function Details({side}:{side:Side}) {
  const {enter} = useStudio();
  const {machine,graph}=side;
  return <div className="st-block">
    <h3>{side.name}</h3>
    <code>{side.scope||"Root"}</code>
    <p>{graph.network.regions.length} machines · {graph.nodes.length} reachable states · {graph.edges.length} moves</p>
    <p>{graph.findings.filter(q=>q.verdict==="pass").length} of {graph.findings.length} rules passed · {graph.deadlocks.length} deadlocks</p>
    <details><summary>Event ownership · {machine.ports.length}</summary>
      {machine.ports.map(p=><div key={p.id} className="if-role"><span>{p.id}</span><small>{p.role}</small></div>)}
    </details>
    <Action onClick={()=>enter(side.scope,"Map")}>Open system</Action>
  </div>;
}

function Delta({to,from}:{to:string;from:string}){
  const {a}=useStudio();
  const before=a.scopes.get(to)!.definition.protocol;
  const after=a.scopes.get(from)!.definition.protocol;
  const [open,toggle]=useState(false);
  return <div className="st-block">
    <p>From <strong>{from}</strong> to <strong>{to}</strong></p>
    <p>{before?.states.length??0} → {after?.states.length??0} states · {before?.transitions.length??0} → {after?.transitions.length??0} transitions</p>
    <Action onClick={()=>toggle(!open)} aria-expanded={open}>{open?"Hide":"Compare"} definitions</Action>
    {open&&<div className="if-code">{[before,after].map((p,i)=><div key={i}><small>{i?"Proposed":"Current"}</small>
      <pre>{JSON.stringify(p??null,null,2)}</pre></div>)}</div>}
  </div>;
}
export function Review({data,copy,busy}:{data:Ready;copy:()=>void;busy:boolean}){
  const {guest}=useCloud();
  const {role}=useShell();
  const {report:r,review,file}=data;
  const {reference,candidate}=r.request;
  const editable=guest||canEdit(role);
  return <div>
    <div className="if-strip"><h3>Protocol copy</h3>
      <small>{review.boundaries.length} boundaries checked</small></div>
    {review.reason&&<div className="st-block"><p>{review.reason}</p></div>}
    {review.boundaries.map(b=><div className="if-strip" key={b.path}><strong>{b.path||"Full system"}</strong>
      <span>{b.before} → {b.after} states</span><span>{b.pairs} pairs</span><span>{b.properties} rules</span>
      {!!b.reads&&<span>{b.reads} parent readings</span>}
    </div>)}
    {review.changed.map(path=>{
      const offset=unprefix(path,reference);
      return <Delta key={path} to={path} from={offset?join(candidate,offset):candidate}/>;
    })}
    {!review.reason&&<div className="st-block st-list">
      <p>Only the selected occurrence receives the event logic. Physical parameters, rates and other installations stay in place.
        Recheck timing, costs, schedules and physical limits separately.</p>
      {editable&&file?<div><Action primary disabled={busy} onClick={copy}>Copy protocol to draft</Action></div>:
        <p>{editable?"This proof exceeds the portable record limit. Choose a smaller position.":"An editor can copy the protocol into a new draft."}</p>}
    </div>}
    <div className="if-details"><Details side={r.before}/><Details side={r.after}/></div>
    <div className="st-block">
      <h3>Evidence</h3>
      {!file ? <p>No portable evidence was created. Retry a smaller comparison.</p>:<>
        <p>{file.proof.outcome==="refines"?"A second checker verified the initial pair and every required successor.":
          "A second checker reproduced the failing obligation from the public history."}</p>
        <code>{file.expected}</code>
        <small>Source</small><code>{file.source}</code>
        <p>This identifier binds one comparison to the source. It grants no permission to deploy or run the system.</p>
      </>}
    </div>
  </div>;
}
