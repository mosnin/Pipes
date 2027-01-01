"use client";
import { useState, type MouseEvent } from "react";
import { Action } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Axis } from "@/domain/studio/invariance/model";
import type { Q } from "@/domain/studio/invariance/fraction";
import type { Pins } from "@/domain/studio/joint/model";
import type { Pair } from "@/domain/studio/joint/study";
import { dot } from "@/domain/studio/joint/simplex";
import { Menu } from "../controls";
import { number, fraction, unit } from "../invariance/display";
import type { Ready } from "./worker";

const label = (v:Axis) => v.path.includes(".") ? v.path : v.name;
const percent = (n:number) => n*100+"%";
const index = [0,.25,.5,.75,1];
type Props = {
  data:Ready; exact:boolean; busy:boolean; inspect:()=>void;
  check:(pins:Pins, pair?:Pair)=>void;
};

function scale(q:Axis) {
  const lo=q.lo.approx(), width=q.hi.approx()-lo;
  return { norm:(v:Q)=>(v.approx()-lo)/width, value:(p:number)=>lo+p*width,
    valid:width>0&&Number.isFinite(width) };
}
function Region({data,exact,busy,check}:Props){
  const {file,chart,result:s,pair}=data;
  const {axes,original,costs}=s.problem;
  const {pins}=file;
  const [vertex,pick]=useState<number>();
  const [probe,set]=useState<[number,number]>();
  if(!pair)return <p className="iv-note">Add a second control to compare the space of feasible settings.</p>;
  const [i,j]=pair.map(id=>axes.findIndex(q=>q.path===id));
  const [a,b]=[axes[i],axes[j]];
  const [x,y]=[scale(a),scale(b)];
  const current=vertex===undefined?undefined:chart?.ring[vertex];
  const point=(u:Q,v:Q)=>({left:percent(x.norm(u)),bottom:percent(y.norm(v))});
  const choose=(v:number)=>{pick(v);set(undefined);};
  const select=(e:MouseEvent<HTMLDivElement>)=>{
    if(busy||e.target instanceof HTMLElement&&e.target.closest("button"))return;
    const rect=e.currentTarget.getBoundingClientRect();
    const u=x.value((e.clientX-rect.left)/rect.width);
    const v=y.value((rect.bottom-e.clientY)/rect.height);
    set([Number(u.toPrecision(5)),Number(v.toPrecision(5))]);
    pick(undefined);
  };
  const candidate=probe??(current?[current.u.approx(),current.v.approx()]:undefined);
  const test=()=>{
    if(!candidate)return;
    check({...pins,[a.path]:candidate[0],[b.path]:candidate[1]});
  };
  const options=(exclude:number)=>axes.map((q,k)=>({label:label(q),value:q.path,disabled:k===exclude}));
  const fmt=(v:Q)=>fraction(v,exact);
  const best=s.best?.values;
  const byOther=Object.keys(pins).some(k=>!pair.includes(k));
  return <section className="jc-space">
    <div className="jc-axes">
      <Menu label={"Horizontal"+(unit(a.unit)?" · "+unit(a.unit):"")} value={a.path} options={options(j)}
        disabled={busy} choose={p=>check(pins,[p,b.path])}/>
      <Menu label={"Vertical"+(unit(b.unit)?" · "+unit(b.unit):"")} value={b.path} options={options(i)}
        disabled={busy} choose={p=>check(pins,[a.path,p])}/>
    </div>
    {chart&&x.valid&&y.valid?<figure aria-label="Feasible combinations">
      <div className="jc-legend"><span><i/>Feasible</span><span><i/>Current pair</span>
        {best&&<span><i/>Lowest cost</span>}<small>{chart.ring.length} {chart.ring.length===1?"vertex":"vertices"}</small>
      </div>
      <div className="jc-plot" onClick={select}>
        {index.map(t=><div key={t} aria-hidden="true">
          <span className="jc-grid-x" style={{left:percent(t)}}><small>{number(x.value(t))}</small></span>
          <span className="jc-grid-y" style={{bottom:percent(t)}}><small>{number(y.value(t))}</small></span>
        </div>)}
        <svg viewBox="0 0 1000 500" preserveAspectRatio="none" role="img" aria-label={"Feasible "+a.path+" and "+b.path+". "+chart.ring.length+" vertices."}>
          <polygon points={chart.ring.map(p=>[x.norm(p.u)*1000,(1-y.norm(p.v))*500].join(",")).join(" ")}/>
        </svg>
        {chart.ring.map((p,k)=><SurfaceButton type="button" surface="studioControlPoint" key={k}
          aria-pressed={k===vertex} onClick={()=>choose(k)}
          style={point(p.u,p.v)} aria-label={"Vertex "+(k+1)+", "+fmt(p.u)+", "+fmt(p.v)}/>)}
        <i className="jc-mark jc-now" style={point(original[i],original[j])}/>
        {best&&<i className="jc-mark jc-best" style={point(best[i],best[j])}/>}
        {probe&&<i className="jc-mark jc-probe" style={{left:percent((probe[0]-x.value(0))/(x.value(1)-x.value(0))),
          bottom:percent((probe[1]-y.value(0))/(y.value(1)-y.value(0)))}}/>}
        {current&&<i className="jc-mark jc-probe" style={point(current.u,current.v)}/>}
      </div>
      <figcaption>
        {candidate?<div className="jc-candidate">
          <span><strong>{current?"Vertex "+(vertex!+1):"Trial pair"} · {current?fmt(current.u)+" × "+fmt(current.v):candidate.join(" × ")}</strong>
            <small>{current?"One allocation costs "+fmt(dot(costs,current.allocation))+". ":""}Check pins to re-price the decimal pair.</small></span>
          <Action disabled={busy} onClick={()=>{set(undefined);pick(undefined);}}>Clear</Action>
          <Action primary disabled={busy} onClick={test}>Check pair</Action>
        </div>:<p className="iv-note">Select a point to test both commands. The shaded region allows {byOther?"unpinned":"other"} controls to adjust.
          {pair.some(k=>Object.hasOwn(pins,k))?" The plot frees the two axes. Results include their pins.":""}</p>}
        {current&&<div className="jc-lift">{current.allocation.map((v,k)=>
          <span key={k}><small>{axes[k].path}</small>{fmt(v)}</span>)}</div>}
      </figcaption>
      <details><summary>Boundary coordinates</summary><div className="jc-points">
        {chart.ring.map((p,k)=><Action key={k} aria-pressed={vertex===k} onClick={()=>choose(k)}>
          {k+1} · {fmt(p.u)} × {fmt(p.v)}
        </Action>)}
      </div></details>
    </figure>:<div className="iv-note">{data.note??"Rescale these axes for the plot. Exact values are available in the allocation."}
      {!best&&" See the conflict in the allocation panel."}</div>}
  </section>;
}

function Allocation({data,check,exact,busy,inspect}:Props){
  const {problem:p,best,answer}=data.result;
  const [draft,write]=useState<Record<string,string>>(()=>Object.fromEntries(Object.entries(p.pins).map(([k,v])=>[k,String(v)])));
  const [error,warn]=useState("");
  const [empty,clear]=useState(false);
  const fmt=(v:Q)=>fraction(v,exact);
  const total=Object.keys(p.pins).length;
  const apply=()=>{
    const next:Pins={};
    for(const [k,v] of Object.entries(draft)){
      if(!v.trim())continue;
      if(!Number.isFinite(Number(v)))return warn("Use a finite decimal at "+k+".");
      next[k]=Number(v);
    }
    warn("");
    check(next,data.pair);
  };
  return <aside className="iv-side jc-allocation">
    <div className="st-strip"><h3>Allocation</h3><small>{total} pinned · {p.axes.length-total} free</small></div>
    <form onSubmit={e=>{e.preventDefault();apply();}}>
      <div className="jc-line jc-captions"><span>Control</span><span>Current</span><span>Proposed</span><span>Pin</span></div>
      {p.axes.map((q,i)=><label key={q.path} className="jc-line">
        <span><strong>{q.path.split(".").map((s,j)=><span key={j}>{j>0&&<>.<wbr/></>}{s}</span>)}</strong><small>±{number(p.design.controls[i].tolerance)} {unit(q.unit)}</small></span>
        <span>{fmt(p.original[i])}</span>
        <strong>{best?fmt(best.values[i]):"—"}</strong>
        <Input density="compact" type="number" step="any" aria-label={"Pin "+q.path} data-pinned={Object.hasOwn(p.pins,q.path)}
          placeholder="Free" value={draft[q.path]??""} disabled={busy}
          onChange={e=>{clear(false);write({...draft,[q.path]:e.target.value});}}/>
      </label>)}
      {error&&<div className="iv-warning" role="alert">{error}</div>}
      <div className="iv-buttons">
        <Action primary disabled={busy} type="submit">Check pins</Action>
        <Action disabled={busy} onClick={()=>{write(Object.fromEntries(p.axes.map((q,k)=>[q.path,String(p.original[k].approx())])));clear(false);}}>Use current</Action>
        <Action disabled={busy||empty&&!total} onClick={()=>{write({});clear(true);if(total)check({},data.pair);}}>Reset</Action>
      </div>
    </form>
    <p className="iv-note">A pin holds one command fixed. Its installation error still counts. Leave a field empty to let the solver choose.</p>
    <div className="st-strip"><h3>{best?"Binding limits":"Conflict"}</h3>
      <Action disabled={busy} onClick={inspect}>{best?"See proof":"Inspect conflict"}</Action>
    </div>
    {answer.dual.slice(0,6).map(t=>{
      const r=p.rows[t.row];
      return <div key={r.id} className="iv-cell"><span>{r.path||r.name}</span>
        <span>{r.kind==="shared"&&r.path?r.name:r.kind+" · "+r.side}</span></div>;
    })}
    {answer.dual.length>6&&<p className="iv-note">{answer.dual.length-6} more in the proof.</p>}
    {!answer.dual.length&&<p className="iv-note">The objective is constant.</p>}
  </aside>;
}
export function Explorer(props:Props){
  const {data}=props;
  return <div className="iv-layout jc-explorer">
    <Region key={data.pair?.join("/")} {...props}/>
    <Allocation {...props}/>
  </div>;
}
