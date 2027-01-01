"use client";

import {useMemo} from "react";
import {planStudy} from "@/domain/studio/tuning/search";
import type {Request} from "@/domain/studio/tuning/bounds";
import type {Assembly} from "@/domain/studio/assemble";
import {ModelError} from "@/domain/studio/format";
import {useStudio} from "../context";
import {n} from "../adjoint/numbers";

function read(a:Assembly,request:Request){
  try{return planStudy(a,request);}
  catch(error){
    if(error instanceof ModelError)return error.message;
    throw error;
  }
}

export function Plan({request}:{request:Request}){
  const {a}=useStudio();
  const draft=useMemo(()=>read(a,request),[a,request]);
  if(typeof draft==="string")return <section className="st-block tu-form tu-plan">
    <h3>Check the test plan</h3>
    <p data-alert>{draft}</p>
  </section>;
  const {s,points,budget,reserved,limit,overview}=draft;
  const factors=s.challenge?.factors??[];
  const {design,revisions,canRevise,replays}=overview;
  const rows=[{name:"Base",changes:{} as Record<string,number>},...points];
  const wide=factors.length>3;
  return <section className="st-block tu-findings tu-plan" aria-label="Test plan">
    <div className="tu-line"><h3>Test plan</h3><small>{budget} credits available</small></div>
    <div className="tu-summary">
      <span><small>Paired tests</small><strong>{replays/2} × 2</strong></span>
      <span><small>Search &amp; screen</small><strong>{limit}</strong></span>
      <span><small>Final replay</small><strong>{reserved}</strong></span>
    </div>
    {revisions>0?<p>Up to {revisions} more {revisions===1?"pass":"passes"} if a test misses and the search budget allows.</p>:
      <p>The search uses {design===1?"only the base":design+" design cases"}. Grid results will stay out of the search.</p>}
    {revisions>0&&!canRevise&&<p data-alert>The budget covers replay but leaves too little for a second search.</p>}
    <div className="tu-line"><h3>Joint inputs</h3><small>{points.length} beyond the base</small></div>
    <div className="tu-preview" tabIndex={wide?0:undefined} role={wide?"region":undefined}
      aria-label={wide?"Scroll through inputs":undefined}>
      <table aria-label="Planned operating conditions" style={{minWidth:(1+factors.length)*72}}>
        <thead><tr><th>Case</th>{factors.map((f,i)=><th key={f.path} title={f.path}>Input {i+1}</th>)}</tr></thead>
        <tbody>{rows.map(row=><tr key={row.name}><td>{row.name}</td>
          {factors.map(f=>{
            const delta=Object.hasOwn(row.changes,f.path);
            const value=delta?row.changes[f.path]:a.controls.get(f.path)!;
            return <td key={f.path} data-change={delta} title={f.path+" = "+value}>{n(value)}</td>;
          })}</tr>)}</tbody>
      </table>
    </div>
    <div className="tu-levels">{factors.map((f,i)=><small key={f.path}>Input {i+1} · {f.path}</small>)}</div>
    <p>Dimmed values keep the base setting. Reserved cases only run after the search ends.</p>
  </section>;
}
