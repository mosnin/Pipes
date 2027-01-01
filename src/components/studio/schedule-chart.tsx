"use client";

import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Action } from "@/components/cloud/ui";
import { unitOf, type Reading, type Result } from "@/domain/studio/evaluate";
import { Menu } from "./controls";
import { domain, poly } from "./plot";
import { number, range, reading, useSize, useStudio } from "./context";

function Trace({metric,run}:{metric:Reading;run:Result["run"]}) {
  const {a}=useStudio(),ref=useRef<HTMLDivElement>(null),size=useSize(ref,124);
  const {times}=run,values=run.series[metric.variable];
  const [step,seek]=useState(()=>metric.at===undefined?times.length-1:Math.max(0,times.indexOf(metric.at)));
  if(!values?.length) return null;
  const unit=unitOf(a,metric.variable);
  const max=metric.reading==="maximum"?metric.max:undefined;
  const min=metric.reading==="minimum"?metric.min:undefined;
  const line=max??min;
  const d=domain(line===undefined?values:values.concat([line]));
  const w=Math.max(180,size.w),left=56,right=w-12,width=right-left,height=84;
  const x=left+step*width/Math.max(1,times.length-1),y=(n:number)=>14+(d.hi-n)*height/(d.hi-d.lo);
  const title=metric.name+" · "+reading(metric.value,metric.unit);
  return <div className="sg-graph">
    <div className="st-strip">
      <strong data-ok={metric.pass}>{title}</strong>
      <span>{range(metric,metric.unit)}</span>
    </div>
    <div className="sg-chart" ref={ref}>
      <svg width="100%" height="124" viewBox={"0 0 "+w+" 124"} role="img" aria-label={title}>
        {[d.hi,(d.lo+d.hi)/2,d.lo].map((n,i)=><g key={i}>
          <line x1={left} x2={right} y1={y(n)} y2={y(n)} stroke="var(--line-border)"/>
          <text x={left-7} y={y(n)+3} textAnchor="end">{number(n,true)}</text>
        </g>)}
        <text x={left} y={116}>{number(times[0])}</text>
        <text x={right} y={116} textAnchor="end">{reading(times[times.length-1],a.book.time.unit)}</text>
        {line!==undefined && <line x1={left} x2={right} y1={y(line)} y2={y(line)}
          stroke="var(--caution-text)" strokeDasharray="4 4"/>}
        <polyline fill="none" points={poly(values,d,width,height,left,14)} stroke="var(--info-text)" strokeWidth={1.6}/>
        <line x1={x} x2={x} y1={10} y2={101} stroke="var(--text-tertiary)" />
        <circle cx={x} cy={y(values[step])} r={3.2} fill="var(--text-primary)"/>
      </svg>
      <Input density="compact" type="range" aria-label="Replay time" aria-valuetext={reading(times[step],a.book.time.unit)}
        min={0} max={times.length-1} value={step} onChange={e=>seek(Number(e.target.value))}
        style={{left,width}}/>
    </div>
    <div className="st-strip"><span>{metric.variable} · {reading(values[step],unit)} at {reading(times[step],a.book.time.unit)}</span>
      {metric.at!==undefined && <Action onClick={()=>seek(Math.max(0,times.indexOf(metric.at!)))}>Go to reading</Action>}
    </div>
  </div>;
}

export function ScheduleChart({result}:{result:Result}) {
  const [key,pick]=useState(()=>Math.max(0,result.readings.findIndex(r=>r.pass===false)));
  if(!result.readings.length) return null;
  return <div className="sg-reading">
    <Menu label="Replay measurement" value={String(key)} choose={v=>pick(Number(v))}
      options={result.readings.map((r,i)=>({value:String(i),label:r.name+" · "+r.variable}))}/>
    <Trace key={key} metric={result.readings[key]} run={result.run}/>
  </div>;
}
