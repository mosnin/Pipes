"use client";
import { Input } from "@/components/ui/input";
import {useState} from "react";
import type {Trace} from "@/domain/studio/equivalence/trace";
import type {Ready} from "./types";
import {Action} from "@/components/cloud/ui";

export const number=(x:number)=>x===0?"0":Number(x.toPrecision(6)).toString().replace(/^-/,"−");
const scale=(x:number,min:number,max:number)=>160-(x-min)*160/(max-min);
export function Plot({data:r,trace:t}:{data:Ready;trace:Trace}){
  const last=t.samples.length-1;
  const [index,move]=useState(last);
  const min=Math.min(0,...t.samples.flatMap(v=>[v.left,v.right]));
  const max=Math.max(0,...t.samples.flatMap(v=>[v.left,v.right]))||(!min?1:0);
  const x=(time:number)=>1000*time/t.samples[last].elapsed;
  const y=(v:number)=>scale(v,min,max);
  const line=(series:"left"|"right")=>t.samples.map((v,i)=>
    (i?"L":"M")+x(v.elapsed).toFixed(3)+" "+y(v[series]).toFixed(3)).join(" ");
  const sample=t.samples[index]??t.samples[last];
  const caption=(id:string,value:number)=><div><small>{id}</small><b>{number(value)}</b></div>;
  const mode=t.visits.find(v=>sample.elapsed<v.end)??t.visits.at(-1)!;
  return <div className="eq-graph">
    <div className="eq-values">
      {caption("Original",sample.left)}
      {caption("Candidate",sample.right)}
      {sample.unresolved?<div><small>Difference</small><b title="The difference interval includes zero.">Unclear</b></div>:
        caption("Difference",sample.gap)}
    </div>
    <div className="eq-scale">
      <div><span>{number(max)}</span><span>{number(min)}</span></div>
      <svg viewBox="0 -4 1000 168" preserveAspectRatio="none" role="img"
        aria-label={"Response to one unit of "+r.sources[r.input].left.path+" over "+number(t.samples[last].elapsed)+" "+r.unit}>
        {t.visits.map(({start,end},i)=><rect key={i} x={x(start)} y={-4} width={x(end)-x(start)} height={168}
          className={start===mode.start?"active":i%2?"alternate":""}/>)}
        {t.visits.slice(1).map(({start},i)=><line key={i} x1={x(start)} x2={x(start)} y1={-4} y2={164}/>)}
        <line x1="0" y1={y(0)} x2="1000" y2={y(0)}/>
        <path d={line("left")} className="base"/>
        <path d={line("right")} className="draft"/>
        <line className="cursor" x1={x(sample.elapsed)} x2={x(sample.elapsed)} y1={-4} y2={164}/>
      </svg>
      <div className="eq-bands">{t.visits.map((v,i)=>
        <span key={i} title={r.modes[v.mode].name} style={{width:((v.end-v.start)/t.samples[last].elapsed*100)+"%"}}>
          {r.modes[v.mode].name}
        </span>)}</div>
      <Input density="compact" aria-label="Response time" type="range" min="0" max={last} step="1" value={index}
        aria-valuetext={number(sample.elapsed)+" "+r.unit} onChange={e=>move(Number(e.target.value))}/>
      <div className="eq-axis"><span>0</span><strong>{r.modes[mode.mode].name} · {number(sample.elapsed)} {r.unit}</strong>
        <span>{number(t.samples[last].elapsed)} {r.unit}</span></div>
    </div>
  </div>;
}

export function Schedule({data:r,trace:t,busy,run}:{data:Ready;trace:Trace;busy:boolean;run:(durations:number[])=>void}){
  const times=t.visits.map(v=>{
    const [n,d=1]=v.duration.split("/").map(Number);
    return String(n/d);
  });
  const [edits,set]=useState(times);
  return <details className="eq-schedule"><summary>Test other durations</summary>
    <form onSubmit={e=>{e.preventDefault();run(edits.map(Number));}}>
      {t.visits.map((v,i)=><label key={i}>
        <span>{i+1} · {r.modes[v.mode].name}<small>Minimum {r.modes[v.mode].minimum} {r.unit}</small></span>
        <Input density="compact" type="number" required step="any" value={edits[i]} onChange={e=>set(edits.map((s,j)=>j===i?e.target.value:s))}/>
      </label>)}
      <div className="eq-foot"><Action onClick={()=>set(times)}>Reset fields</Action>
        <Action type="submit" primary disabled={busy}>Run trace</Action></div>
    </form>
  </details>;
}
