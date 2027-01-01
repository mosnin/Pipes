"use client";

import { useEffect, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import type { Audit } from "@/domain/studio/boundary/audit";
import type { Account } from "@/domain/studio/boundary/catalog";
import type { SimulationResult } from "@/domain/dynamics/simulate";
import type { Door } from "@/domain/studio/origins/ledger";
import type { OriginResult } from "@/domain/studio/origins/solve";
import { maxProofBytes, originFormat } from "@/domain/studio/origins/evidence";
import { prettyUnit } from "@/domain/studio/evaluate";
import { releaseId } from "@/domain/studio/release";
import { useStudio, message, number } from "../context";
import { saveFile, toggleList } from "../controls";
import { Interval, Histories } from "./charts";
import { Cuts, Distribution } from "./tables";
import { Endpoints, type Request } from "./endpoints";
import "./origins.css";

type Props={b:Audit;account:Account;run:SimulationResult};
type Done={type:"result";source:string;balance:string;ledger:string;id:string;result:OriginResult};
type Ready={type:"ready";inputs:Door[];outputs:Door[]};
type Answer=Ready|Done|{type:"issue";stage:"proof"|"run";reason:string}|{type:"proof";text:string};
const tabs=["Histories","Limits","All exits"] as const;

export function Origins({b,account,run}:Props){
  const {a,exercise}=useStudio();
  const [ports,list]=useState<Ready>();
  const [request,edit]=useState<Request>({});
  const [complete,finish]=useState<Done>();
  const [issue,warn]=useState("");
  const [receipt,verify]=useState("");
  const [busy,saving]=useState(false);
  const [view,choose]=useState<typeof tabs[number]>("Histories");
  const task=useRef<Worker|null>(null);
  const cancel=useRef(()=>{});
  const file=useRef<HTMLInputElement>(null);
  const compare=useRef<File|undefined>(undefined);
  const unit=prettyUnit(b.unit);
  useEffect(()=>{
    let stopped=false;
    cancel.current=()=>{
      stopped=true;task.current?.terminate();task.current=null;
      warn("Origin calculation cancelled.");
    };
    function fail(text:string){
      warn(text);saving(false);task.current?.terminate();task.current=null;
    }
    async function start(){
      try{
        const source=await releaseId(a.book);
        if(stopped)return;
        const worker=new Worker(new URL("./worker.ts",import.meta.url),{type:"module"});
        task.current=worker;
        worker.onerror=e=>{if(!stopped)fail(e.message||"Could not start the origin calculation.");};
        worker.onmessage=async({data:d}:{data:Answer})=>{
          if(stopped||task.current!==worker)return;
          if(d.type==="ready")list(d);
          if(d.type==="result")finish(d);
          if(d.type==="issue"){
            if(d.stage==="proof"){
              verify(d.reason);saving(false);
            }else fail(d.reason);
          }
          if(d.type==="proof"){
            try{
              const f=compare.current;
              if(f){
                const text=new TextDecoder("utf-8",{ignoreBOM:true}).decode(await f.arrayBuffer());
                if(!stopped)verify(text===d.text?"Matches this calculation.":"Mismatch. Compare the model, time windows and ledger IDs. Numerical values may vary across runtimes.");
              }else saveFile("fabric1-origins.txt",d.text,"text/plain");
            }catch(error){if(!stopped)verify(message(error));}
            if(!stopped)saving(false);
          }
        };
        worker.postMessage({type:"run",source,exercise:exercise||undefined,b,account,run,...request});
      }catch(e){if(!stopped)fail(message(e));}
    }
    void start();
    return ()=>{stopped=true;task.current?.terminate();task.current=null;};
  },[a,account,b,exercise,request,run]);

  function change(x:Request){
    edit(x);finish(undefined);warn("");verify("");saving(false);compare.current=undefined;
  }
  function proof(f?:File){
    if(f&&f.size>maxProofBytes){verify("Choose a file of at most 16 MiB.");return;}
    if(!task.current||busy||!complete)return;
    verify("");saving(true);compare.current=f;
    task.current.postMessage({type:"proof"});
  }
  const result=complete?.result;
  return <section className="so" aria-label="Material origins">
    {ports&&<Endpoints ports={ports} b={b} request={request} change={change}/>}
    {issue?<div className="so-line">
      <p role="alert">{issue}</p>
      <Action onClick={()=>change({})}>{ports?"Reset selection":"Retry"}</Action>
    </div>:!result||!complete?<div className="so-line" role="status">
      <p>Tracing recorded movements…</p>
      <Action onClick={()=>cancel.current()}>Cancel trace</Action>
    </div>:<>
      <Interval r={result} unit={unit}/>
      <div className="so-line so-middle">
        {toggleList(tabs,view,choose,"Origin details")}
        <small className="so-right">Input {number(result.supply)} {unit}</small>
      </div>
      {view==="Histories"?<Histories r={result} b={b}/>:view==="Limits"?<Cuts r={result} b={b}/>:<Distribution r={result}/>}
      <div className="so-record">
        <div className="so-line">
          <h3>Verified bounds</h3>
          <small>{number(result.nodes)} store intervals · {number(result.arcs)} transfers</small>
        </div>
        <p>Divisible quantities can mix within each recorded step and transit store. A physical order of arrival, fixed routing or identity tags can narrow this range.</p>
        <p>Numerical residuals · {number(result.residualIn)} added and {number(result.residualOut)} removed. They remain outside the selected groups.</p>
        <div className="sb-actions">
          <Action onClick={()=>saveFile("fabric1-origins.json",JSON.stringify({format:originFormat,source:complete.source,
            balance:complete.balance,ledger:complete.ledger,id:complete.id,scope:[b.scope,...b.also],unit:b.unit,steps:[b.first,b.last],
            timeUnit:a.book.time.unit,times:b.history.times,exercise:exercise||undefined,result},null,2))}>Export trace</Action>
          <Action disabled={busy} onClick={()=>proof()}>Lean certificate</Action>
          <Action disabled={busy} onClick={()=>file.current?.click()}>Check certificate</Action>
          <Input type="file" ref={file} hidden accept=".txt,text/plain" aria-label="Select origin certificate" density="compact"
            onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value="";if(f)proof(f);}}/>
        </div>
        {receipt&&<p role="status">{receipt}</p>}
        <p className="so-id" title={complete.id+" · "+complete.ledger}>{complete.id.slice(0,15)} · {complete.ledger.slice(0,15)} · Check certificate requires an exact file match.</p>
      </div>
    </>}
  </section>;
}
