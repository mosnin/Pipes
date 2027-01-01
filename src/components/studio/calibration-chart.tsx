"use client";

import { useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import type { compareSignals } from "@/domain/studio/calibration/profile";
import { number, reading, useSize } from "./context";
import { toggleList } from "./controls";
import { domain } from "./plot";

type Sensor=ReturnType<typeof compareSignals>[number];
type Props={sensor:Sensor;original?:Sensor;timeUnit:string;};
const views=["Readings","Residuals","Error by prediction"] as const;
const ticks=[0,.25,.5,.75,1];
export function TracePlot({sensor,original,timeUnit}:Props) {
  const [view,select]=useState<typeof views[number]>("Readings");
  const [active,highlight]=useState<number>();
  const [log,details]=useState(false);
  const trace=useRef<HTMLDivElement>(null);
  const {w,h}=useSize(trace,260);
  const width=Math.max(245,w),height=Math.max(190,h);
  const residual=view!=="Readings",scatter=view==="Error by prediction";
  const {samples,unit,tolerance}=sensor;
  const xValues=samples.map(v=>scatter?v.prediction:v.time);
  const predicted=samples.map(v=>v.prediction);
  const seen=samples.map(v=>v.observed);
  const errors=samples.map(v=>v.error);
  const baseline=original?.samples.map(v=>v.prediction);
  const dy=domain(residual ? [...errors,-1.12*tolerance,1.12*tolerance] :
    [...predicted,...seen,...(baseline??[]),...predicted.map(v=>v+tolerance),...predicted.map(v=>v-tolerance)]);
  const dx=domain(xValues);
  const left=width<420?51:67,right=width-18,top=14,bottom=height-31;
  const px=(v:number)=>left+(v-dx.lo)/(dx.hi-dx.lo)*(right-left);
  const py=(v:number)=>top+(dy.hi-v)/(dy.hi-dy.lo)*(bottom-top);
  const point=(x:number,y:number)=>x.toFixed(2)+","+y.toFixed(2);
  const line=(list:number[])=>list.map((v,i)=>point(px(xValues[i]),py(v))).join(" ");
  const band=[...predicted.map((v,i)=>point(px(xValues[i]),py(v+tolerance))),
    ...predicted.map((v,i)=>point(px(xValues[i]),py(v-tolerance))).reverse()].join(" ");
  const worst=errors.reduce((n,x,i)=>Math.abs(x)>Math.abs(errors[n])?i:n,0);
  const pos=active!==undefined && active<samples.length?active:worst;
  const choice=samples[pos];
  const dot=(i:number)=>residual?errors[i]:seen[i];
  const xLabel=scatter?unit:timeUnit;
  return <div className="fit-plot">
    {toggleList(views,view,select,"Signal view")}
    <div className="fit-graph" ref={trace} onPointerMove={e=>{
      const r=e.currentTarget.getBoundingClientRect();
      const dist=(i:number)=>Math.hypot(px(xValues[i])-e.clientX+r.left,scatter?py(dot(i))-e.clientY+r.top:0);
      highlight(xValues.reduce((best,_,i)=>dist(i)<dist(best)?i:best,0));
    }}>
      <svg viewBox={"0 0 "+width+" "+height} width="100%" height="100%" role="img" aria-label={view+" for "+sensor.path}>
        {ticks.map(k=>{
          const v=dy.lo+(dy.hi-dy.lo)*k;
          const x=dx.lo+(dx.hi-dx.lo)*k;
          return <g key={k}>
            <line className="fit-rule" x1={left} x2={right} y1={py(v)} y2={py(v)}/>
            <text x={left-8} y={py(v)+4} textAnchor="end">{number(v,true)}</text>
            <line className="fit-rule" x1={px(x)} x2={px(x)} y1={top} y2={bottom}/>
            <text x={px(x)} y={bottom+20} textAnchor="middle">{number(x,true)}</text>
          </g>;
        })}
        {residual?<g>
          <rect x={left} y={py(tolerance)} width={right-left} height={py(-tolerance)-py(tolerance)} className="fit-band"/>
          {[-tolerance,0,tolerance].map(y=><line key={y} className={y===0?"fit-zero":"fit-bound"}
            x1={left} x2={right} y1={py(y)} y2={py(y)}/>)}
          {!scatter && errors.map((y,i)=><line key={i} className="fit-stem"
            x1={px(xValues[i])} x2={px(xValues[i])} y1={py(y)} y2={py(0)}/>)}
        </g>:<>
          <polygon points={band} className="fit-band"/>
          {baseline && <polyline points={line(baseline)} className="fit-original"/>}
          <polyline points={line(predicted)} className="fit-prediction"/>
        </>}
        {!scatter && <line x1={px(xValues[pos])} x2={px(xValues[pos])} y1={top} y2={bottom} className="fit-cursor"/>}
        {samples.map((v,i)=><circle key={i} cx={px(xValues[i])} cy={py(dot(i))} r={i===pos?4.5:3}
          className="fit-dot" data-error={!v.ok}/>)}
        <circle cx={px(xValues[pos])} cy={py(dot(pos))} r={7} className="fit-focus"/>
      </svg>
    </div>
    <div className="fit-key">
      <span>{scatter?"Prediction":"Time"}{xLabel?" · "+xLabel:""}</span>
      {residual?<span>Observed minus predicted</span>:<>
        <span data-key="observed">Observed</span><span data-key="prediction">Model</span>
        {baseline && <span data-key="baseline">Baseline</span>}
      </>}
      <span>± {reading(tolerance,unit)}</span>
    </div>
    <div className="fit-cursor-values">
      <div><small>{pos===worst?"Largest error at":"Time"}</small><strong>{reading(choice.time,timeUnit)}</strong></div>
      <div><small>Observed</small><strong>{reading(choice.observed,unit)}</strong></div>
      <div><small>Predicted</small><strong>{reading(choice.prediction,unit)}</strong></div>
      <div><small>Residual</small><strong data-error={!choice.ok}>{reading(choice.error,unit)}</strong></div>
    </div>
    <div className="st-strip">
      <div className="st-actions">
        <Action disabled={pos===0} onClick={()=>highlight(pos-1)}>Previous</Action>
        <small>{pos+1} / {samples.length}</small>
        <Action disabled={pos===samples.length-1} onClick={()=>highlight(pos+1)}>Next</Action>
      </div>
      <Action onClick={()=>details(!log)}>{log?"Hide readings":"Show readings"}</Action>
    </div>
    {log && <div className="fit-table">
      <div className="fit-datum"><span>Time</span><span>Observed</span><span>Predicted</span><span>Error</span></div>
      {samples.map((v,i)=><SurfaceButton key={i} surface="studioFitDatum" aria-pressed={pos===i}
        aria-label={"Inspect reading "+(i+1)} data-error={!v.ok} onClick={()=>highlight(i)}>
        <span>{number(v.time)}</span><span>{number(v.observed)}</span><span>{number(v.prediction)}</span><span>{number(v.error)}</span>
      </SurfaceButton>)}
    </div>}
  </div>;
}
