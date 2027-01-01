"use client";

import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { Comparison, Entry } from "@/domain/studio/sharing/compare";
import { type Curve } from "@/domain/studio/sharing/curve";
import { prettyUnit } from "@/domain/studio/evaluate";
import { ink, number, reading, useStudio } from "../context";

function line(c:Curve){
  const lo=Math.min(c.low,0),hi=Math.max(c.high,0);
  const n=c.points.at(-1)![0]||1;
  const scale=Math.max(Math.abs(hi),Math.abs(lo))||1;
  const y=(v:number)=>47-44*(v/scale-lo/scale)/((hi/scale-lo/scale)||1);
  return <svg viewBox="0 0 240 50" role="img" aria-label={c.path+" · minimum "+number(c.low)+" · maximum "+number(c.high)}>
    <line stroke="var(--line-border)" x1="0" x2="240" y1={y(0)} y2={y(0)}/>
    <polyline points={c.points.map(([i,v])=>(i*238/n+1).toFixed(2)+","+y(v).toFixed(2)).join(" ")}
      stroke={ink(0)} strokeWidth="1.35" strokeLinejoin="round" fill="none"/>
  </svg>;
}
export function PreviewPane({data,item,close,apply,busy,focus}:{
  data:Comparison;item:Entry;close:()=>void;apply:()=>void;busy:boolean;focus:string;
}){
  const {a}=useStudio();
  const r=item.result,detail=r?.detail;
  const unit=prettyUnit(data.unit);
  const active=detail?.curves.find(c=>focus===c.path||focus.startsWith(c.path.slice(0,c.path.lastIndexOf(".")+1)));
  return <aside className="ss-edit ss-preview" aria-label="Design review">
    <div className="ss-row">
      <h2>Design {item.index}</h2><SurfaceButton surface="balanceLink" onClick={close}>Back to current</SurfaceButton>
    </div>
    <div>
      <div className="ss-row"><b>Preview only</b><small>{item.banks} physical · {item.parked} idle</small></div>
      {item.status!=="measured"&&<p role="alert">{item.reason??item.status}</p>}
      {r&&<p>Opening {number(r.opening)} {unit} · current {number(data.original.opening)} {unit}</p>}
    </div>
    <Action primary disabled={busy||item.status!=="measured"} onClick={apply}>Use this design</Action>
    {detail&&<>
      <div className="ss-row"><h3>Stored {unit}</h3><small className="ss-end">{number(detail.start)} – {number(detail.end)} {a.book.time.unit}</small></div>
      {detail.curves.map(c=><div className="ss-plot" key={c.path} data-focus={active===c}>
        <b>{c.path}</b>
        {line(c)}
        <div className="ss-row"><small>Min {number(c.low)}</small><small className="ss-end">Max {number(c.high)}</small></div>
      </div>)}
      {item.banks>detail.curves.length&&<small>Showing the first {detail.curves.length} stocks</small>}
      <div className="ss-row"><h3>Missed targets</h3><small className="ss-end">{r!.tested-r!.passed} of {r!.tested}</small></div>
      {detail.missed.map((m,i)=><div className="ss-goal" key={i}>
        <div className="ss-row"><b>{m.name}</b><span>{reading(m.value,m.unit)}</span></div>
        <small>{m.variable} · {m.min!==undefined&&"≥ "+reading(m.min,m.unit)} {m.max!==undefined&&"≤ "+reading(m.max,m.unit)}</small>
      </div>)}
      {r!.tested-r!.passed>detail.missed.length&&<small>Showing the first {detail.missed.length} misses</small>}
    </>}
  </aside>;
}
