"use client";
import {useId,useState} from "react";
import {Action} from "@/components/cloud/ui";
import {Input} from "@/components/ui/input";
import type {Trace,ReplayInput} from "@/domain/studio/adaptive/replay";
import {Menu} from "../controls";
import {number,fraction,unit} from "../invariance/display";
import type {Ready} from "./worker";

function Plot({r,exact}:{r:Trace;exact:boolean}){
  const title=useId();
  const [index,select]=useState(16);
  const {adaptive:a,original:b,quantity:q,times}=r;
  const high=Math.max(...a.values,...b.values),low=Math.min(...a.values,...b.values);
  const upper=q.hi-high<=low-q.lo;
  const boundary=upper?q.hi:q.lo;
  const hi=Math.max(high,boundary),lo=Math.min(low,boundary);
  const y=(v:number)=>hi===lo?60:10+100*(hi-v)/(hi-lo);
  const x=(i:number)=>600*i/(times.length-1);
  const line=(v:number[])=>v.map((n,i)=>x(i)+","+y(n)).join(" ");
  const phase=r.phases[Math.min(7,Math.floor(index/16))];
  const label=(v:number)=>number(v)+" "+unit(r.unit);
  const failure=(t:typeof a)=>t.first?t.first.path+" at "+number(t.first.time)+" "+r.timeUnit:"None sampled";
  return <div className="iv-layout">
    <section>
      <div className="st-strip"><h3>{q.path}</h3><small>RK4 · 128 steps</small></div>
      <div className="iv-curve">
        <div className="iv-key"><span><i/>Original setting</span><span><i className="other"/>Policy</span>
          <span><i className="bound"/>{upper?"Upper":"Lower"} limit {label(boundary)}</span></div>
        <div className="iv-figure">
          <div><span>{number(hi)}</span><span>{number(lo)}</span></div>
          <svg role="img" aria-labelledby={title} viewBox="0 0 600 120" preserveAspectRatio="none">
            <title id={title}>{q.path}. Original setting spans {label(Math.min(...b.values))} to {label(Math.max(...b.values))}. Policy spans {label(Math.min(...a.values))} to {label(Math.max(...a.values))}.</title>
            {r.phases.map((phase,i)=><line key={phase.time} className="gridline" x1={x(i*16)} x2={x(i*16)} y1="4" y2="116"/>)}
            <line className="bound" x1="0" x2="600" y1={y(boundary)} y2={y(boundary)}/>
            <polyline points={line(b.values)}/><polyline className="other" points={line(a.values)}/>
            <line className="cursor" x1={x(index)} x2={x(index)} y1="0" y2="120"/>
          </svg>
        </div>
        <Input density="compact" type="range" aria-label="Replay step" min={0} max={times.length-1} value={index} onChange={e=>select(Number(e.target.value))}/>
        <div className="iv-key"><span>{number(times[index])} {r.timeUnit}</span>
          <span><i/>{label(b.values[index])}</span><span><i className="other"/>{label(a.values[index])}</span></div>
      </div>
      <div className="st-strip"><h3>Control changes</h3><small>8 intervals</small></div>
      <div className="ac-phases">{r.phases.map((t,i)=>
        <Action aria-pressed={phase===t} key={i} onClick={()=>select(i*16)}>
          <span><small>{number(t.time)} {r.timeUnit}</small>{t.id} · {fraction(t.applied,exact)}</span>
        </Action>)}</div>
      <p className="iv-note">True inputs stay constant. Instrument errors change sign around each reading. The modeled setting moves to opposite ends of its tolerance band. This is one finite comparison.</p>
    </section>
    <aside className="iv-side">
      <div className="st-strip"><h3>First limit breach</h3><small>All quantities</small></div>
      <div className="iv-cell" data-bad={!!b.first}><span>Original setting</span><span>{failure(b)}</span></div>
      <div className="iv-cell" data-bad={!!a.first}><span>Policy</span><span>{failure(a)}</span></div>
      <div className="st-strip"><h3>Active decision</h3><small>{phase.id}</small></div>
      <div className="iv-cell"><span>Command</span><span>{fraction(phase.command,exact)}</span></div>
      <div className="iv-cell"><span>After tolerance</span><span>{fraction(phase.applied,exact)}</span></div>
      {phase.samples.map(s=><div className="iv-cell" key={s.path}><span>{s.path}<small>True {number(r.base[s.path])}</small></span>
        <span>{number(s.value)}<small>Simulated</small></span></div>)}
      <div className="st-strip"><h3>Step disagreement</h3></div>
      <div className="iv-cell"><span>Original setting</span><span>{label(b.drift)}</span></div>
      <div className="iv-cell"><span>Policy</span><span>{label(a.drift)}</span></div>
      <p className="iv-note">Maximum difference on {q.path} between 64 and 128 steps at shared times.</p>
    </aside>
  </div>;
}
export function Replay({data,paths,busy,run,exact}:{data:Ready;paths:string[];busy:boolean;run:(v:ReplayInput)=>void;exact:boolean}){
  const [options,set]=useState<ReplayInput>(data.options??{input:"threshold",start:"upper",path:paths[0]});
  const changed=data.trace&&JSON.stringify(options)!==JSON.stringify(data.options);
  return <>
    <div className="ac-settings ac-replay">
      <Menu label="Stock" value={options.path??""} options={paths} choose={path=>set({...options,path})}/>
      <Menu label="True inputs" value={options.input} options={[{value:"threshold",label:"At first cut"},{value:"high",label:"Upper limits"},{value:"low",label:"Lower limits"}]}
        choose={value=>set({...options,input:value as ReplayInput["input"]})}/>
      <Menu label="Initial stocks" value={options.start} options={[{value:"upper",label:"Upper limits"},{value:"initial",label:"As designed"},{value:"lower",label:"Lower limits"}]}
        choose={value=>set({...options,start:value as ReplayInput["start"]})}/>
      <Action primary disabled={busy||!paths.length} onClick={()=>run(options)}>Compare</Action>
    </div>
    {changed&&<p className="iv-note">Showing the previous comparison. Run again to use the new settings.</p>}
    {data.trace?<Plot r={data.trace} exact={exact}/>:<p className="iv-note">Compare the current setting with eight decisions. Each sensor is challenged near its first threshold or a selected limit. Unmeasured inputs start and stay at their upper limits.</p>}
  </>;
}
