"use client";

import { useRef, useState } from "react";
import type { OriginResult } from "@/domain/studio/origins/solve";
import type { Audit } from "@/domain/studio/boundary/audit";
import { prettyUnit } from "@/domain/studio/evaluate";
import { ink, number, useSize, useStudio } from "../context";

const pct=(v:number)=>number(v*100)+"%";
export function Interval({r,unit}:{r:OriginResult;unit:string}){
  const scale=(v:number)=>Math.max(0,Math.min(1,v/r.demand))*100;
  return <div className="so-range">
    <div className="so-line">
      <div>
        <small>Possible contribution to selected output</small>
        <h2>{number(r.minimum)}{r.minimum!==r.maximum&&" – "+number(r.maximum)} {unit}</h2>
      </div>
      <div className="so-right">
        <small>Share of output</small>
        <b>{pct(r.minimum/r.demand)}{r.minimum!==r.maximum&&" – "+pct(r.maximum/r.demand)}</b>
      </div>
    </div>
    <div className="so-ruler" data-single={r.minimum===r.maximum} role="img"
      aria-label={"Output of "+r.demand+" "+unit+". At least "+r.minimum+" and at most "+r.maximum+" can come from the selected input."}>
      <span className="so-total" style={{left:scale(r.aggregate[0])+"%",width:scale(r.aggregate[1]-r.aggregate[0])+"%"}}/>
      <span className="so-bound" style={{left:scale(r.minimum)+"%",width:scale(r.spread)+"%"}}/>
    </div>
    <div className="so-line so-keys">
      <span><i style={{background:ink(0)}}/>With timing</span>
      <span><i style={{background:"var(--text-tertiary)"}}/>Totals alone {number(r.aggregate[0])} – {number(r.aggregate[1])}</span>
      <span className="so-right">Output {number(r.demand)} {unit}</span>
    </div>
  </div>;
}

export function Histories({r,b}:{r:OriginResult;b:Audit}){
  const {a}=useStudio();
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref);
  const times=b.history.times,limit=b.steps;
  const [at,focus]=useState(limit);
  const left=w<450?44:57,right=Math.max(left+1,w-18),height=w<450?174:206;
  const unit=prettyUnit(b.unit),time=a.book.time.unit;
  const ceiling=Math.max(r.supply,r.demand);
  const x=(i:number)=>left+(right-left)*i/limit;
  const y=(n:number)=>height-26-(height-38)*(n/ceiling);
  const series=[
    {name:"Input",key:"supply",color:"var(--text-tertiary)",dash:"3 4"},
    {name:"Output",key:"demand",color:"var(--text-secondary)"},
    {name:"At maximum",key:"maximum",color:ink(0)},
    {name:"At minimum",key:"minimum",color:ink(5)}
  ] as const;
  const cursor=(v:number)=>focus(Math.max(0,Math.min(limit,Math.round(v))));
  return <div className="so-history">
    <div className="so-line so-keys">
      {series.map(s=><span key={s.key}><i style={{background:s.color}}/>{s.name} <b>{number(r.history[s.key][at])}</b></span>)}
      <span className="so-right">{number(times[at])} {time}</span>
    </div>
    <div className="so-plot" ref={ref}>
      <svg role="slider" width={w} height={height} aria-label="Origin history" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={at}
        aria-valuetext={number(times[at])+" "+time+" · "+series.map(s=>s.name+" "+number(r.history[s.key][at])+" "+unit).join(", ")}
        tabIndex={0} onKeyDown={e=>{
          const move=({ArrowLeft:at-1,ArrowRight:at+1,Home:0,End:limit,PageUp:at+10,PageDown:at-10} as Record<string,number>)[e.key];
          if(Number.isFinite(move)){e.preventDefault();cursor(move);}
        }}
        onPointerMove={e=>cursor((e.clientX-e.currentTarget.getBoundingClientRect().left-left)*limit/(right-left))}
        onPointerDown={e=>{e.currentTarget.focus();cursor((e.clientX-e.currentTarget.getBoundingClientRect().left-left)*limit/(right-left));}}>
        {[0,1,2,3,4].map(i=>{
          const v=ceiling*(i/4);
          return <g key={i}><line x1={left} x2={right} y1={y(v)} y2={y(v)}/>
            <text x={left-6} y={y(v)+3} textAnchor="end">{number(v,true)}</text></g>;
        })}
        {times.map((t,i)=>i===0||i===limit||i%Math.max(1,Math.ceil(limit/(w<420?4:8)))===0&&x(i)<right-38?
          <text key={i} x={x(i)} y={height-6} textAnchor="middle">{number(t,true)}</text>:null)}
        {series.map(s=><path key={s.key} d={r.history[s.key].map((t,i)=>(i?"L":"M")+x(i).toFixed(2)+" "+y(t).toFixed(2)).join("")}
          stroke={s.color} strokeWidth="1.55" strokeDasharray={"dash" in s?s.dash:undefined} fill="none"/>)}
        <line className="so-marker" x1={x(at)} x2={x(at)} y1={9} y2={height-26}/>
        {series.map(s=><circle key={s.key} cx={x(at)} cy={y(r.history[s.key][at])} r="3" fill={s.color}/>)}
      </svg>
    </div>
    <p>Each line is cumulative. The blue and amber lines track two allocations that reach the endpoint limits. They can cross before the endpoint.</p>
  </div>;
}
