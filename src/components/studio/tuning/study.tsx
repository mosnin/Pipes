"use client";

import {useEffect,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {useCloud} from "@/components/cloud/data";
import {calculation} from "../calculation";
import {Head,Segments} from "../controls";
import {CheckTabs} from "../checks";
import {useStudio} from "../context";
import type {Request} from "@/domain/studio/tuning/bounds";
import {reportBytes} from "@/domain/studio/tuning/replay";
import {exampleStudy,challengeStudy} from "@/domain/studio/tuning/examples";
import {SetupPane,promote,type Tab} from "./setup";
import {Plan} from "./plan";
import {Before,Outcome} from "./outcome";
import type {Answer,Input} from "./worker";
import "./tuning.css";

type Review={request:Request;answer:Answer;restored?:boolean};
export function Tuning(){
  const {a,update,change}=useStudio(),{book}=a;
  const {params}=useCloud();
  const stress=params.get("panel")==="stress";
  const [request,edit]=useState<Request>(()=>(stress?challengeStudy(a):undefined)??exampleStudy(a)??{settings:[]});
  const [queued,start]=useState<{request:Request;file?:File}>();
  const file=useRef<HTMLInputElement>(null);
  const [record,accept]=useState<Review>();
  const [tab,choose]=useState<Tab>(stress?"Stress":"Settings");
  const [pane,show]=useState<"Inputs"|"Results">("Inputs");
  const [recent,note]=useState<number>();
  const body=useRef<HTMLDivElement>(null);
  const top=()=>{if(body.current)body.current.scrollTop=0;};
  const set=(s:Request)=>{edit(s);show("Inputs");note(undefined);};
  useEffect(()=>{
    if(!queued)return;
    const job=calculation<Answer>(()=>new Worker(new URL("./worker.ts",import.meta.url),{type:"module"}));
    const finish=(answer:Answer)=>{
      job.terminate();
      const restored=!!queued.file&&"report" in answer;
      const next=restored&&"report" in answer?answer.report.request:queued.request;
      if(restored){edit(next);choose(next.challenge?"Stress":"Settings");}
      accept({request:next,answer,restored});start(undefined);show("report" in answer?"Results":"Inputs");
      top();
    };
    job.onmessage=e=>finish(e.data);
    job.onerror=error=>finish({error});
    job.start({book,...queued} satisfies Input);
    return ()=>job.terminate();
  },[book,queued]);
  const answer=record?.request===request?record.answer:undefined;
  const success=answer&&"report" in answer?answer:undefined;
  const r=success?.report;
  const prior=record&&!answer&&"report" in record.answer?record:undefined;
  const moved=recent===undefined?undefined:request.design?.[recent];
  const midpoint=moved?.values.map(v=>({...v,value:v.value/2+a.controls.get(v.path)!/2}));
  function begin(file?:File){
    top();note(undefined);
    if(file&&file.size>reportBytes){
      accept({request,answer:{error:"Choose a tuning review up to 6 MiB."}});return;
    }
    start({request,file});
  }
  function revise(index:number){
    const next=promote(request,index);
    set(next);note(next.design!.length-1);
    choose("Cases");top();
  }
  const controls=!!a.controls.size&&!!a.goals.length;
  const plan=!r&&!!request.challenge;
  const cases=(request.design?.length??0)+1+(r?.exchange?.added.length??0);
  return <div className="st-scroll tu" ref={body} aria-busy={!!queued}>
    <CheckTabs/>
    <Head title="Design tuning" detail={cases+" design "+(cases===1?"case":"cases")+" · "+(request.reserved?.length??0)+" reserved · "+(book.scenarios?.length??0)+" scenarios"+(request.challenge?" · Stress grid":"")}>
      {queued?<Action onClick={()=>start(undefined)}>Stop search</Action>:<>
        {prior&&<Action onClick={()=>{set(prior.request);show("Results");top();}}>Restore last review</Action>}
        {controls&&<>
          <Action onClick={()=>file.current?.click()}>Check file</Action>
          <input hidden type="file" ref={file} aria-label="Check a tuning review" accept=".json,application/json"
            onChange={e=>{
              const value=e.currentTarget.files?.[0];
              e.currentTarget.value="";
              if(value)begin(value);
            }}/>
          <Action primary disabled={!request.settings.length} onClick={()=>begin()}>{r?"Run again":"Run search"}</Action>
        </>}
      </>}
    </Head>
    {!controls?<div className="st-block tu-form">
      <p>Add a saved measurement and an adjustable setting before tuning this system.</p>
      <div><Action onClick={()=>change("Build")}>Edit system</Action></div></div>:<>
      {queued&&<p role="status" className="st-block">Testing bounded changes and replaying requirements…</p>}
      {r&&record?.restored&&<p role="status" data-ok className="st-block">Rechecked · {r.expected.slice(4,14)} · No edits applied</p>}
      {answer&&"error" in answer&&<p className="st-block" role="alert" data-alert>{answer.error}</p>}
      {moved&&midpoint&&<div className="st-block tu-line tu-promoted">
        <p>{moved.name} now guides the search. Test halfway between the original and this case.</p>
        {(request.reserved?.length??0)<8&&<Action onClick={()=>set({...request,reserved:[...request.reserved??[],
          {name:"Midpoint "+(recent!+1),values:midpoint}]})}>Reserve midpoint</Action>}
      </div>}
      <div className="tu-tabs"><Segments values={["Inputs",plan?"Plan":"Results"] as const} value={pane==="Results"&&plan?"Plan":pane}
        onChange={v=>{show(v==="Inputs"?v:"Results");top();}} label="Design tuning"/></div>
      <div className="tu-layout" data-pane={pane} inert={!!queued}>
        <SetupPane key={record?.restored&&"report" in record.answer?record.answer.report.expected:"current"} request={request} set={set} r={r} section={tab} choose={choose}/>
        <div className="tu-main">
          {r?<Outcome r={r} key={r.expected} revise={revise}
            requireDecay={()=>{
              const next={...request,stability:"required" as const};
              edit(next);note(undefined);top();start({request:next});
            }}
            apply={success?.book?()=>update(()=>success.book!,"Applied the checked settings","Checks"):undefined}/>:<>{plan&&<Plan request={request}/>}<Before/></>}
        </div>
      </div>
    </>}
  </div>;
}
