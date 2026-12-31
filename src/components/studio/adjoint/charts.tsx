"use client";

import {useState} from "react";
import {Action,Filter} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import type {Report} from "@/domain/studio/adjoint/review";
import {n,qty,signed,span} from "./numbers";

type Row=Report["selected"];
function Bar({row,peak}:{row:Row;peak:number}){
  const v=row.reference??0;
  return <span aria-hidden className="sv-scale"><i data-negative={v<0}
    style={{width:50*Math.abs(v)/(peak||1)+"%"}}/></span>;
}
const rows=10;
export function Ranking({r,choose}:{r:Report;choose:(path:string)=>void}){
  const [search,filter]=useState("");
  const [page,go]=useState(Math.floor(r.at/rows));
  const q=search.toLowerCase().trim();
  const all=r.settings.filter(v=>!q||[v.path,v.name,v.key].some(s=>s.toLowerCase().includes(q)));
  const pages=Math.max(1,Math.ceil(all.length/rows)),start=rows*Math.min(page,pages-1);
  const peak=Math.abs(all[0]?.reference??0);
  return <section className="sv-index" aria-label="Ranked settings">
    <div className="st-block sv-find"><h3>{r.request.together?"Definitions":"Installed settings"} · {all.length}</h3>
      <Filter label="Find a setting" value={search} change={s=>{filter(s);go(0);}}/></div>
    <div className="sv-caption"><span>Setting</span><span>Effect of +1%</span></div>
    {!all.length&&<div className="st-block"><p>No matching settings.</p></div>}
    {all.slice(start,start+rows).map(v=><SurfaceButton key={v.key}
      aria-label={"Inspect "+v.path} aria-pressed={v.key===r.selected.key}
      surface="studioSettingRow" onClick={()=>choose(v.path)}>
      <span><strong>{v.name}{v.copies>1&&" × "+v.copies}</strong>
        <small>{v.key}</small></span>
      <Bar row={v} peak={peak}/><span title={"Slope "+n(v.slope)}>{v.reference===null?"No scale":signed(v.reference)}</span>
    </SurfaceButton>)}
    <div className="st-block">
      {pages>1&&<div className="sv-pages">
        <Action disabled={!start} onClick={()=>go(Math.max(0,start/rows-1))}>Previous</Action>
        <small>{start+1}–{Math.min(all.length,start+rows)} of {all.length}</small>
        <Action disabled={start+rows>=all.length} onClick={()=>go(start/rows+1)}>Next</Action>
      </div>}
      <p>Estimated change in {r.goal.name} for a positive step of 1% of each setting’s magnitude.
        {r.request.together?" Each copy gets the same increment, based on the largest magnitude.":""} Zero settings have no percentage scale.</p>
    </div>
  </section>;
}

export function TimeChart({r}:{r:Report}){
  const {initial,initialPositive,initialNegative,windows,mass}=r.steps;
  const peak=Math.max(...windows.flatMap(b=>[b.positive,-b.negative]));
  const [index,set]=useState<number>();
  const focus=windows[index??-1];
  const height=(x:number)=>Math.min(50,Math.abs(x)/(peak||1)*50)+"%";
  return <div className="sv-time">
    <div className="sv-line"><h3>When the setting matters</h3><small>Initial state {signed(initial)}</small></div>
    {initialPositive>0&&initialNegative<0&&<p>Initial contributions {signed(initialPositive)} and {signed(initialNegative)}.</p>}
    {windows.length?<><div className="sv-plot" role="group" aria-label="Slope over time">
      {windows.map((v,i)=><SurfaceButton surface="studioEffectBin" key={v.lo} aria-pressed={index===i}
        aria-label={span(v.from,v.to,r.clock)+" · "+signed(v.net)}
        onClick={()=>set(i)} onFocus={()=>set(i)} onMouseEnter={()=>set(i)}
        onKeyDown={e=>{
          if(e.key!=="ArrowRight"&&e.key!=="ArrowLeft")return;
          e.preventDefault();
          const neighbor=e.key==="ArrowRight"?e.currentTarget.nextElementSibling:e.currentTarget.previousElementSibling;
          if(neighbor instanceof HTMLElement)neighbor.focus();
        }}>
        <i style={{height:height(v.positive)}}/><i data-negative style={{height:height(v.negative)}}/>
      </SurfaceButton>)}
    </div>
    <div className="sv-line sv-axis"><small>{qty(windows[0].from,r.clock)}</small>
      <small>±{n(peak)}</small><small>{qty(windows.at(-1)!.to,r.clock)}</small></div>
    <p aria-live="polite">{focus?<>{span(focus.from,focus.to,r.clock)} · {signed(focus.positive)} and {signed(focus.negative)} · Net <strong>{signed(focus.net)}</strong></>:
      "Select an interval to compare positive and negative contributions."}</p></>:
    <p>{initial?"The entire effect comes from the initial state.":r.check.status==="disagreement"?"The sampled slope is zero. The finite changes give different results.":"The sampled slope is zero."}</p>}
    {mass>0&&Math.abs(r.selected.slope)<mass*.9&&
      <small>Opposing contributions cancel {n(100*(1-Math.abs(r.selected.slope)/mass))}% of their total magnitude.</small>}
  </div>;
}
