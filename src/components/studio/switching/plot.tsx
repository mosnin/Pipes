"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Input} from "@/components/ui/input";
import {SurfaceButton} from "@/components/ui/button";
import type {Report} from "@/domain/studio/switching/assess";
import type {Trace} from "@/domain/studio/switching/trace";
import {fmt,stateName} from "./display";

function Margin({r}:{r:Report}){
  const f=r.floor;
  if(!f)return null;
  return <div className="swt-margin">
    <small>{f.tight?"Minimum shared floor":"Verified shared floor"}</small>
    <div><strong>{fmt(f.hold,12)} {r.unit}</strong><span>{f.ticks} ticks</span></div>
    {f.failed&&<div className="swt-before"><span>{f.failed.ticks} ticks</span><span>Growth</span></div>}
    <div className="swt-after"><span>{f.ticks} ticks</span><span>Decay</span></div>
  </div>;
}
const outcomes:Record<string,string>={decaying:"Decay",growing:"Growth",axis:"On axis"};
export function Regimes({r,busy,change,edit,details}:{r:Report;busy:boolean;change:(path:string)=>void;edit:()=>void;details:()=>void}){
  const [expanded,open]=useState(false);
  const visible=r.names.filter(n=>expanded||!n.path||!n.path.includes(".")||r.scope===n.path);
  return <div className="swt-left">
    <div className="st-strip"><h3>Fixed regimes</h3><Action onClick={edit}>Edit policy</Action></div>
    {r.modes.map((m,i)=><div className="swt-fixed" key={m.id}>
      <small>{String(i+1).padStart(2,"0")}</small>
      <span><strong>{m.name}</strong><small>{r.plan.modes[i].hold} {r.unit} minimum</small></span>
      <span data-tone={m.verdict==="decaying"?"ok":m.verdict==="axis"?"open":"bad"}>{outcomes[m.verdict]}</span>
    </div>)}
    <div className="st-strip"><h3>Timing guard</h3><Action onClick={details}>Compare holds</Action></div>
    {r.floor?<Margin r={r}/>:<p className="iv-note">{r.energy?.kind==="common"?"A single energy decreases in every regime. No waiting time is needed for decay.":r.energy?"The listed holds protect every allowed handoff.":r.fixed>=0?"One fixed regime fails to settle. Review its settings first.":"No common floor established."}</p>}
    <div className="st-strip"><h3>Boundaries</h3>{r.names.length>2&&<Action aria-pressed={expanded} onClick={()=>open(!expanded)}>{expanded?"Collapse":"Expand all"}</Action>}</div>
    {visible.map(n=><SurfaceButton surface="studioStabilityScope" key={n.path} aria-pressed={r.scope===n.path}
      aria-label={"Check "+(n.path||"full system")} disabled={busy||n.size>10} onClick={()=>change(n.path)}>
      <span style={{paddingLeft:Math.min(48,n.path.split(".").length*8-8)}}><strong>{n.name}</strong>
        <small>{n.path||"Full system"}</small></span><span>{n.size} {n.size===1?"state":"states"}</span></SurfaceButton>)}
  </div>;
}

const points=(series:number[],height:number,scale:number)=>series.map((v,i)=>
  (i/(series.length-1)*720).toFixed(2)+","+(height*(.5-.465*v/scale)).toFixed(3)).join(" ");
export function Curve({r,t,adjust}:{r:Report;t:Trace;adjust:()=>void}){
  const {curve,guard,subdivisions:per}=t;
  const last=curve.rows.length-1;
  const [step,seek]=useState(last);
  const [index,watch]=useState(t.active);
  const [compact,toggle]=useState(false);
  const c=r.states[index],periods=last/per;
  const limit=Math.max(curve.peak[index],guard?.peak[index]??0)||1;
  const transform=(n:number)=>compact?Math.sign(n)*Math.log1p(Math.abs(n)):n;
  const scale=transform(limit);
  const path=curve.schedule,active=Math.max(0,Math.ceil(step/per)-1);
  const left=curve.rows[step][index],right=guard?.rows[step][index];
  const copy=(x:number)=>fmt(x,6)+" "+c.unit;
  const periodName=(i:number)=>r.modes[path[i%path.length].mode].name;
  const count=[6,5,4,3].find(n=>periods%n===0)??Math.min(5,periods);
  const pointer=(x:number,node:HTMLElement)=>{
    const b=node.getBoundingClientRect();
    seek(Math.min(last,Math.max(0,Math.round((x-b.left)*last/b.width))));
  };
  return <>
    <div className="st-strip"><h3>{stateName(c.path)}</h3>
      <div className="st-actions">
        <Action aria-pressed={compact} onClick={()=>toggle(!compact)}>Signed log</Action>
        <Action onClick={adjust}>Edit replay</Action>
      </div>
    </div>
    <div className="swt-pair">
      <div><small>Current · {fmt(curve.times[step],6)} {r.unit}</small><strong>{copy(left)}</strong></div>
      {guard&&right!==undefined&&<div><small>Guarded · {fmt(guard.times[step],6)} {r.unit}</small><strong>{copy(right)}</strong></div>}
      <span>{periodName(active)}<small>Period {active+1} of {periods}</small></span>
    </div>
    <div className="fb-plot swt-chart">
      <div className="fb-scale"><span>{fmt(limit,4)}</span><span>0</span><span>−{fmt(limit,4)}</span></div>
      <div className="fb-area" onPointerDown={e=>pointer(e.clientX,e.currentTarget)}
        onPointerMove={e=>{if(e.pointerType==="mouse"||e.buttons)pointer(e.clientX,e.currentTarget);}}>
        <svg viewBox="0 0 720 180" preserveAspectRatio="none" role="img" aria-label={"Response of "+c.path+" across "+periods+" periods"}>
          {Array.from({length:periods},(_,i)=><g key={i}>
            <rect x={i*720/periods} y={0} width={720/periods} height={180} fill={i===active?"var(--state-hover)":i%2?"var(--surface-rail)":"none"}/>
            <path d={"M"+i*720/periods+" 0v180"} stroke="var(--line-hairline)" vectorEffect="non-scaling-stroke"/>
          </g>)}
          <path d="M0 90h720" stroke="var(--line-strong)" vectorEffect="non-scaling-stroke"/>
          {guard&&<polyline fill="none" points={points(guard.rows.map(row=>transform(row[index])),180,scale)}
            stroke="var(--positive-text)" vectorEffect="non-scaling-stroke" strokeWidth="1.65" strokeDasharray="4 4"/>}
          <polyline fill="none" points={points(curve.rows.map(row=>transform(row[index])),180,scale)} stroke="var(--info-text)" vectorEffect="non-scaling-stroke" strokeWidth="1.8"/>
          <path d={"M"+step*720/last+" 0v180"} stroke="var(--text-tertiary)" vectorEffect="non-scaling-stroke"/>
        </svg>
        {periods<=16&&<div className="swt-periods">{Array.from({length:periods},(_,i)=><span key={i} data-here={i===active} title={periodName(i)}>{periodName(i)}</span>)}</div>}
      </div>
      <div className="swt-ticks">{Array.from({length:count+1},(_,i)=>{
        const label=Math.round(periods*i/count);
        return <span key={i} style={{left:100*label/periods+"%"}}>{label}</span>;
      })}</div>
      <Input type="range" min={0} max={last} step={1} aria-label="Replay cursor" value={step}
        aria-valuetext={periodName(active)+", "+copy(left)} onChange={e=>seek(+e.target.value)}/>
      <small className="swt-axis">{compact?"Signed log(1 + magnitude) · ":""}Periods elapsed · Each schedule uses its own clock</small>
    </div>
    <div className="st-strip"><h3>State deviations</h3><small>Each trace uses its own peak</small></div>
    {r.states.map((v,i)=><SurfaceButton surface="studioWave" key={v.path} aria-pressed={index===i} aria-label={"Trace "+v.path} onClick={()=>watch(i)}>
      <span><strong>{r.names.find(n=>n.path===v.owner)?.name??v.name}</strong><small>{v.owner||v.path}</small></span>
      <svg viewBox="0 0 720 36" preserveAspectRatio="none" aria-hidden>
        <path d="M0 18h720" stroke="var(--line-border)" vectorEffect="non-scaling-stroke"/>
        <polyline fill="none" points={points(curve.rows.map(q=>q[i]),36,curve.peak[i]||1)} stroke="currentColor" vectorEffect="non-scaling-stroke"/>
        <path d={"M"+720*step/last+" 0v36"} stroke="var(--text-tertiary)"/>
      </svg>
      <span>{fmt(curve.rows[step][i])}<small>{v.unit}</small></span>
    </SurfaceButton>)}
    <p className="iv-note">Disturbance of {fmt(t.amplitude)} {r.states[t.active].unit} at {t.input}. {t.bound?"The repeated sequence has a growing mode.":"No growth certificate for this sequence."} Peaks are sampled.</p>
  </>;
}

export function Threshold({r,busy,test,edit}:{r:Report;busy:boolean;test:()=>void;edit:()=>void}){
  const f=r.floor;
  return <div className="swt-inspect">
    <section className="swt-left">
      <div className="st-strip"><h3>Shared minimum</h3><small>Tick · {r.dt} {r.unit}</small></div>
      {f?<><Margin r={r}/><p className="iv-note">{f.tight?"One tick less allows a growing cycle. This is the smallest verified floor on this clock.":"A sufficient hold. Shorter waits may also work."}</p>
        <div className="st-strip"><small>{f.attempts} floor tests</small><Action primary disabled={busy} onClick={test}>Use floor in test</Action></div></>:
        <p className="iv-note">{r.energy?.kind==="common"?"Any timing is allowed when only decay of deviations matters.":r.energy?"The current graph and holds guarantee decay. A smaller floor was not requested.":r.fixed>=0?"A single regime fails. A longer wait cannot rule out remaining there forever.":"No verified waiting time found. Try a different policy or isolate a smaller boundary."}</p>}
    </section>
    <section className="iv-side">
      <div className="st-strip"><h3>Minimum time before leaving a regime</h3><Action onClick={edit}>Edit policy</Action></div>
      <div className="swt-compare"><small>Regime</small><small>Current</small><small>{f?"Proposed":"May enter"}</small></div>
      {r.plan.modes.map((m,i)=><div className="swt-compare" key={m.id}>
        <strong>{m.name}</strong><span>{m.hold} {r.unit}</span><span>{f?f.plan.modes[i].hold+" "+r.unit:m.next.map(k=>r.modes.find(a=>a.id===k)?.name).join(", ")||"No exits"}</span>
      </div>)}
      {f?.failed&&<><div className="st-strip"><h3>Counterexample at {f.failed.hold} {r.unit}</h3>
        <small>Gain &gt; {Math.floor(f.failed.witness.bound.lower*10000)/10000}×</small></div>
        <ol className="swt-word">{f.failed.witness.schedule.map(({mode,duration},i)=>
          <li key={i}><small>{i+1}</small><strong>{r.modes[mode].name}</strong><span>{duration} {r.unit}</span></li>)}</ol>
        <p className="iv-note">Repeating these periods amplifies at least one disturbance. Every listed wait is permitted at this smaller floor.</p></>}
      <div className="st-strip"><h3>What a hold covers</h3></div>
      <p className="iv-note">The guard applies to every departure. A regime can always last longer. Each change preserves state and starts from the system’s original settings with that regime’s overrides.</p>
      <p className="iv-note">Both trajectories must use the same switching times. A controller that changes phase in response to the disturbed state needs a separate check. The proof covers decay of differences. Check throughput, peaks and service deadlines separately.</p>
    </section>
  </div>;
}
