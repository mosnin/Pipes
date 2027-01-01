"use client";

import { useRef, useState } from "react";
import { prettyUnit } from "@/domain/studio/evaluate";
import { Action } from "@/components/cloud/ui";
import { follow, record, type Journal, type Entry } from "@/domain/studio/transitions/ledger";
import type { Packet } from "@/domain/studio/transitions/run";
import { message, number } from "../context";
import { Field, saveFile } from "../controls";

const labels={waiting:"Waiting for receipts",review:"Independent review",held:"Handoff held",complete:"Rehearsal complete"};

export function Rehearsal({file,log,update}:{file:Packet;log:Journal;update:(v:Journal)=>void}){
  const {quote,schedule:s,rule,facts}=file.report;
  const [issue,warn]=useState("");
  const [reading,change]=useState<string>();
  const picker=useRef<HTMLInputElement>(null);
  const state=follow(file,log);
  const {round,status,reviewed,known}=state;
  const step=s.steps[reviewed];
  const stops=log.entries.length>=192;
  const write=(entries:Entry[])=>{
    change(undefined);warn("");update({plan:file.digest,entries});
  };
  const report=(e:Entry)=>write(log.entries.concat(e));
  const append=(job:number,outcome:"confirmed"|"uncertain"|"failed")=>{
    const change=quote.changes[job],count=rule.workers[change.path]??1;
    const offset=step.jobs.slice(0,step.jobs.indexOf(job))
      .reduce((n,j)=>n+(rule.workers[quote.changes[j].path]??1),0);
    report({kind:"setting",round,job,receipt:"example-"+round+"-"+job,outcome,
      crew:Array.from({length:count},(_,i)=>"agent-"+(offset+i+1)),
      ...(outcome==="confirmed"?{value:change.to}:{})});
  };
  const value=reading??String(facts[step?.to]?.value??"");
  const review=(accepted:boolean)=>report({kind:"review",round,receipt:"review-"+round,reviewer:"reviewer",reading:Number(value),accepted});
  const restore=async(input:File)=>{
    warn("");
    if(input.size>1024*1024)return warn("Choose a journal under 1 MiB.");
    try{
      const data:unknown=JSON.parse(await input.text());
      follow(file,data);
      write(record.parse(data).entries);
    }catch(e){warn(e instanceof SyntaxError?"Choose a valid journal in JSON.":message(e).slice(0,340));}
  };
  const seen=new Set<string>();
  const repeated=log.entries.map(e=>{
    const hit=seen.has(e.receipt);seen.add(e.receipt);return hit;
  });
  const tail=log.entries.at(-1);
  return <div className="cc-layout">
    <div>
      <div className="cc-folder">
        <strong role="status">{labels[status]}</strong>
        <span>{reviewed} of {s.steps.length} rounds reviewed</span>
      </div>
      <div className="cc-notes">
        <p>Simulate an acknowledgment from each team and an independent reading at the end of each round. This rehearsal uses local names. It cannot verify identity, issue permissions or run jobs.</p>
        {state.issue&&<p role="alert">{state.stop!==undefined?"Receipt "+(state.stop+1)+" · ":""}{state.issue}</p>}
        {stops&&<p role="alert">This journal contains 192 reports. Export before starting again.</p>}
      </div>
      {state.pending.map(job=>{
        const setting=quote.changes[job];
        return <div key={job} className="cc-folder handoff-receipt">
          <div className="cc-caption">
            <strong>{setting.path}</strong>
            <span>{number(setting.from)} → {number(setting.to)} {prettyUnit(setting.unit)} · Team of {rule.workers[setting.path]??1}</span>
          </div>
          <div className="cc-flex">
            <Action disabled={stops} aria-label={"Confirm "+setting.path} onClick={()=>append(job,"confirmed")}>Confirm</Action>
            <Action disabled={stops} aria-label={"Uncertain "+setting.path} onClick={()=>append(job,"uncertain")}>Uncertain</Action>
            <Action disabled={stops} aria-label={"Fail "+setting.path} onClick={()=>append(job,"failed")}>Fail</Action>
          </div>
        </div>;
      })}
      {status==="review"&&<div className="cc-notes">
        <h3>Review round {round}</h3>
        <Field label="Observed reading" type="number" value={value} onChange={e=>change(e.target.value)}
          help={"Defaults to the simulated half-step value for case "+step.to+"."}/>
        <div className="cc-flex">
          <Action primary onClick={()=>review(true)} disabled={stops||!value.trim()||!Number.isFinite(Number(value))}>Accept round</Action>
          <Action onClick={()=>review(false)} disabled={stops||!value.trim()||!Number.isFinite(Number(value))}>Decline</Action>
        </div>
      </div>}
      {status==="complete"&&<p className="cc-bordered">Each proposed value has a receipt and each round has an accepted review. No external action was taken.</p>}
      <div className="cc-flex cc-bordered">
        <Action disabled={!tail||stops||!!state.issue} onClick={()=>tail&&report(tail)}>Repeat receipt</Action>
        <Action disabled={!tail} onClick={()=>write(log.entries.slice(0,-1))}>Undo last</Action>
        <Action disabled={!tail} onClick={()=>write([])}>Reset rehearsal</Action>
      </div>
      {log.entries.map((e,i)=><div key={i} className="cc-folder">
        <div>
          <strong>{i+1} · {e.kind==="setting"?quote.changes[e.job]?.path??"Unknown change":"Review"}</strong>
          <code>{e.receipt}</code>
        </div>
        <span>{i===state.stop?"Held":i>(state.stop??Infinity)?"Unchecked":repeated[i]?"Repeat · counted once":e.kind==="setting"?e.outcome:
          e.accepted?"accepted · "+number(e.reading):"declined"}</span>
      </div>)}
    </div>
    <aside className="cc-notes handoff-panel">
      <h3>Rehearsal record</h3>
      <dl>
        <dt>Round</dt><dd>{round}</dd>
        <dt>Last confirmed case</dt><dd>{known}</dd>
        <dt>Simulated reading</dt><dd>{number(facts[known].value)}</dd>
        <dt>Required</dt><dd>{rule.direction==="minimum"?"≥":"≤"} {number(rule.bound)}</dd>
        <dt>Repeated receipts</dt><dd>{state.duplicates}</dd>
      </dl>
      <div className="cc-flex">
        <input hidden ref={picker} type="file" accept=".json" aria-label="Journal file"
          onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void restore(f);}}/>
        <Action disabled={!tail} onClick={()=>saveFile("rehearsal.json",JSON.stringify(log,null,2))}>Save journal</Action>
        <Action onClick={()=>picker.current?.click()}>Load journal</Action>
      </div>
      {issue&&<p role="alert">{issue}</p>}
      <p>Use this plan reference for an agent to check the journal. Receipts belong to the exact source, rules and evidence.</p>
      <code>{file.digest}</code>
      <p>Loading a journal replaces this local rehearsal. Save before editing settings, switching systems or leaving this view.</p>
    </aside>
  </div>;
}
