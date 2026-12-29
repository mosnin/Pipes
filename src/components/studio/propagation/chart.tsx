"use client";
import {useRef,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Input} from "@/components/ui/input";
import {SurfaceButton} from "@/components/ui/button";
import type {Stable} from "@/domain/studio/propagation/record";
import {useSize} from "../context";
import {Pages} from "../merge/shared";
import {human,num,position,show,tone,type Controls,verdict} from "./format";

function Plot({p,id,exact,k}:{p:Stable;id:number;exact:boolean;k:number}){
  const c=p.clock!;
  const ref=useRef<HTMLDivElement>(null),{w}=useSize(ref);
  const [at,seek]=useState(32);
  const s=p.env.states[id],u=p.coordinates[id].unit;
  const width=Math.max(w,188),left=width<320?5:7,right=width-8,top=24,bottom=168;
  const peak=num(s.high);
  const last=num(c.samples[32].at);
  const y=(v:number)=>bottom-v*(bottom-top),x=(t:number)=>left+(right-left)*(last?t/last:0);
  const row=c.samples[at],t=num(row.at),v=num(row.values[k][1]);
  const points=c.samples.map(q=>x(num(q.at))+","+y(num(q.values[k][1]))).join(" ");
  const target=num(s.limit!)/peak;
  const full=target<=1;
  const ticks=width<300?[0,16,32]:[0,8,16,24,32];
  const text=human(t)+" "+p.unit+" · "+human(peak*v)+" "+u;
  const witness=c.hit?.index===id&&c.hit.method==="step"?num(c.hit.by):undefined;
  return <div ref={ref} className="pg-plot">
    <div className="pg-line"><h3>{c.attainable?"Attainable deviation":"Comparison envelope"}</h3><b>{text}</b></div>
    <svg viewBox={"0 0 "+width+" 200"} role="img" aria-label={"Upper deviation at "+position(p,id)+" from 0 to "+human(last)+" "+p.unit}>
      {[0,.25,.5,.75,1].map(i=><line key={i} x1={left} x2={right} y1={y(i)} y2={y(i)}/>)}
      {ticks.map((i,j)=>{
        const a=num(c.samples[i].at);
        return <text key={i} x={x(a)} y={188} textAnchor={!j?"start":j===ticks.length-1?"end":"middle"}>{human(a,4)}{i===32?" "+p.unit:""}</text>;
      })}
      <text x={left} y={top-8}>Bound {human(peak,4)}</text>
      <polygon points={left+","+bottom+" "+points+" "+right+","+bottom} fill="var(--info-text)" opacity=".08"/>
      <polyline fill="none" stroke="var(--info-text)" strokeWidth={1.7} points={points}/>
      {full&&<>
        <line className="pg-limit" x1={left} x2={right} y1={y(target)} y2={y(target)} strokeDasharray="4 4"/>
        <text className="pg-limit" x={right-2} y={y(target)+(target>.9?15:-6)} textAnchor="end">Limit {human(num(s.limit!),4)}</text>
        {witness!==undefined&&witness<=last&&<circle cx={x(witness)} cy={y(target)} r={3} fill="var(--caution-text)" />}
      </>}
      <line x1={x(t)} x2={x(t)} y1={top} y2={bottom} className="pg-at"/>
      <circle r={3.3} cx={x(t)} cy={y(v)} fill="var(--info-text)" stroke="var(--surface-canvas)" />
    </svg>
    <Input density="compact" type="range" min="0" max="32" step="1" aria-label="Envelope sample" aria-valuetext={text}
      value={at} onChange={e=>seek(Number(e.currentTarget.value))}/>
    {exact&&<div className="pg-range">At {row.at} {p.unit}, the comparison lies in {s.high} × [{row.values[k].join(", ")}] {u}.</div>}
    <small>33 bounded samples · The line connects samples. Times are relative to the start.</small>
  </div>;
}
function Timing({p,exact}:{p:Stable;exact:boolean}){
  const c=p.clock;
  if(!c)return null;
  if(c.allTime)return <p>All monitored states stay inside their limits for any duration.</p>;
  const unit=p.unit;
  const at=(s:string)=>exact?s:human(num(s),12);
  return <div className="pg-time">
    <div><small>All limits hold through</small><b>{at(c.safeUntil!)} {unit}</b></div>
    {c.hit?<div><small>{position(p,c.hit.index)} can cross by</small><b>{at(c.hit.by)} {unit}</b></div>:
      <div><small>Attainable breach</small><b>Unresolved</b></div>}
    <p>{c.hit?.method==="step"?"One constant load pattern reaches the envelope.":
      c.hit?"A constant load proves the upper time. The comparison alone can cross earlier.":
      "The comparison may overstate the response. No load has proved a crossing."}
      {!exact&&" Times are rounded."}</p>
  </div>;
}
function StateList({p,id,pick,exact}:Controls){
  const [filter,find]=useState("");
  const rows=p.env.states.filter(v=>(position(p,v.index)+" "+p.coordinates[v.index].name).toLowerCase().includes(filter.trim().toLowerCase()));
  return <section className="pg-states" aria-label="State bounds">
    <div className="pg-line"><h3>State</h3><small>Bound / limit</small></div>
    {p.env.states.length>8&&<Input density="compact" placeholder="Filter states" aria-label="Filter states" value={filter}
      onChange={e=>find(e.target.value)}/>}
    {!rows.length&&<p>No matching states.</p>}
    <Pages key={filter} rows={rows} count={8} unit="states" show={list=>list.map(({index:i,status,high,limit})=>{
      const scale=Math.max(num(high),limit?num(limit):0);
      const pct=(s:string)=>scale?100*num(s)/scale+"%":"0%";
      return <SurfaceButton key={i} onClick={()=>pick(i)} aria-pressed={id===i} aria-label={"Inspect "+p.coordinates[i].path}>
        <div className="pg-line"><b>{position(p,i)}</b>
          <span>{show(high,exact)} / {show(limit,exact)}</span></div>
        <div className="pg-level" data-pg={tone(status)}><span style={{width:pct(high)}}/>{limit&&<i style={{left:pct(limit)}}/>}</div>
        <small data-pg={tone(status)}>{verdict[status]}</small>
      </SurfaceButton>;
    })}/>
  </section>;
}
export function Response(c:Controls){
  const {p,id,exact,jump}=c;
  const s=p.env.states[id],v=p.coordinates[id],k=p.clock?.active.indexOf(id)??-1;
  return <div className="pg-layout">
    <StateList {...c}/>
    <div className="pg-panel">
      <div className="st-block">
        <div className="pg-line">
          <div><h3>{position(p,id)}</h3><small>{v.name} · {v.unit}</small></div>
          <Action onClick={()=>jump("Paths")}>Trace contributions</Action>
        </div>
        <div className="pg-stats">
          <div><small>Upper bound</small><b>{show(s.high,exact)}</b></div>
          <div><small>Constant load</small><b>{show(s.floor,exact)}</b></div>
          <div><small>Limit</small><b>{show(s.limit,exact)}</b></div>
          <div data-pg={tone(s.status)}><small>Margin</small><b>{show(s.margin,exact)}</b></div>
        </div>
        {k>=0?<Plot p={p} id={id} exact={exact} k={k}/>:<p>{s.limit?"No rate can reach this state under the declared loads.":"Add a limit to monitor this state over time."}</p>}
      </div>
      <div className="st-block"><h3>System exposure</h3>
        <Timing p={p} exact={exact}/>
        <p>{p.env.upper.multiple?"All limits hold at "+show(p.env.upper.multiple,exact)+" × the declared rates or less.":
          p.env.checked?"No declared rate reaches a monitored state.":"Set a limit to measure exposure."}{" "}
          Rates can vary independently. Bounds measure deviation from the same initial state and nominal trajectory.</p>
      </div>
    </div>
  </div>;
}
