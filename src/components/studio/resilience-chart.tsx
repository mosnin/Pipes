"use client";

import { useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import { assemble, type Assembly } from "@/domain/studio/assemble";
import { materialize, type Study } from "@/domain/studio/study";
import { runStress, type Stress } from "@/domain/studio/resilience/run";
import type { Resilience } from "@/domain/studio/resilience/spec";
import { message, number, reading, useSize, useStudio } from "./context";
import { saveFile } from "./controls";
import { poly } from "./plot";

export const designName=(id:number)=>id?"Design "+id:"Baseline";
export const scale=(v?:number)=>v===undefined?"—":number(v)+"×";
export type TestKey={phase:"challenge"|"design"|"validation";index:number;negative?:boolean};
export function caseData(data:Study,key:TestKey) {
  const s=data.spec.resilience!;
  if (key.phase==="challenge") {
    const round=data.resilience!.history[key.index];
    return {delta:round.delta.map(v=>key.negative?-v:v),settings:data.spec.design[s.challenge!.condition],
      label:"Challenge "+(key.index+1)+(key.negative?" −":" +"),round};
  }
  return {delta:s[key.phase][key.index],settings:data.spec[key.phase][key.index],
    label:(key.phase==="validation"?"Reserved ":"Design case ")+(key.index+1)};
}

function draw(a:Assembly, data:Study, key:TestKey, id:number) {
  const {delta,settings}=caseData(data,key);
  try {
    const model=id?assemble(materialize(a,data.candidates[id])):a;
    const {times,norm,stress}=runStress(model,data.spec.resilience!,settings,delta,true,data.spec.exercise);
    return {id,times,norm,stress};
  } catch(error) {return {id,error:message(error)};}
}
type Series={id:number;norm:number[];times:number[];stress:Stress};

export function Trajectories({data,scenario,compare}:{data:Study;scenario:TestKey;compare:number}) {
  const {a}=useStudio();
  const runs=useMemo(()=>[...new Set([data.selected,compare])].map(i=>draw(a,data,scenario,i)),
    [a,data,scenario,compare]);
  const available=runs.filter((r):r is Series=>!!r.stress);
  return <>
    {runs.map(r=>r.error?<p key={r.id} role="alert">{designName(r.id)} · {r.error}</p>:null)}
    {!!available.length && <Plot key={JSON.stringify([scenario,compare])} lines={available} s={data.spec.resilience!}/>}
  </>;
}

function Plot({lines,s}:{lines:Series[];s:Resilience}) {
  const ref=useRef<HTMLDivElement>(null);
  const {w}=useSize(ref,168);
  const left=42,right=9,top=20,bottom=22;
  const width=Math.max(w-left-right,115),height=w<475?132:165;
  const {times}=lines[0], last=times.length-1;
  const peak=Math.max(...lines.map(x=>x.stress.peak));
  const focus=lines.find(x=>x.stress.peak===peak)!;
  const [index,seek]=useState(()=>times.indexOf(focus.stress.peakAt));
  const k=Math.max(0,Math.min(last,index));
  const deadline=Math.round((s.recoverBy-s.at)/(times[1]-times[0]));
  const hi=Math.max(peak*1.12,Math.min(s.limit*1.08,peak*1.5||s.limit*1.08));
  const x=(i:number)=>left+width*i/last, y=(v:number)=>top+height*(1-v/hi);
  const points=lines.map(({norm})=>poly(norm,{lo:0,hi},width,height,left,top));
  const ticks=Math.max(2,Math.min(last,Math.floor(width/88)));
  const csv=()=>saveFile("fabric1-replay.csv",[
    ["time",...lines.map(r=>r.id?"design_"+r.id:"baseline")].join(","),
    ...times.map((t,i)=>[t,...lines.map(r=>r.norm[i])].join(","))
  ].join("\n"),"text/csv");
  const ink=["var(--info-text)","var(--text-secondary)"];
  return <>
    <div className="rr-key">
      <strong>{reading(times[k],s.timeUnit)}</strong>
      {lines.map((r,j)=><span className={j?"rp-compare":"rp-live"} key={r.id}>{designName(r.id)} {scale(r.norm[k])}</span>)}
    </div>
    <div className="rp-plot" ref={ref}>
      <svg width={w} height={top+height+bottom} role="img" aria-label="Scaled distance from target at half step">
        {Array.from({length:5},(_,i)=>hi*i/4).map((v,i)=><g key={i}>
          <path d={"M"+left+" "+y(v)+"h"+width} stroke="var(--line-border)"/>
          <text x={left-7} y={y(v)+3} textAnchor="end">{number(Number(v.toPrecision(3)),true)}</text>
        </g>)}
        {Array.from({length:ticks+1},(_,i)=>{
          const j=Math.round(i*last/ticks);
          return <text key={i} x={x(j)} y={y(0)+15} textAnchor={i===0?"start":i===ticks?"end":"middle"}>{number(times[j],true)}</text>;
        })}
        <rect x={x(deadline)} y={y(Math.min(s.band,hi))} width={x(last)-x(deadline)} height={y(0)-y(Math.min(s.band,hi))}
          fill="var(--positive-text)" fillOpacity=".16" />
        <path d={"M"+x(deadline)+" "+top+"v"+height} stroke="var(--text-tertiary)" strokeDasharray="3 3"/>
        <text y={top-8} x={x(deadline)+(deadline>.6*last?-5:5)} textAnchor={deadline>.6*last?"end":"start"}>
          Due {number(s.recoverBy,true)}
        </text>
        {s.limit<=hi && <g className="rp-limit">
          <path d={"M"+left+" "+y(s.limit)+"h"+width} strokeDasharray="4 4" stroke="currentColor"/>
          <text x={left+width-4} y={y(s.limit)-4} textAnchor="end">Limit {scale(s.limit)}</text>
        </g>}
        {points.map((points,i)=><polyline key={i} points={points} stroke={ink[i]} strokeWidth={i?1.4:2}
          strokeDasharray={i?"5 3":undefined} fill="none"/>)}
        <path d={"M"+x(k)+" "+top+"v"+height} stroke="var(--text-tertiary)"/>
        {lines.map((r,i)=><circle key={r.id} cx={x(k)} cy={y(r.norm[k])} r={3.4} stroke="var(--surface-canvas)" fill={ink[i]}/>)}
      </svg>
      <Input type="range" density="compact" min={0} max={last} step={1} value={k} style={{left,width}}
        aria-label="Replay time" aria-valuetext={reading(times[k],s.timeUnit)+" · "+lines.map(r=>scale(r.norm[k])).join(", ")}
        onChange={e=>seek(e.currentTarget.valueAsNumber)}/>
    </div>
    <div className="st-actions rp-jumps">
      <Action onClick={()=>seek(times.indexOf(focus.stress.peakAt))}>Peak</Action>
      <Action onClick={()=>seek(deadline)}>Deadline</Action>
      <Action onClick={()=>seek(last)}>End</Action>
      <small>Step {reading(times[1]-times[0],s.timeUnit)}</small>
      <Action onClick={csv}>CSV</Action>
    </div>
    <div className="rr-scroll">
      <table className="rr-table">
        <thead><tr><th>Replay</th><th>Peak</th><th>Peak time</th><th title="First sample after which the system stays inside the band">In band</th><th>Tail max</th></tr></thead>
        <tbody>{lines.map(({id,stress:r})=><tr key={id}>
          <th>{designName(id)}</th>
          <td data-warn={r.peak>s.limit}>{scale(r.peak)}</td><td>{number(r.peakAt)}</td>
          <td data-warn={r.returned===undefined || r.tail>s.band}>{r.inside?"Always":r.returned===undefined?"Never":number(r.returned)}</td>
          <td data-warn={r.tail>s.band}>{scale(r.tail)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
