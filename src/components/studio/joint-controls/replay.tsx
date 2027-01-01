"use client";
import { useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import type { Comparison } from "@/domain/studio/joint/replay";
import { Menu } from "../controls";
import { fraction, number } from "../invariance/display";
import type { Ready } from "./worker";

function Trace({r,exact}:{r:Comparison;exact:boolean}){
  const [cursor,move]=useState(96);
  const {current,proposed,goal,edge,duration,unit}=r;
  const time=(v:number)=>number(v)+" "+unit;
  const lo=Math.min(edge,...current.trace,...proposed.trace);
  const hi=Math.max(edge,...current.trace,...proposed.trace);
  const y=(v:number)=>hi===lo?60:8+104*(hi-v)/(hi-lo);
  const x=(i:number)=>600*i/192;
  const line=(values:number[])=>values.map((v,i)=>x(i)+","+y(v)).join(" ");
  const warnings=!current.agrees||!proposed.agrees;
  return <>
    {warnings&&<p className="iv-warning" role="alert">The numerical and symbolic starting rates disagree. Inspect the model precision and units before relying on the comparison.</p>}
    <div className="iv-layout">
      <section>
        <div className="st-strip"><h3>{goal.path}</h3><small>RK4 · 192 steps</small></div>
        <div className="iv-curve">
          <div className="iv-key"><span><i/>Current</span><span><i className="other"/>Proposed</span>
            <span><i className="bound"/>{edge===goal.hi?"Upper":"Lower"} limit {edge}</span></div>
          <div className="iv-figure">
            <div><span>{number(hi)}</span><span>{number(lo)}</span></div>
            <svg role="img" aria-label={"Current and proposed "+goal.path+" from zero to "+time(duration)} viewBox="0 0 600 120" preserveAspectRatio="none">
              <line className="bound" x1="0" x2="600" y1={y(edge)} y2={y(edge)}/>
              <polyline points={line(current.trace)}/><polyline className="other" points={line(proposed.trace)}/>
              <line className="cursor" x1={x(cursor)} x2={x(cursor)} y1="0" y2="120"/>
            </svg>
          </div>
          <Input density="compact" type="range" min={0} max={192} aria-label="Comparison sample"
            value={cursor} onChange={e=>move(Number(e.target.value))}/>
          <div className="iv-key"><span>{time(duration*cursor/192)}</span>
            <span><i/>{number(current.trace[cursor])}</span><span><i className="other"/>{number(proposed.trace[cursor])}</span>
          </div>
        </div>
        <div className="st-strip"><h3>Starting conditions</h3><small>With adverse error</small></div>
        <div className="jc-compare jc-captions"><span>Input</span><span>Current</span><span>Proposed</span></div>
        {Object.keys(current.settings).map(k=><div key={k} className="jc-compare"><span>{k}</span>
          <span>{number(current.settings[k])}</span><span>{number(proposed.settings[k])}</span></div>)}
      </section>
      <aside className="iv-side">
        {([current,proposed]).map((v,i)=><section key={i}>
          <div className="st-strip"><h3>{i?"Proposed":"Current"}</h3><small>{v.agrees?"Rate matched":"Check rate"}</small></div>
          <div className="iv-cell" data-bad={v.first!==null}><span>First sampled violation</span><strong>{v.first===null?"None":time(v.first)}</strong></div>
          <div className="iv-cell"><span>Starting rate margin</span><strong>{fraction(v.expected,exact)}</strong></div>
          <div className="iv-cell"><span>Numerical rate margin</span><strong>{number(v.margin)}</strong></div>
          <div className="iv-cell"><span>Final value</span><strong>{number(v.trace[192])}</strong></div>
          <div className="iv-cell"><span>96 vs 192 steps</span><strong>{number(v.drift)}</strong></div>
        </section>)}
        <p className="iv-note">Both traces start at the selected boundary with the same fixed inputs and error directions.
          This finite comparison checks one corner. See Proof for coverage of all modeled input combinations.</p>
      </aside>
    </div>
  </>;
}
export function Replay({data,exact,busy,run}:{data:Ready;exact:boolean;busy:boolean;run:(id:string)=>void}){
  const {result:s,trace}=data;
  const options=s.problem.rows.flatMap((r,i)=>r.kind==="rate"?[{
    value:r.id,label:"#"+i+" · "+r.path+" · "+r.side
  }]:[]);
  const first=s.start.failures.find(k=>s.problem.rows[k].kind==="rate");
  const [selection,select]=useState<string>();
  const selected=selection??trace?.id??(first!==undefined?s.problem.rows[first].id:options[0]?.value);
  if(!s.best||!options.length)return <p className="iv-note">A comparison needs a feasible plan and at least one stock.</p>;
  return <>
    <div className="jc-trial">
      <Menu label="Stock boundary" options={options} value={selected} choose={select} disabled={busy}/>
      <Action disabled={busy} primary onClick={()=>run(selected)}>Compare</Action>
    </div>
    {trace&&trace.id===selected?<Trace r={trace} exact={exact}/>:<p className="iv-note">Compare both allocations at a stock boundary.
      Each condition has its own input corner and adverse control errors.</p>}
  </>;
}
