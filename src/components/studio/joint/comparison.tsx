"use client";

import {useMemo} from "react";
import {Action} from "@/components/cloud/ui";
import {effects,type Effects} from "@/domain/studio/architecture/effects";
import {prettyUnit} from "@/domain/studio/evaluate";
import type {Family} from "@/domain/studio/format";
import type {Study} from "@/domain/studio/study";
import {message,number,useStudio} from "../context";
import {implementationName} from "../architecture-library";

type Item=Effects["rows"][number];
const signed=(v?:number)=>(v!=null&&v>0?"+":"")+number(v);
function describe(r?:Item["alone"]){
  if(!r)return "Unobserved";
  if(!r.valid)return "Unreliable";
  if(!r.pass)return r.missed+" failed "+(r.missed===1?"pair":"pairs");
  return "Passed";
}
function Case({row,which,inspect}:{row:Item;which:"alone"|"without";inspect:(id:number)=>void}){
  const {a}=useStudio();
  const r=row[which],failure=r?.failed;
  const details=failure?[...failure.criteria.map(i=>a.goals[i]?.name??"Mission risk"),...failure.other]:[];
  return <div>
    <small>{which==="without"?"Without this change":"This change alone"}</small>
    <div className="st-strip">
      <span data-status={r?.pass?"ok":r?.valid?"warn":""}>{describe(r)}</span>
      {r&&<Action type="button" aria-label={"Inspect "+which+" "+row.path} onClick={()=>inspect(r.id)}>{r.id?"Design "+r.id:"Baseline"}</Action>}
    </div>
    {r?.value!==undefined&&<small>{number(r.value)}</small>}
    {failure&&r?.valid&&!!details.length&&<details>
      <summary>Case {failure.condition+1} · {failure.step} step</summary>
      <small>{details.join(", ")}{failure.total>failure.criteria.length?" and "+(failure.total-failure.criteria.length)+" more":""}</small>
    </details>}
  </div>;
}
export function Comparison({data,id,family,inspect}:{data:Study;id:number;family:Family;inspect:(id:number)=>void}){
  const {a,report}=useStudio();
  const result=useMemo(()=>{
    try{return {value:effects(data,family,id)};}catch(e){return {error:message(e)};}
  },[data,family,id]);
  const v=result.value;
  if(!v)return <div className="st-block"><p role="alert">{result.error}</p></div>;
  const reading=v.objective?.reading;
  const unit=reading!==undefined?prettyUnit(report?.readings[reading]?.unit):"";
  const scale=Math.max(...v.rows.map(r=>Math.abs(r.average??0)),1e-20);
  const names=new Map(family.variants.map(x=>[x.id,implementationName(x)]));
  return <div className="st-block st-list jd-comparison">
    <div className="st-strip">
      <h3>{id?"Design "+id+" · Effects":"Installed design"}</h3>
      <small>{v.usable} of {v.expected} combinations usable</small>
    </div>
    {!v.rows.length?<p>Choose a different design to compare its changes with the installed system.</p>:<>
      {v.objective&&<div className="jd-summary">
        <small>Worst {a.goals[reading!]?.name.toLowerCase()}{unit?" · "+unit:""} · {v.objective.direction==="min"?"lower":"higher"} is better</small>
        <div><strong>{number(v.baseline.value)} → {number(v.chosen.value)}</strong>
          <span>Change {signed(v.delta)}</span>
          {v.interaction!==undefined&&v.rows.length>1&&<span>Interaction {signed(v.interaction)}</span>}
        </div>
      </div>}
      {!v.complete&&<p role="status">{v.observed} observed. Missing or unreliable combinations prevent a complete attribution.</p>}
      {v.rows.map(row=>{
        const value=typeof row.change==="string"?(names.get(row.change)??row.change):number(row.change);
        const before=typeof row.change==="string"?a.scopes.get(row.path)?.definition.name:number(a.controls.get(row.path));
        const avg=row.average;
        return <div key={row.path} className="st-list jd-effect">
          <div className="st-strip">
            <h3>{row.path}</h3>
            <small data-status={row.needed?"ok":""}>{row.needed===undefined?"Necessity unknown":row.needed?"Required for this pass":"Still passes without"}</small>
          </div>
          <span>{before} → {value}</span>
          {avg!==undefined&&<div className="jd-marginal">
            <div aria-hidden><i style={{left:(50+Math.min(0,avg)*50/scale)+"%",width:Math.abs(avg)*50/scale+"%"}}/></div>
            <small>Average effect {signed(avg)}</small>
          </div>}
          <div className="jd-neighbors">
            <Case row={row} which="without" inspect={inspect}/><Case row={row} which="alone" inspect={inspect}/>
          </div>
        </div>;
      })}
      <p>Removing a change tests whether this design still passes. A different design could also pass. Only screening cases at both time steps count here.</p>
      {v.objective&&v.complete&&<small>Each average is the contribution to the worst reading across every order of adding the changes (Shapley value). Interaction is the combined change minus the sum of the individual changes. A change can help meet a limit even when it worsens this reading.</small>}
    </>}
  </div>;
}
