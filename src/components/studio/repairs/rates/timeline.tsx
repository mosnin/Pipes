"use client";

import { Input } from "@/components/ui/input";
import { SurfaceButton } from "@/components/ui/button";
import {useMemo,useState} from "react";
import type {Log} from "../../../../../integrations/fabric1/clocks.mjs";
import {history} from "@/domain/studio/repairs/rates/history";
import {Menu} from "../../controls";
import {amount,pct} from "../plot";

const labels=["Operating","Waiting","Repairing","Unknown"] as const;
export function Timeline({log,parts}:{log:Log;parts:string[]}){
  const [cause,choose]=useState("all");
  const member=cause==="all"?null:Number(cause);
  const {bins,split,members}=useMemo(()=>history(log,member),[log,member]);
  const [selected,move]=useState(split-1);
  const current=bins[selected],n=bins.length;
  const range=(i:number)=>{
    const {from,to}=bins[i];
    const day=86400000;
    if(from%day===0&&to-from===day)return "Day "+(from/day+1);
    return amount(from/3600000)+"–"+amount(to/3600000)+" h";
  };
  const gap=bins.findIndex(b=>b.values[3]>0);
  return <div className="fcr-history">
    <div className="frr-line">
      <Menu label="History" value={cause} choose={choose} options={[{label:"All causes",value:"all"},
        ...parts.map((key,i)=>({label:key,value:String(i)}))]}/>
      <div className="fcr-legend">{labels.map((label,i)=><span key={i} data-period={i}>{label}</span>)}</div>
    </div>
    <div className="fcr-time">
      <span>Fit</span><span>Later</span>
    </div>
    <svg role="img" viewBox={"0 0 "+n+" 100"} aria-label="Fraction of time by state" preserveAspectRatio="none"
      data-split={split} onClick={e=>{
        const box=e.currentTarget.getBoundingClientRect();
        move(Math.max(0,Math.min(n-1,Math.floor((e.clientX-box.left)*n/box.width))));
      }}>
      {bins.map(({from,to,values},i)=>{
        let y=0;
        return <g key={i} data-bin={i}>{labels.map((label,j)=>{
          const h=100*values[j]/((to-from)*members),start=y;
          y+=h;
          return <rect key={label} data-period={j} x={i} width={1} y={start} height={h}/>;
        })}</g>;
      })}
      <line x1={split} y1={0} x2={split} y2={100}/>
      <rect x={selected} width={1} height={100} fill="none" stroke="var(--text-primary)" vectorEffect="non-scaling-stroke"/>
    </svg>
    <div className="frr-range">
      <span>{range(0)}</span>
      <Input density="compact" type="range" min={0} max={n-1} value={selected} step={1}
        aria-label="Observation window" aria-valuetext={range(selected)} onChange={e=>move(Number(e.target.value))}/>
      <span>{range(n-1)}</span>
    </div>
    <div className="frr-line">
      <h3>{range(selected)} · {current.test?"Later":"Fit"}</h3>
      {gap!==-1&&<SurfaceButton type="button" surface="link" onClick={()=>move(gap)}>Find first gap</SurfaceButton>}
    </div>
    <dl className="fcr-spans">
      {labels.map((name,i)=><div key={name}><dt>{name}</dt><dd>{amount(current.values[i]/3600000)} h</dd>
        <small>{pct(current.values[i]/((current.to-current.from)*members))}</small></div>)}
      <div><dt>Failures</dt><dd>{current.values[4]}</dd></div>
      <div><dt>Repairs</dt><dd>{current.values[5]}</dd></div>
    </dl>
    <p>Each bar divides the observed interval across all selected parts. Gray gaps are excluded from both rate calculations. Time is relative to the start of the log.</p>
  </div>;
}
