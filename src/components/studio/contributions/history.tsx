"use client";

import { Input } from "@/components/ui/input";
import { useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import type { Explained } from "@/domain/studio/contributions/model";
import { prettyUnit } from "@/domain/studio/evaluate";
import { ink, useStudio } from "../context";
import { toggleList } from "../controls";
import { format, signed, title } from "./display";

const types=["Effects","Measurement"] as const;
export function History({r,parent,focus,select}:{r:Explained;parent:string;focus:string;select:(p:string)=>void}) {
  const {a}=useStudio();
  const {times,baseline,changed,traces,unit}=r.history;
  const [index,seek]=useState(times.length-1);
  const [mode,show]=useState<typeof types[number]>("Effects");
  const parts=r.result.rows.flatMap((row,i)=>row.parent===parent?[{
    label:title(a,row.path),key:row.path,values:traces[i]
  }]:[]);
  const delta=parent?traces[r.result.rows.findIndex(p=>p.path===parent)]:changed.map((v,i)=>v-baseline[i]);
  const effects=mode==="Effects";
  const series=effects?[{label:parent?title(a,parent):"Net change",key:"",values:delta},...parts]:
    [{label:"Baseline",key:"",values:baseline},{label:"Proposal",key:"",values:changed}];
  const values=series.flatMap(s=>s.values);
  const low=Math.min(...values,0),high=Math.max(...values,0);
  const x=(i:number)=>100*i/Math.max(1,times.length-1);
  const size=Math.max(-low,high)||1;
  const y=(v:number)=>96-92*(v/size-low/size)/(high/size-low/size||1);
  const color=(i:number)=>i?ink(i-1):"var(--text-primary)";
  const current=focus||parts[0]?.key;
  const time=(i:number)=>format(times[i])+" "+(a.book.time.unit==="hour"?"h":a.book.time.unit);
  return <div className="cc-layout">
    <div className="cc-history">
      {toggleList(types,mode,show,"Time series")}
      <div className="cc-chart">
        <div className="cc-scale-y"><small>{format(high)}</small><small>{format(low)}</small></div>
        <div className="cc-drawing">
          <svg role="img" aria-label={"Instantaneous "+mode.toLowerCase()+" in "+prettyUnit(unit)+" from "+time(0)+" to "+time(times.length-1)}
            viewBox="0 0 100 100" preserveAspectRatio="none" onPointerMove={e=>{
              if(e.pointerType==="touch")return;
              const box=e.currentTarget.getBoundingClientRect();
              seek(Math.max(0,Math.min(times.length-1,Math.round((e.clientX-box.left)/box.width*(times.length-1)))));
            }}>
            {[4,27,50,73,96].map(k=><path key={k} d={"M0 "+k+" H100"} stroke="var(--line-border)" vectorEffect="non-scaling-stroke"/>)}
            <path d={"M0 "+y(0)+" H100 M"+x(index)+" 0 V100"} stroke="var(--text-tertiary)" fill="none" vectorEffect="non-scaling-stroke"/>
            {series.map((s,i)=><polyline key={i} points={s.values.map((v,j)=>x(j)+","+y(v)).join(" ")}
              fill="none" stroke={color(i)} strokeWidth={s.key===current?2.6:1.6}
              opacity={s.key&&s.key!==current ? .7 : 1} strokeDasharray={i===0?"4,3":undefined} vectorEffect="non-scaling-stroke"/>)}
          </svg>
          <div className="cc-scale"><small>{time(0)}</small><small>{time(times.length-1)}</small></div>
          <Input density="compact" aria-label="Observation time" type="range" min="0" max={times.length-1} value={index}
            aria-valuetext={time(index)} onChange={e=>seek(Number(e.target.value))}/>
        </div>
      </div>
      <div className="cc-notes"><p>Showing {times.length} instantaneous readings ({prettyUnit(unit)||"model units"}). The selected statistic applies to the whole run.</p></div>
    </div>
    <aside className="cc-notes">
      <h3>At {time(index)}</h3>
      <div>{series.map((s,i)=><SurfaceButton surface="contributionLink" key={i}
        disabled={!s.key} aria-label={s.key?"Highlight "+s.key:undefined}
        aria-pressed={s.key?s.key===current:undefined} onClick={()=>select(s.key)}>
        <span><i style={{background:color(i)}}/>{s.label}{s.key&&<code>{s.key}</code>}</span>
        <strong>{effects?signed(s.values[index]):format(s.values[index])}</strong>
      </SurfaceButton>)}</div>
      <dl><dt>Baseline</dt><dd>{format(baseline[index])}</dd><dt>Proposal</dt><dd>{format(changed[index])}</dd>
        <dt>Total change</dt><dd>{signed(changed[index]-baseline[index])}</dd></dl>
    </aside>
  </div>;
}
