"use client";

import {useId,useMemo,useState} from "react";
import {Input} from "@/components/ui/input";
import {SurfaceButton} from "@/components/ui/button";
import {Action} from "@/components/cloud/ui";
import type {Check,Row} from "@/domain/studio/invariance/solve";
import type {Q} from "@/domain/studio/invariance/fraction";
import {caption,fraction,keyName,kind,number,side,unit} from "./display";
import {useStudio} from "../context";
import {replayLimit} from "@/domain/studio/invariance/replay";

export type Selection={r:Check;row:Row;pick:(id:string)=>void;exact:boolean};
export function RangeChart({r,row,pick,exact}:Selection){
  const s=r.window!,axis=r.axes.find(v=>v.path===s.path)!;
  const visible=r.rows.filter(t=>t.lo||t.hi||t.impossible);
  const pos=(v:Q)=>{
    if(v.cmp(axis.lo)<=0)return 0;
    if(v.cmp(axis.hi)>=0)return 100;
    return 100*v.minus(axis.lo).approx()/axis.hi.minus(axis.lo).approx();
  };
  const segment=(a:Q,b:Q,empty:boolean)=>{
    const lo=pos(a),hi=pos(b);
    return <span className="iv-track" aria-hidden>
      {!empty&&<span style={{left:lo+"%",width:(hi-lo)+"%"}}/>}
      <i style={{left:pos(s.x)+"%"}}/>
    </span>;
  };
  return <section className="iv-range" aria-label="Feasible setting intervals">
    <div className="st-strip"><h3>{axis.name}</h3><span>{fraction(axis.lo,exact)} to {fraction(axis.hi,exact)} {unit(axis.unit)}</span></div>
    <div className="iv-band iv-total" data-bad={!s.possible}>
      <span>All requirements</span>{segment(s.lo,s.hi,!s.possible)}
      <strong>{s.possible?fraction(s.lo,exact)+" – "+fraction(s.hi,exact):"No overlap"}</strong>
    </div>
    {visible.map(t=>{
      const a=t.lo&&t.lo.at.cmp(axis.lo)>0?t.lo.at:axis.lo;
      const b=t.hi&&t.hi.at.cmp(axis.hi)<0?t.hi.at:axis.hi;
      const empty=!!t.impossible||a.cmp(b)>0;
      const constraint=empty?"None":a===axis.lo&&b===axis.hi?"All":a===axis.lo?"≤ "+fraction(b,exact):b===axis.hi?"≥ "+fraction(a,exact):fraction(a,exact)+" – "+fraction(b,exact);
      return <SurfaceButton surface="studioOperatingBand" type="button" key={t.id} aria-label={"Show range for "+keyName(t)}
        onClick={()=>pick(t.id)} aria-pressed={row===t} data-bad={t.worst.margin.n<0n}>
        <span><strong>{caption(r,t)}</strong><small>{side(t)} · {kind(t)}</small></span>
        {segment(a,b,empty)}<span>{constraint}</span>
      </SurfaceButton>;
    })}
    <p className="iv-note">The bars show allowed settings. The line marks {fraction(s.x,exact)}.
      {r.rows.length>visible.length?" "+(r.rows.length-visible.length)+" other checks pass throughout this range.":""}</p>
    {!s.possible&&<p className="iv-warning">{s.contradictions.length?
      "A requirement fails independently of this setting. Inspect a failed row before changing the design.":
      "The required minimum exceeds the allowed maximum. No single setting meets every requirement."}</p>}
  </section>;
}

export function ChecksTable({r,row,pick,exact}:Selection){
  const [failed,filter]=useState(false);
  const rows=r.rows.filter(t=>!failed||t.worst.margin.n<0n);
  const [count,show]=useState(24);
  return <section aria-label="All boundary checks">
    <div className="st-strip"><h3>Signed margins</h3><Action disabled={!r.failures.length} aria-pressed={failed}
      onClick={()=>filter(!failed)}>{failed?"Show all":"Outside only"}</Action></div>
    {rows.slice(0,count).map(t=><SurfaceButton type="button" key={t.id} surface="studioOperatingRow" aria-label={"Inspect "+keyName(t)}
      aria-pressed={t===row} onClick={()=>pick(t.id)} data-bad={t.worst.margin.n<0n}>
      <span><strong>{caption(r,t)}</strong><small>{t.path}</small></span>
      <span>{kind(t)}<small>{side(t)} · {fraction(t.edge,exact)}</small></span>
      <span>{fraction(t.worst.margin,exact)}<small>{unit(t.unit)}</small></span>
    </SurfaceButton>)}
    {count<rows.length&&<div className="st-strip"><Action onClick={()=>show(count+24)}>More checks</Action></div>}
    <p className="iv-note">Zero is allowed. A negative margin shows a violation. For a rate, positive points into the permitted region.</p>
  </section>;
}

export function Witness({r,row,exact}:Omit<Selection,"pick">){
  const point=Object.entries(row.worst.point);
  const q=r.axes.find(a=>a.path===row.path)!;
  return <section className="iv-witness" aria-label="Boundary conditions">
    <div className="st-strip"><h3>{side(row)} {kind(row).toLowerCase()} limit</h3><small>{row.corners} local {row.corners===1?"corner":"corners"}</small></div>
    <div className="iv-cell"><span>{row.path}</span><span>{row.side==="lower"?"≥":"≤"} {fraction(row.edge,exact)} {unit(q.unit)}</span></div>
    <div className="iv-cell" data-bad={row.worst.margin.n<0n}><span>Smallest margin</span><strong>{fraction(row.worst.margin,exact)} {unit(row.unit)}</strong></div>
    {r.window&&row.worst.m.n!==0n&&<div className="iv-cell"><span>At this corner</span>
      <span>{fraction(row.worst.b,exact)} {row.worst.m.n<0n?"−":"+"} {fraction(row.worst.m.n<0n?row.worst.m.neg():row.worst.m,exact)} × {r.window.path}</span></div>}
    {!!point.length&&<div className="iv-caption">Other quantities at this corner</div>}
    {point.map(([path,value])=><div className="iv-cell" key={path}><span>{path}</span><span>{fraction(value,exact)} {unit(r.axes.find(a=>a.path===path)?.unit??"")}</span></div>)}
    <p className="iv-note">{row.kind==="rate"?"The rate is evaluated on this face. ":""}Quantities absent from the margin can take any permitted value at this check. Other constraints still apply.</p>
  </section>;
}

export function Challenge({r,row}:Pick<Selection,"r"|"row">){
  const {a}=useStudio(),title=useId();
  const [index,select]=useState(64);
  const v=r.window?.x.approx(),knob=r.window?.path;
  const ref=knob?a.controls.get(knob):undefined;
  const other=v===ref?r.window?.chosen?.approx():ref;
  const trial=v===other?undefined:other;
  const pair=useMemo(()=>{
    try{
      const baseline=replayLimit(a,r,row);
      return {baseline,...(trial!==undefined?{test:replayLimit(a,r,row,trial)}:{})};
    }catch(e){return {issue:e instanceof Error?e.message:"Replay unavailable."};}
  },[a,r,row,trial]);
  if(!("baseline" in pair))return <p className="iv-warning">{pair.issue}</p>;
  const {baseline:b,test:t}=pair;
  const bound=row.edge.approx(),u=unit(r.axes.find(z=>z.path===row.path)!.unit);
  const values=[...b.values,...(t?.values??[]),bound];
  const max=Math.max(...values),min=Math.min(...values);
  const delta=max-min||Math.max(1,Math.abs(max))*.05;
  const y=(n:number)=>max===min?60:10+100*(max-n)/delta;
  const x=(i:number)=>i*600/64;
  const coords=(xs:number[])=>xs.map((v,i)=>x(i)+","+y(v)).join(" ");
  const format=(k:number)=>number(k)+" "+u;
  return <section className="iv-trace" aria-label="Numerical replay">
    <div className="st-strip"><h3>{caption(r,row)}</h3><span>RK4 · 64 steps</span></div>
    <div className="iv-curve">
      <div className="iv-key"><span><i/> {v===undefined?"Checked":"At "+v}</span>
        {t&&<span><i className="other"/> At {trial}</span>}<span><i className="bound"/> Limit {format(bound)}</span></div>
      <div className="iv-figure">
        <div><span>{number(max)}</span><span>{number(min)}</span></div>
        <svg viewBox="0 0 600 120" preserveAspectRatio="none" role="img" aria-labelledby={title}>
          <title id={title}>{caption(r,row)}. Checked path reaches {format(b.extreme)}. {t?"Comparison reaches "+format(t.extreme)+".":""}</title>
          {[0,1,2,3,4].map(i=><line key={i} x1={i*150} y1={5} x2={i*150} y2={115} className="gridline"/>)}
          <line x1={0} y1={y(bound)} x2={600} y2={y(bound)} className="bound"/>
          {t&&<polyline className="other" points={coords(t.values)}/>}
          <polyline points={coords(b.values)}/>
          <line x1={x(index)} x2={x(index)} y1={3} y2={117} className="cursor"/>
        </svg>
      </div>
      <Input density="compact" type="range" aria-label="Replay step" min={0} max={64} value={index} onChange={e=>select(Number(e.target.value))}/>
      <div className="iv-key"><span>After {number(b.times[index])} {r.timeUnit}</span><span><i/>{format(b.values[index])}</span>
        {t&&<span><i className="other"/>{format(t.values[index])}</span>}</div>
    </div>
    <div className="iv-cell"><span>Checked extreme</span><strong>{format(b.extreme)}</strong></div>
    {t&&<div className="iv-cell"><span>Comparison extreme</span><strong>{format(t.extreme)}</strong></div>}
    <div className="iv-cell"><span>First sample outside</span><span>{b.first===null?"None":number(b.first)+" "+r.timeUnit}</span></div>
    <div className="iv-cell"><span>Change on halving step</span><span>{number(b.drift)} {u}</span></div>
    {(!b.agrees||t&&!t.agrees)&&<p className="iv-warning">Numerical and symbolic margins disagree. Review the scales and stop before applying a change.</p>}
    <p className="iv-note">{row.kind==="initial"?"The replay starts from the declared initial conditions.":"The replay starts at the selected boundary case."} Inputs stay fixed. Unused quantities start at their lower limit. These curves cover a short test.</p>
  </section>;
}
