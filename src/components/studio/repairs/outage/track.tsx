"use client";

import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Target} from "@/domain/studio/repairs/outage/report";
import {budgetCurve,type OutageRecord} from "../../../../../integrations/fabric1/outages.mjs";
import {outageMetrics} from "../../../../../integrations/fabric1/repair-metrics.mjs";
import {saveFile} from "../../controls";
import {amount,pct} from "../plot";
import {statusText} from "./plot";
import "./track.css";

type Entry={title:string;record:OutageRecord};
const sign=(n:number)=>(n>0?"+":"")+amount(n*100);
const diff=(n:number)=>sign(n)+" pp";

export function Tracking({entries,target,busy}:{entries:Entry[];target:Target;busy:boolean}){
  const [anchor,select]=useState("");
  const [hidden,hide]=useState<string[]>([]);
  const [saving,write]=useState(false);
  const [error,warn]=useState("");
  const base=entries.find(e=>e.record.reference===anchor)??entries[0];
  const ordered=[base,...entries.filter(e=>e!==base)];
  const included=ordered.filter(e=>e===base||!hidden.includes(e.record.reference));
  const rules=new Map([["responsive",0]]);
  const rows=included.map(({title,record})=>{
    const {reference,rule}=record;
    if(!rules.has(rule))rules.set(rule,rules.size);
    const {reference:_,...body}=record;
    const fn=budgetCurve(body);
    const risk=fn.risk(target.budget,target.allowed);
    const tail=fn.tail(target.level);
    return {title,reference,risk,tail,policy:rules.get(rule)};
  });
  const ref=rows[0].risk;
  const top=Math.min(1,Math.max(.01,Math.ceil(10*Math.max(target.allowed,...rows.map(r=>r.risk.high)))/10));
  const length=(n:number)=>n/top*100+"%";
  const locked=busy||saving;
  async function exportFile(){
    write(true);warn("");
    try{
      const data=await outageMetrics(included.map(e=>e.record),rows.map(r=>r.reference),target);
      saveFile("fabric1-outage-metrics.json",JSON.stringify(data));
    }catch{warn("Review the comparison and recalculate any changed curves.");}
    finally{write(false);}
  }
  return <section className="frr-padded fob-track" aria-label="MLflow comparison">
    <div className="frr-line">
      <h3>Compare repair plans</h3>
      <div className="st-actions">
        <a className="ref" target="_blank" rel="noreferrer" href="https://docs.admetos.si/pipes/repair-tracking">MLflow guide</a>
        <Action disabled={locked} onClick={()=>void exportFile()}>Export comparison</Action>
      </div>
    </div>
    <p>Each case becomes a child run. The first is the reference. {entries.length===1?
      "Test one more crew or evaluate a different rule to compare plans.":"Choose a reference or exclude cases before exporting."}</p>
    <div className="fob-ribbon">
      <span>More than <strong>{amount(target.budget)} min</strong></span>
      <span>Limit <strong>{pct(target.allowed)}</strong></span>
      <span>Scale <strong>0–{pct(top)}</strong></span>
    </div>
    <ol>
      {rows.map(({title,risk,tail,reference,policy},i)=>{
        const low=risk.low-ref.high,high=risk.high-ref.low;
        const margin=low>0?"Higher":high<0?"Lower":"Overlapping margins";
        return <li key={reference}>
          <div>
            <strong>Case {i+1} · {title}</strong>
            <small>Rule {policy} · {statusText[risk.status]}</small>
          </div>
          <div>
            <strong>{pct(risk.chance)}</strong>
            <span className="fob-bar" aria-hidden="true">
              <i style={{width:length(risk.chance)}}/><b style={{left:length(target.allowed)}}/>
            </span>
          </div>
          <div>
            <strong>{i?diff(risk.chance-ref.chance):"Reference"}</strong>
            <small>{i?margin:"Case 1"}</small>
          </div>
          <div>
            <strong>{amount(tail.worst)} min</strong>
            <small>Worst {pct(1-target.level)} average</small>
          </div>
          <div className="st-actions">
            {i>0&&<>
              <Action disabled={locked} aria-label={"Make case "+(i+1)+" reference"}
                onClick={()=>{select(reference);hide(hidden.filter(v=>v!==reference&&v!==base.record.reference));}}>Set reference</Action>
              <Action disabled={locked} aria-label={"Exclude case "+(i+1)}
                onClick={()=>hide([...hidden,reference])}>Exclude</Action>
            </>}
          </div>
        </li>;
      })}
    </ol>
    {included.length<ordered.length&&<div className="frr-line">
      <small>{ordered.length-included.length} excluded</small>
      <Action disabled={locked} onClick={()=>hide([])}>Restore all</Action>
    </div>}
    <p>Changes are in percentage points (pp). Higher and lower compare numerical margins. Actual rates and operating conditions can vary.</p>
    <p>Export includes staffing, rule numbers, study settings and curve values. It omits names and identifiers. Keep the file private and check it locally before sending data to a tracker.</p>
    {error&&<p role="alert" className="frr-alert">{error}</p>}
  </section>;
}
