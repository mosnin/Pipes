"use client";

import { Input } from "@/components/ui/input";
import {useState} from "react";
import type {Study,Trace} from "@/domain/studio/repairs/forecast";
import {toggleList} from "../controls";

export function amount(v:number,digits=2){
  if(v!==0&&Math.abs(v)<.5*10**-digits)return v.toExponential(1);
  return v.toFixed(digits);
}
export const pct=(v:number)=>amount(100*v,2)+"%";
export const time=(v:number)=>Number(v.toFixed(3)).toString()+" h";

const metrics=["Minutes down","Down now","First event","Queue"] as const;
type Metric=typeof metrics[number];
type Mark=Trace["final"];
function measure(q:Mark,metric:Metric){
  return metric==="Minutes down"?q.minutes:metric==="Queue"?q.waiting:
    100*(metric==="First event"?q.first:q.down);
}

export function Plot({r,rule,at,setAt}:{r:Study;rule:Trace;at:number;setAt:(n:number)=>void}){
  const {primary:active,index:x}=r;
  const [metric,toggle]=useState<Metric>("Minutes down");
  const n=x.model.reviews;
  const initial=x.down[x.initial];
  const unit=metric==="Minutes down"?" min":metric==="Queue"?" part-h":"%";
  const caption=metric==="Minutes down"?"Expected time down":metric==="First event"?
    initial?"Recovered at least once":"Interrupted at least once":metric==="Queue"?"Waiting for a crew":"Probability down at inspection";
  const fixed=rule.clock,adaptive=active.clock;
  const get=(p:Mark)=>measure(p,metric);
  const limit=metric==="Minutes down"?x.model.limitMinutes:undefined;
  const peak=Math.max(1e-9,...fixed.map(get),...adaptive.map(get));
  const show=limit!==undefined&&limit<=peak*1.6;
  const max=Math.max(peak,show?limit:0);
  const span=10**Math.floor(Math.log10(max));
  const top=(metric==="Down now"||metric==="First event"?Math.min(100,Math.ceil(max/span)*span):Math.ceil(max/span)*span);
  const left=(j:number)=>100*j/n,y=(v:number)=>100*(1-v/top);
  const coords=(p:Mark)=>left(p.step)+","+y(get(p));
  const nTicks=x.model.hours>100||!Number.isInteger(x.dt)?2:4;
  const labels=[...new Set(Array.from({length:nTicks+1},(_,i)=>Math.round(i*n/nTicks)))];
  const ticks=[0,25,50,75,100];
  const value=(p:Mark)=>amount(get(p))+unit;
  return <section className="frr-plot" aria-label="Outage comparison" data-metric={metric}>
    <div className="frr-line">
      <h3>{caption}</h3>
      {toggleList(metrics,metric,toggle,"Chart metric")}
    </div>
    <div className="frr-key">
      <span>After inspection <strong data-value="responsive">{value(adaptive[at])}</strong></span>
      <span>{rule.name} <strong data-value="fixed">{value(fixed[at])}</strong></span>
      {show&&<span>Limit {amount(limit)} min</span>}
    </div>
    <div className="frr-chart">
      <div className="frr-axis" aria-hidden>{ticks.map(t=>
        <span key={t} style={{top:t+"%"}}>{Number((top*(1-t/100)).toPrecision(4))}</span>)}</div>
      <div className="frr-grid">
        <svg viewBox="0 0 100 100" role="img" preserveAspectRatio="none" data-top={top}
          aria-label={caption+" at "+time(at*x.dt)+", "+value(adaptive[at])+" after review and "+value(fixed[at])+" under "+rule.name}
          onClick={e=>{
            const {x:origin,width}=e.currentTarget.getBoundingClientRect();
            setAt(Math.min(n,Math.max(0,Math.round(n*(e.clientX-origin)/width))));
          }}>
          {ticks.map(t=><line key={t} x1={0} x2={100} y1={t} y2={t}/>)}
          {show&&<line className="frr-target" x1={0} x2={100} y1={y(limit)} y2={y(limit)}/>}
          <line className="frr-cursor" x1={left(at)} x2={left(at)} y1={0} y2={100}/>
          <polyline data-series="fixed" points={fixed.map(coords).join(" ")}/>
          <polyline data-series="responsive" points={adaptive.map(coords).join(" ")}/>
        </svg>
        {[fixed[at],adaptive[at]].map((p,i)=><i key={i} style={{left:left(at)+"%",top:y(get(p))+"%"}}/>)}
        <div className="frr-hours">{labels.map(j=>
          <span key={j} style={{left:left(j)+"%"}}>{Number((x.dt*j).toPrecision(3))}</span>)}</div>
      </div>
    </div>
    <div className="frr-range">
      <label htmlFor="repair-when">Hour {time(at*x.dt).slice(0,-2)}</label>
      <Input density="compact" id="repair-when" aria-label="Time on chart" type="range" min={0} max={n} step={1}
        aria-valuetext={time(at*x.dt)} value={at} onChange={e=>setAt(+e.target.value)}/>
      <span>{at===n?"End":at?"Review "+(at+1):"Start"}</span>
    </div>
    <p>Values at inspection times. Lines join the calculated points.</p>
  </section>;
}
