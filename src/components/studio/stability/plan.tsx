"use client";
import {useState} from "react";
import {Action} from "@/components/cloud/ui";
import type {Analysis,Plan} from "@/domain/studio/stability/solve";
import type {Disturbance} from "@/domain/studio/stability/trace";
import {useStudio} from "../context";
import {Field,Menu} from "../controls";
import {fullTitle} from "./chart";
import {fraction} from "../invariance/display";
import type {Ready} from "./worker";

export function Settings({s,busy,solve}:{s?:Analysis;busy:boolean;solve:(p?:Plan)=>void}){
  const {a}=useStudio();
  const current=s?.plan;
  const [path,choose]=useState(current?.sweep?.path??"@none");
  const [lo,lower]=useState(String(current?.sweep?.lo??0));
  const [hi,upper]=useState(String(current?.sweep?.hi??10));
  const [settings,edit]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(current?.settings??{}).map(([p,v])=>[p,String(v)])));
  const list=[...a.controls.keys()];
  const [pick,select]=useState(list[0]);
  const title=(path:string)=>(a.variables.get(path)?.part.name??"Setting")+" · "+path;
  const options=list.map(value=>({value,label:title(value)}));
  const valid=(s:string)=>!!s.trim()&&Number.isFinite(Number(s));
  const ok=Object.values(settings).every(valid)&&(path==="@none"||valid(lo)&&valid(hi)&&Number(lo)<Number(hi));
  return <div className="fb-layout">
    <div>
      <div className="st-strip"><h3>Setting range</h3></div>
      <div className="fb-fields">
        <Menu label="Range variable" value={path} choose={choose} options={[{label:"Single point",value:"@none"},...options]}/>
        {path!=="@none"&&<>
          <Field type="number" label="Lower bound" value={lo} onChange={e=>lower(e.target.value)}/>
          <Field type="number" label="Upper bound" value={hi} onChange={e=>upper(e.target.value)}/>
        </>}
        <Action primary disabled={!ok||busy} onClick={()=>solve({
          scope:current?.scope??"",keep:current?.keep,
          settings:Object.fromEntries(Object.entries(settings).map(([p,v])=>[p,Number(v)])),
          sweep:path==="@none"?undefined:{path,lo:Number(lo),hi:Number(hi)}
        })}>Check plan</Action>
        <Action disabled={busy} onClick={()=>solve()}>Reset plan</Action>
      </div>
      <p className="iv-note">Use a multiplier that enters the rates linearly. A changing divisor, such as a response time, requires separate point checks.</p>
    </div>
    <div className="iv-side">
      <div className="st-strip"><h3>Trial settings</h3><small>Only in this analysis</small></div>
      <div className="fb-fields">
        {!!options.length&&<>
          <Menu label="Fixed setting" value={pick} choose={select} options={options}/>
          <Action disabled={pick in settings||busy} onClick={()=>edit({...settings,[pick]:String(a.controls.get(pick))})}>Add setting</Action>
        </>}
        {Object.entries(settings).map(([p,v])=><div className="fb-edit" key={p}>
          <Field label={title(p)} value={v} type="number" help={"Source value · "+a.controls.get(p)}
            onChange={e=>edit({...settings,[p]:e.target.value})}/>
          <Action onClick={()=>{const copy={...settings};delete copy[p];edit(copy);}}>Remove</Action>
        </div>)}
      </div>
      <p className="iv-note">Keep settings becomes available once all full-system modes decay at a changed value. The draft still needs review for operating limits and performance.</p>
    </div>
  </div>;
}

export function Impulse({data,busy,simulate}:{data:Ready;busy:boolean;simulate:(q:Disturbance)=>void}){
  const {a}=useStudio();
  const {result:s,trace}=data;
  const [duration,edit]=useState(String(trace?.pulse.duration??a.book.time.stop-a.book.time.start));
  const [pulses,set]=useState((trace?.pulse.pulses??[{input:s.coordinates[s.ids[0]].path,amplitude:1}]).map(q=>({...q,amplitude:String(q.amplitude)})));
  const options=s.ids.map(i=>({value:s.coordinates[i].path,label:fullTitle(s,i)+" · "+s.coordinates[i].unit}));
  const unused=options.find(t=>!pulses.some(p=>p.input===t.value));
  const valid=pulses.every(p=>Number.isFinite(Number(p.amplitude))&&Number(p.amplitude)!==0)&&Number(duration)>0;
  const modify=(i:number,patch:Partial<typeof pulses[number]>)=>set(pulses.map((p,k)=>k===i?{...p,...patch}:p));
  return <div>
    <div className="st-strip"><h3>Initial deviations</h3>
      <Action disabled={!unused||pulses.length>=16} onClick={()=>unused&&set([...pulses,{input:unused.value,amplitude:"1"}])}>Add deviation</Action>
    </div>
    {pulses.map((q,i)=><div className="fb-fields fb-pulse" key={i}>
      <Menu label={"State "+(i+1)} value={q.input} choose={input=>modify(i,{input})}
        options={options.map(o=>({...o,disabled:pulses.some((p,k)=>k!==i&&p.input===o.value)}))}/>
      <Field label={"Deviation "+(i+1)} type="number" value={q.amplitude} onChange={e=>modify(i,{amplitude:e.target.value})}/>
      <Action disabled={pulses.length===1} onClick={()=>set(pulses.filter((_,k)=>i!==k))}>Remove</Action>
    </div>)}
    <div className="fb-fields fb-time">
      <Field label={"Duration ("+s.unit+")"} type="number" value={duration} onChange={e=>edit(e.target.value)}/>
      <Action primary disabled={busy||!valid} onClick={()=>simulate({duration:Number(duration),pulses:pulses.map(p=>({...p,amplitude:Number(p.amplitude)}))})}>Run disturbance</Action>
    </div>
    <p className="iv-note">Add signed deviations to explore cancellation, amplification or lag memory. These are mathematical initial conditions. A replay file restores the stability plan. Export a CSV to keep this experiment.</p>
  </div>;
}

export function Proof({s,exact}:{s:Analysis;exact:boolean}){
  return <>
    <p className="iv-note">Each group contains states that can influence each other. The monic polynomial uses the scaled matrix and lists the highest power first. A positive scale preserves the half-plane counts.</p>
    {s.selected.blocks.map((b,i)=><section key={i}>
      <div className="st-strip"><h3>Group {i+1}</h3><small>{b.ids.length} states · scale {b.scale}</small></div>
      <p className="iv-note">{b.ids.map(k=>s.coordinates[k].path).join(" · ")}</p>
      <div className="iv-cell"><span>Polynomial</span><strong>{b.polynomial.join(", ")}</strong></div>
      <div className="iv-cell"><span>Positive shift</span><strong>{b.right.map(v=>v<0?"−":"+").join(" ")} · {b.growing} changes</strong></div>
      <div className="iv-cell"><span>Negative shift</span><strong>{b.left.map(v=>v<0?"−":"+").join(" ")} · {b.growing+b.axis} changes</strong></div>
      <details><summary>Hurwitz determinants</summary>{b.minors.map((d,k)=><div key={k} className="iv-cell">
        <span>Δ{k+1}<small>First term · order {b.orders[k].order} · {b.orders[k].sign>0?"positive":"negative"}</small></span><strong>{d}</strong>
      </div>)}</details>
    </section>)}
    <div className="st-strip"><h3>Whole-system equilibrium</h3><small>{s.fixed.kind}</small></div>
    {s.fixed.x?.map((v,i)=><div className="iv-cell" key={i}><span>{fullTitle(s,i)}</span><strong>{fraction(v,exact)} {s.coordinates[i].unit}</strong></div>)}
    <p className="iv-note">Axis modes prevent strict decay. Repeated axis modes can produce polynomial growth. For affine models with no fixed point, counts describe differences between trajectories. A zero offset makes the origin an equilibrium, which may be one of several.</p>
  </>;
}
