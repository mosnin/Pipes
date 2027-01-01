"use client";

import { useEffect, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import type { Study } from "@/domain/studio/study";
import { retained } from "@/domain/studio/schedules/authority";
import type { Dispatch } from "@/domain/studio/schedules/dispatch";
import type { NestOptions, NestRequest, NestResult } from "@/domain/studio/schedules/nested";
import { message, useStudio } from "./context";
import { Menu, saveFile } from "./controls";
import { label } from "./dispatch-walk";

const count=(n:number)=>n.toLocaleString("en-US");

function Review({result}: {result:NestResult}) {
  const {update,rehearse}=useStudio();
  const {book,verdict:v}=result;
  const raw=result.mode==="observe"?result.verdict:undefined;
  const plan=result.mode!=="observe"?result.verdict:undefined;
  const proof=plan?.proof,replay=plan?.replay;
  const graph=raw??plan!.before;
  const issues=graph.issues.map(t=>t.rule);
  const ongoing=replay?.named.filter(r=>!r.ok).map(r=>r.id);
  function open() {
    if(book&&update(()=>book,"Opened the nested rehearsal. Inspect its events before saving.","Scenarios",""))rehearse(v.id);
  }
  return <div className="st-list dp-review">
    <div className="st-strip" role="status">
      <h3 data-ok={!!replay||raw?.verified}>
        {raw?"Order "+v.order+" replayed":replay?"Completion verified":"Coordination on hold"}
      </h3>
      <span>{v.path} · {v.id}</span>
    </div>
    {replay && proof && <div className="dp-facts">
      <span>Orders checked<strong>{plan!.orders}</strong></span>
      <span>Event bound<strong>{proof.returnWithin}</strong></span>
      <span>Nested states<strong>{count(proof.reachable)}</strong></span>
      <span>New guards<strong>{proof.guards}</strong></span>
    </div>}
    <p>Before coordination · {count(graph.states)} states · {graph.complete?graph.unresolved+" unresolved "+(graph.unresolved===1?"rule":"rules"):graph.limit+" limit"}
      {graph.deadlocks?" · "+graph.deadlocks+" deadlocks":""}
      {issues.length>0?" · "+issues.join(", ")+(issues.length<graph.unresolved?"…":""):""}</p>
    {raw && <p>Matched {raw.witnesses[0].signals} signals and {raw.witnesses[0].attempts} command attempts on the original clock.
      {raw.witnesses.length>1?" Also matched at half step.":""}
      {!graph.verified?" This run alone cannot guarantee completion.":""}</p>}
    {plan?.reason && <p className="sg-alert">{plan.reason}</p>}
    {plan?.counter && <p>Added memory · {plan.counter.values} values · {plan.counter.mode} on {[plan.counter.event,...plan.counter.also??[]].join(", ")}.
      Repeated states require at least {plan.minimum} values.</p>}
    {replay && proof && <>
      <p>After a request, every event path finishes within {proof.returnWithin} events including the request.
        All {plan!.after?.rules} state rules passed. {count(proof.cuts)} plant transitions are restricted while the policy is active.</p>
      <p>Matched {count(replay.values)} signal samples and {count(replay.attempts)} original command attempts across {replay.runs} replays and {replay.named.length} existing scenarios.
        {replay.required?" All "+replay.required+" design requirements passed.":""}</p>
      {!!ongoing?.length && <p className="sg-alert">Unchanged scenarios with unmet checks · {ongoing.join(", ")}</p>}
    </>}
    <div className="st-actions">
      <Action onClick={()=>saveFile("nested-review.json",JSON.stringify(v,null,2))}>Review JSON</Action>
      {book && <Action onClick={open} primary>{raw?"Open rehearsal draft":"Open coordinated draft"}</Action>}
    </div>
  </div>;
}

export function DispatchRehearsal({data,d,study}:{data:Study;d:Dispatch;study?:string}) {
  const {a}=useStudio();
  const paths=retained(d.root).sort((a,b)=>a-b);
  const [order,select]=useState(paths[0]);
  const [mode,setMode]=useState<NestOptions["mode"]>("preserve");
  const [issue,problem]=useState("");
  const [result,show]=useState<NestResult>();
  const [busy,run]=useState(false);
  const current=useRef<Worker|null>(null);
  useEffect(()=>()=>{current.current?.terminate();current.current=null;},[]);
  function cancel(){
    current.current?.terminate();
    current.current=null;
    run(false);
  }
  function clear(){cancel();show(undefined);problem("");}
  function verify() {
    clear();
    try {
      const worker=new Worker(new URL("./dispatch-worker.ts",import.meta.url),{type:"module"});
      current.current=worker;
      run(true);
      worker.onerror=e=>{
        if(current.current===worker){problem(e.message||"Could not load the simulation worker.");cancel();}
      };
      worker.onmessage=({data}:{data:{result?:NestResult;reason?:string}})=>{
        if(current.current!==worker)return;
        show(data.result);problem(data.reason??"");cancel();
      };
      const request:NestRequest={book:a.book,data,candidate:d.ids[0],control:d.control,study,nested:{order,mode}};
      worker.postMessage(request);
    } catch(err) {problem(message(err));cancel();}
  }
  const {width,slots,fixed}=d.game;
  const options=paths.map(i=>{
    const tail=Array.from({length:slots-fixed.length},(_,j)=>Math.floor(i/width**j)%width);
    return {value:String(i),label:"Order "+i+" · "+label([...fixed,...tail])};
  });
  return <div className="st-block st-list dp-nest">
    <div className="st-strip"><h3>Test inside the parent</h3><span>Design {d.ids[0]} · {paths.length} retained</span></div>
    <p>Attach the policy to a copy of the tested system. A request starts the policy. The scenario supplies the timed inputs.</p>
    <div className="dp-controls">
      <Menu label="Draft scenario" value={String(order)} options={options} choose={v=>{clear();select(Number(v));}}/>
      <Menu label="Completion check" value={mode} options={[
        {value:"observe",label:"Observe one order"},{value:"preserve",label:"Preserve detours"},{value:"direct",label:"Direct progress"}
      ]} choose={v=>{clear();setMode(v as typeof mode);}}/>
    </div>
    <small>{mode==="observe"?"Replay this order and inspect all state rules without adding guards.":
      "Keep every admitted order. Only controllable plant events may wait during an active request."}</small>
    <div className="st-actions">
      {busy?<><Action onClick={cancel}>Cancel</Action><span role="status">Checking the nested system…</span></>:
        <Action onClick={verify}>{mode==="observe"?"Rehearse order":"Protect progress"}</Action>}
    </div>
    {issue && <p role="alert" className="sg-alert">{issue}</p>}
    {result && <Review result={result}/>}
  </div>;
}
