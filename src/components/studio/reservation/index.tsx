"use client";

import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Assembly} from "@/domain/studio/assemble";
import {capacity} from "@/domain/studio/capacity";
import {prettyUnit} from "@/domain/studio/evaluate";
import {MAX_QUANTITY} from "@/domain/studio/format";
import {pressure,type Pressure} from "@/domain/studio/reservation/pressure";
import {analyze,certificate,printCertificate,verifyFile} from "@/domain/studio/reservation/review";
import {message,useStudio} from "../context";
import {Field,saveFile} from "../controls";
import {Evidence,n} from "./evidence";
import "./review.css";

function Result({test:x,limit,unit,missing}:{test:Pressure;limit:number;unit:string;missing:number}){
  const over=x.count!==null;
  const total=x.trace.peak;
  return <div className="st-block resv-result" aria-live="polite">
    <div className="st-strip"><h3>{!x.count?"Peak demand":"Minimum to exceed the limit"}</h3>
      <small>{over?"Over limit":missing?"Fits at this amount":"Fits"}</small></div>
    <div className="st-reading" data-issue={over}>{x.count?
      <>{n(x.count)} <small>of {n(missing)} missing charges</small></>:
      <>{n(total)} <small>of {n(limit)} {unit}</small></>}</div>
    {x.count===null?<p>{missing?"Every assignment from zero to "+n(x.amount)+" per missing reservation fits. ":
        "All reservations are declared. "}{n(limit-total)} {unit} remaining at peak.</p>:
      x.count===0?<p>Declared load alone is {n(total-limit)} {unit} over. Filling missing amounts cannot reduce it.</p>:
      <p>{x.count===1?"The declared load fits. One additional charge can exceed the limit.":
        "Any "+n(x.count-1)+" charges fit, reaching at most "+n(x.previous!)+" "+unit+"."}{" "}
        This set reaches {n(total)} {unit}, {n(total-limit)} over.</p>}
    {missing>0&&<div className="resv-stat" data-wide={Math.max(x.amount,x.peak,limit)>=1e6}>
      <div><small>Can overlap</small><strong>{n(x.simultaneous)} <small>of {n(missing)}</small></strong></div>
      <div><small>All at {n(x.amount)} {unit}</small><strong>{n(x.peak)} <small>{unit}</small></strong></div>
      <div><small>Limit</small><strong>{n(limit)} <small>{unit}</small></strong></div>
    </div>}
  </div>;
}

export function ReservationReview({poolId,edit}:{poolId:string;edit:(path:string)=>void}){
  const {a,notify}=useStudio();
  const pool=useMemo(()=>capacity(a).find(p=>p.id===poolId)!,[a,poolId]);
  const {tree,evidence:e}=useMemo(()=>analyze(pool),[pool]);
  const suggested=e.first?.amount??e.last?.amount??0;
  const [value,changeAmount]=useState<string>();
  const text=value??String(suggested);
  const amount=Number(text);
  const unit=prettyUnit(pool.unit)||"units";
  const valid=text.trim().length>0&&Number.isSafeInteger(amount)&&amount>=0&&amount<=MAX_QUANTITY;
  const test=useMemo(()=>valid?pressure(tree,amount):null,[valid,tree,amount]);
  const [pending,wait]=useState(false);
  const file=useRef<HTMLInputElement>(null);
  const [status,mark]=useState<{source:Assembly;amount:number;label:string}>();
  const current=useRef<Assembly|null>(a);
  useLayoutEffect(()=>{current.current=a;return ()=>{current.current=null;};},[a]);
  async function exportOrCheck(kind:"lean"|"json"|"check",input?:File){
    if(!test||pending)return;
    wait(true);
    mark(undefined);
    try{
      if(kind==="check"){
        if(!input||input.size>131072)throw new Error("Choose a JSON receipt up to 128 KiB.");
        const r=await verifyFile(a,poolId,await input.text(),amount);
        if(current.current===a)mark({source:a,amount,label:"Matched · "+r.expected.slice(5,15)});
        return;
      }
      const r=await certificate(a,poolId,amount);
      if(current.current!==a)return;
      if(kind==="lean"){
        const {reservationProof}=await import("@/domain/studio/reservation/proof");
        if(current.current===a)saveFile("Reservation.lean",reservationProof(r),"text/plain");
      }else saveFile("fabric1-capacity-"+r.expected.slice(5,15)+".json",printCertificate(r));
    }catch(err){if(current.current===a)notify(message(err),true);}
    finally{wait(false);}
  }
  return <div className="resv-review">
    <div className="st-list st-block">
      <div className="st-strip"><h3>Declared peak</h3><small>{e.missing?n(e.missing)+" missing":"All declared"}</small></div>
      <div className="st-reading resv-fixed" data-issue={e.known>pool.limit}>{n(e.known)} <small>of {n(e.limit)} {unit}</small></div>
      <small>{n(e.instances-e.missing)} of {n(e.instances)} installations declare a reservation. {e.missing?"Others count as zero locally.":""}</small>
      {e.missing>0&&<>
        <Field label={"Per missing charge ("+unit+")"} min={0} max={MAX_QUANTITY} type="number" step={1}
          value={text} onChange={event=>changeAmount(event.currentTarget.value)} disabled={pending}/>
        {e.last?<p>{e.last.amount===0?"Only zero is safe for every gap.":"Any combination up to "+n(e.last.amount)+" per charge fits."}
          {e.first?" At "+n(e.first.amount)+" each, demand can reach "+n(e.first.peak)+" "+unit+".":""}</p>:
          <p>No amount fits under this schedule.</p>}
        <div className="st-actions">
          {e.last&&<Action disabled={pending} onClick={()=>changeAmount(String(e.last!.amount))}>Last safe</Action>}
          {e.first&&<Action disabled={pending} onClick={()=>changeAmount(String(e.first!.amount))}>First over</Action>}
        </div>
      </>}
      <div className="resv-check">
        <h3>Evidence</h3>
        <div className="st-actions">
          <Action disabled={!test||pending} onClick={()=>exportOrCheck("json")}>JSON</Action>
          <Action disabled={!test||pending} onClick={()=>exportOrCheck("lean")}>Lean 4</Action>
          <Action disabled={!test||pending} onClick={()=>file.current?.click()}>Check file</Action>
          <input hidden ref={file} accept=".json,application/json" type="file" aria-label="Choose reservation file"
            onChange={event=>{const f=event.currentTarget.files?.[0];event.currentTarget.value="";if(f)void exportOrCheck("check",f);}}/>
        </div>
        {status?.source===a&&status.amount===amount&&<p role="status">{status.label}</p>}
        <small>JSON must match this system, resource and amount. Both files include numeric structure and revision hashes.</small>
        <details><summary>How to verify</summary>
          <p>Run <code>lean Reservation.lean</code> locally with Lean 4.36.0 or 4.37.1. The proof checks demand and the smallest failing count, when one exists.</p>
          <p>{pool.engine==="pion-wasm"?"Pion WebAssembly":"TypeScript fallback"} checks the same bounded totals here. A proof assumes the declared schedule. Measure actual overlap separately.</p>
        </details>
      </div>
    </div>
    {test?<div>
      <Result test={test} limit={pool.limit} missing={e.missing} unit={unit}/>
      <Evidence pool={pool} tree={tree} test={test} edit={edit} tryAmount={amount=>{if(!pending)changeAmount(String(amount));}}/>
    </div>:<div className="st-block" role="alert">Enter a whole number from 0 to {n(MAX_QUANTITY)}.</div>}
  </div>;
}
