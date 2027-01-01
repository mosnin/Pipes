"use client";

import { Input } from "@/components/ui/input";
import { useMemo,useState } from "react";
import { Action } from "@/components/cloud/ui";
import { prettyUnit,unitOf } from "@/domain/studio/evaluate";
import type { Replay } from "@/domain/studio/arrival/simulation";
import type { Study } from "@/domain/studio/arrival/clock";
import { useStudio,number } from "../context";
import { explain, tickUnit } from "./config";
import { extrema } from "./lines";
import type { Pair } from "./worker";

export function Plot({s,pair}:{s:Study;pair:Pair}){
  const {a}=useStudio();
  const [end,measure]=useState(false);
  const path=end&&s.clock.handoff?s.clock.handoff.target:s.spec.target;
  const unit=prettyUnit(unitOf(a,path));
  const [tick,mark]=useState(Infinity);
  const {base,responsive}=pair;
  const plot=useMemo(()=>{
    const values=(v?:Replay)=>end?v?.trace?.final:v?.trace?.values;
    const x=values(base),y=values(responsive);
    const times=base.trace?.times??responsive?.trace?.times;
    if(!times)return;
    const lower=s.spec.reading==="minimum"&&s.rule.direction==="minimum";
    const upper=s.spec.reading==="maximum"&&s.rule.direction==="maximum";
    const threshold=!end&&(lower||upper)?s.rule.bound:undefined;
    let lo=threshold??Infinity,hi=threshold??-Infinity;
    for(const v of [x,y])if(v)for(const d of v){lo=Math.min(lo,d);hi=Math.max(hi,d);}
    const scale=Math.max(1e-12,Math.abs(hi),Math.abs(lo));
    const min=lo/scale,max=hi/scale;
    const gap=Math.max(1e-9,max-min);
    const center=(min+max)/2;
    const top=center+gap*.57;
    const height=gap*1.14;
    const px=(i:number)=>i*100/Math.max(1,times.length-1);
    const py=(v:number)=>100*(top-v/scale)/height;
    function line(v?:number[]){
      if(!v)return;
      return extrema(v).map(i=>px(i)+","+py(v[i])).join(" ");
    }
    return {x,y,times,px,py,lo,hi,threshold,first:line(x),second:line(y)};
  },[base,responsive,s,end]);
  const title=a.variables.get(path)?.part.name;
  if(!plot)return <div className="cc-notes" role="status">
    <h3>{explain(base.cell)}</h3>
    <p>This case has no trace. Check the launch windows, deadline and simulation inputs.</p>
  </div>;
  const {times,x,y,px,py}=plot;
  const at=Math.min(tick,times.length-1);
  const when=(i:number)=>number(times[i])+" "+tickUnit(a.book.time.unit);
  return <div className="arrival-plot">
    <div className="handoff-caption">
      <div className="cc-caption"><h3>{title}{unit?" · "+unit:""}</h3>
        <small>Time {when(at)} · half step</small></div>
      {s.clock.handoff&&s.clock.handoff.target!==s.spec.target&&
        <Action onClick={()=>measure(!end)}>{end?"View measurement":"View final target"}</Action>}
    </div>
    <div className="cc-flex arrival-legend">
      <span>Selected <strong>{number(x?.[at])}</strong></span>
      {responsive&&<span>Responsive <strong>{number(y?.[at])}</strong></span>}
      {plot.threshold!==undefined&&<small>Limit {number(plot.threshold)}</small>}
    </div>
    <div className="arrival-chart">
      <div className="arrival-scale">
        {(plot.hi===plot.lo?[plot.hi]:[plot.hi,plot.lo]).map(v=>
          <span key={v} style={{top:py(v)+"%"}}>{number(v)}</span>)}
      </div>
      <div>
        <div className="arrival-curves">
          <svg aria-label={title+" across dispatch times"} role="img" viewBox="0 0 100 100"
            preserveAspectRatio="none" onPointerMove={e=>{
              if(e.pointerType!=="mouse")return;
              const box=e.currentTarget.getBoundingClientRect();
              mark(Math.min(times.length-1,Math.max(0,Math.round((e.clientX-box.left)/box.width*(times.length-1)))));
            }}>
            {[plot.hi,plot.lo].map((v,i)=><line key={i} x1={0} x2={100} y1={py(v)} y2={py(v)}/>)}
            {plot.threshold!==undefined&&<line className="arrival-limit" x1={0} x2={100}
              y1={py(plot.threshold)} y2={py(plot.threshold)}/>}
            {plot.first&&<polyline className="arrival-base" points={plot.first}/>}
            {plot.second&&<polyline className="arrival-response" points={plot.second}/>}
            <line x1={px(at)} x2={px(at)} y1={0} y2={100} className="arrival-cursor"/>
          </svg>
          {x&&<i style={{left:px(at)+"%",top:py(x[at])+"%"}}/>}
          {y&&<i className="arrival-responsive" style={{left:px(at)+"%",top:py(y[at])+"%"}}/>}
        </div>
        <Input density="compact" aria-label="Trace time" aria-valuetext={when(at)} type="range" min={0}
          max={times.length-1} step={1} value={at} onChange={e=>mark(Number(e.target.value))}/>
        <div className="handoff-caption"><small>{when(0)}</small><small>{when(times.length-1)}</small></div>
      </div>
    </div>
    {!x&&<p className="cc-warning">No trace for the selected calendar. {explain(base.cell)}.</p>}
    {end&&<p>The handoff target applies at the last tick. The earlier readings show how the same quantity changes.</p>}
    <details>
      <summary>Exact readings at {when(at)}</summary>
      <dl>
        <dt>Selected</dt><dd>{x?.[at]??"–"}</dd>
        <dt>Responsive</dt><dd>{y?.[at]??"–"}</dd>
        <dt>Selected final</dt><dd>{x?.at(-1)??"–"}</dd>
        <dt>Responsive final</dt><dd>{y?.at(-1)??"–"}</dd>
      </dl>
      <p>Move the slider through individual solver samples. Long lines retain the low and high points in each interval. Lines connect sampled readings.</p>
    </details>
  </div>;
}
