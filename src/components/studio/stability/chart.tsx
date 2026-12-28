"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {SurfaceButton} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import type {Counts} from "@/domain/studio/stability/linear";
import type {Analysis,Plan} from "@/domain/studio/stability/solve";
import type {Ready} from "./worker";

export const fmt=(x:number)=>Number.isFinite(x)?String(Number(x.toPrecision(5))):"—";
export const status=(q:Counts)=>q.growing?"Growth":q.axis?"On axis":"Decay";
export function Meter({q}:{q:Counts}){
  return <span className="fb-meter" aria-label={q.growing+" growing, "+q.axis+" on axis, "+q.decaying+" decaying"}>
    {[q.growing,q.axis,q.decaying].map((v,i)=>v>0?<i key={i} data-band={i} style={{flex:v}}/>:null)}
  </span>;
}
export const title=(r:Analysis,i:number)=>{
  const c=r.coordinates[i],b=r.tree.find(x=>x.path===c.owner);
  return !b||b.ids.length>1||!c.owner?c.name:b.name;
};
export function fullTitle(r:Analysis,i:number){
  const c=r.coordinates[i];
  return r.tree.filter(b=>b.path&&(b.path===c.owner||c.owner.startsWith(b.path+"."))).map(b=>b.name).concat(c.name).join(" / ");
}
export function Boundaries({s,busy,inspect}:{s:Analysis;busy:boolean;inspect:(p:Plan)=>void}){
  const [expanded,show]=useState(false);
  const rows=s.tree.filter(r=>expanded||!r.path||!r.path.includes(".")||s.plan.scope===r.path||s.plan.scope.startsWith(r.path+".")||r.path.split(".").slice(0,-1).join(".")===s.plan.scope);
  return <div className="fb-tree">
    <div className="st-strip"><h3>Boundaries</h3>
      {s.tree.length>1&&<Action onClick={()=>show(!expanded)}>{expanded?"Collapse":"Expand all"}</Action>}
    </div>
    {rows.map(r=><SurfaceButton key={r.path} surface="studioStabilityScope" disabled={busy} aria-label={"Test boundary "+(r.path||r.name)}
      aria-pressed={r.path===s.plan.scope&&!s.plan.keep} data-state-name={status(r)}
      onClick={()=>inspect({...s.plan,scope:r.path,keep:undefined})}>
      <span style={{paddingLeft:Math.min(5,r.path?r.path.split(".").length:0)*12}}>
        <strong>{r.name}</strong><small>{r.path?r.ids.length+(r.ids.length===1?" state":" states")+" · "+r.ref:"Full system"}</small>
      </span>
      <span><span>{status(r)}</span><Meter q={r}/></span>
    </SurfaceButton>)}
    <p className="iv-note">Select a boundary to hold outside state deviations at zero. Signals still travel through the connected equations.</p>
  </div>;
}
const points=(v:number[],height:number,scale:number,width=720)=>v.map((y,i)=>
  (i*width/(v.length-1)).toFixed(2)+","+(height/2-y/scale*(height*.44)).toFixed(2)).join(" ");
export function Chart({data,adjust}:{data:Ready;adjust:()=>void}){
  const {result:s,trace:z,other,label}=data;
  const [sample,seek]=useState(240);
  const [view,watch]=useState<number>();
  const lines=z?.series??[];
  const line=lines.find(v=>v.id===view)??lines[0];
  if(!z||!line)return <div><p className="iv-note">No disturbance trace. The exact classification still applies.</p>
    <Action onClick={adjust}>Set disturbance</Action></div>;
  const ref=other?.series.find(v=>v.id===line.id);
  const unit=s.coordinates[line.id].unit;
  const bound=Math.max(line.peak,ref?.peak??0)||1;
  const t=z.pulse.duration*sample/240;
  const inspect=fmt(t)+" "+s.unit;
  const axis=bound>=1e-3&&bound<1e4?String(Number(bound.toPrecision(4))):bound.toExponential(1);
  return <div className="fb-chart">
    <div className="st-strip"><h3>{fullTitle(s,line.id)}</h3>
      <Action onClick={adjust}>Set disturbance</Action></div>
    <div className="fb-legend">
      <strong>{fmt(line.values[sample])+" "+unit}</strong>
      {ref&&<span>{label} · {fmt(ref.values[sample])+" "+unit}</span>}
      <small>{inspect}</small>
    </div>
    <div className="fb-plot">
      <div className="fb-scale"><span>{axis}</span><span>0</span><span>−{axis}</span></div>
      <div className="fb-area" onPointerMove={e=>{
        const box=e.currentTarget.getBoundingClientRect();
        seek(Math.min(240,Math.max(0,Math.round((e.clientX-box.left)*240/box.width))));
      }} onPointerDown={e=>{
        const box=e.currentTarget.getBoundingClientRect();
        seek(Math.min(240,Math.max(0,Math.round((e.clientX-box.left)*240/box.width))));
      }}>
        <svg viewBox="0 0 720 180" preserveAspectRatio="none" role="img" aria-label={"Deviation of "+fullTitle(s,line.id)+" over "+z.pulse.duration+" "+s.unit}>
          {[0,1,2,3,4].map(i=><path key={i} d={"M"+i*180+" 0v180"} stroke="var(--line-hairline)"/>)}
          <path d="M0 90h720" stroke="var(--line-strong)"/>
          {ref&&<polyline fill="none" points={points(ref.values,180,bound)} stroke="var(--text-secondary)" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" strokeWidth="1.35"/>}
          <polyline fill="none" points={points(line.values,180,bound)} stroke="var(--info-text)" vectorEffect="non-scaling-stroke" strokeWidth="1.8"/>
          <path d={"M"+sample*3+" 0v180"} stroke="var(--text-tertiary)" vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
      <div className="fb-ticks">{[0,1,2,3,4].map(i=><span key={i}>{fmt(z.pulse.duration*i/4)}{i===4?" "+s.unit:""}</span>)}</div>
      <Input type="range" aria-label="Trace time" aria-valuetext={inspect} min={0} max={240} step={1} value={sample} onChange={e=>seek(Number(e.target.value))}/>
    </div>
    <div className="st-strip"><h3>State traces</h3><small>Each row scales to its own peak</small></div>
    {lines.map(row=>{
      const c=s.coordinates[row.id],b=row.peak||1;
      return <SurfaceButton key={row.id} aria-pressed={row.id===line.id} surface="studioWave"
        aria-label={"Plot "+c.path} onClick={()=>watch(row.id)}>
        <span><strong>{title(s,row.id)}</strong>
          <small>{c.lag?"Lag · "+c.lag.edge:c.owner||"Local"}</small></span>
        <svg viewBox="0 0 360 38" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 19h360" stroke="var(--line-border)"/>
          <polyline points={points(row.values,38,b,360)} stroke="currentColor" fill="none" vectorEffect="non-scaling-stroke" strokeWidth="1.3"/>
          <path d={"M"+sample*1.5+" 0v38"} stroke="var(--text-tertiary)"/>
        </svg>
        <span>{fmt(row.values[sample])}<small>{c.unit}</small></span>
      </SurfaceButton>;
    })}
    <div className="iv-cell"><span>Absolute peak</span><strong>{fmt(line.peak)+" "+unit+" at "+fmt(line.time)+" "+s.unit}</strong></div>
    <div className="iv-cell"><span>Step comparison</span><strong>{z.steps} / {z.steps*2} RK4</strong></div>
    <div className="iv-cell" data-bad={z.coarseWarning}><span>Largest relative difference</span><strong>{fmt(z.gap*100)}%</strong></div>
    <p className="iv-note">{z.coarseWarning?"Refine the replay before using the traces. ":""}The plot samples the finer grid. A trace tests one disturbance. Mode counts cover all state deviations.</p>
  </div>;
}
