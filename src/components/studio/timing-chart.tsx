"use client";

import { useMemo, useState } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { join, type TimingRow } from "@/domain/studio/format";
import { describePoint, type Cell, type Tape } from "@/domain/studio/temporal/monitor";
import { verdict } from "@/domain/studio/temporal/window";
import { number, reading } from "./context";
import { toggleList } from "./controls";

export const clock=(t:Tape,i:number)=>reading(t.trace.start+i*t.trace.dt,t.program.contract.timeUnit);
export function formula(row:TimingRow) {
  if ("path" in row) return row.path + (row.op==="gte" ? " ≥ " : " ≤ ") + reading(row.limit,row.unit);
  const range="from" in row ? " ["+row.from+", "+row.to+"]" : "";
  return "input" in row ? row.op+range+" "+row.input : row.left+" "+row.op+range+" "+row.right;
}

export type Target = {row:string; tick:number};
export type Pick = (at:Target)=>void;
export function Badge({state}:{state:string}) {
  return <span className="tt-verdict" data-verdict={state}>{state}</span>;
}
export function bounds(x:{low:number|null;high:number|null}) {
  const value=(bound:number|null, missing:string)=>bound===null ? missing :
    Object.is(bound,-0) ? "−0" : bound===0 ? "0" : Math.abs(bound)<1e-7 ? bound.toExponential(3) : number(bound);
  const lo=value(x.low,"−∞"),hi=value(x.high,"+∞");
  return lo===hi ? lo : "["+lo+", "+hi+"]";
}

// Aggregate adjacent samples to screen columns only for rendering.
// Preserve every transition, including single-tick rises and misses.
type State = "pass" | "fail" | "open" | "idle";
function stateAt(cell:Cell,i:number,trigger?:Cell):State {
  if (trigger && verdict(trigger.low[i],trigger.high[i])==="fail") return "idle";
  return verdict(cell.low[i],cell.high[i]);
}
function strokes(cell:Cell,trigger?:Cell) {
  const n=cell.low.length, columns=Math.min(n,1120);
  const totals={pass:0,fail:0,open:0,idle:0};
  const lines={pass:"",fail:"",open:"",idle:""};
  const last={pass:-2,fail:-2,open:-2,idle:-2}, start={pass:0,fail:0,open:0,idle:0};
  const flush=(k:keyof typeof lines)=>{
    if (last[k]>=0) lines[k]+="M"+start[k]+" 5H"+(last[k]+1);
  };
  for (let i=0; i<n; i++) {
    const at=Math.floor(i*columns/n);
    const k=stateAt(cell,i,trigger);
    totals[k]++;
    if (last[k]+1<at) { flush(k); start[k]=at; }
    last[k]=at;
  }
  for (const k of ["pass","fail","open","idle"] as const) flush(k);
  return {columns,lines,order:(["pass","fail","open","idle"] as const).slice().sort((a,b)=>totals[b]-totals[a])};
}

function Track({cell,tick,choose,trigger}:{cell:Cell;tick:number;choose:Pick;trigger?:Cell}) {
  const {columns,lines,order}=useMemo(()=>strokes(cell,trigger),[cell,trigger]);
  const row=cell.row.id, n=cell.low.length;
  return <span className="tt-track">
    <svg aria-hidden="true" width="100%" height="10" viewBox={"0 0 "+columns+" 10"} preserveAspectRatio="none">
      {order.map(s=><path key={s} d={lines[s]} data-verdict={s}
        stroke="currentColor" strokeWidth="10" fill="none" strokeLinecap={s!=="idle" && (trigger || cell.row.op==="rise" && s==="pass") ? "square" : "butt"} />)}
      <line x1={(tick+.5)*columns/n} x2={(tick+.5)*columns/n} y1={0} y2={10} stroke="var(--text-primary)"
        strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
    <Input type="range" aria-label={"Inspect "+row+" sample"} density="compact" min={0} max={n-1} step={1}
      value={tick} onChange={e=>choose({row,tick:Number(e.currentTarget.value)})} />
  </span>;
}

export function Timeline({t,target,choose}:{t:Tape;target:Target;choose:Pick}) {
  return <div className="tt-grid">
    <div className="tt-row tt-legend">
      <small>Condition</small>
      <small className="tt-ticks">{(t.through>1 ? [0,Math.floor(t.through/2),t.through] : t.through ? [0,1] : [0])
        .map(i=><span key={i}>{clock(t,i)}</span>)}</small>
      <small>Cursor</small>
    </div>
    {[...t.cells].map(([row,cell])=>{
      const trigger=cell.row.op==="implies" && cell!==t.root ? t.cells.get(cell.row.left) : undefined;
      const predicate=!trigger && cell!==t.root;
      const state=stateAt(cell,target.tick,trigger);
      const label=predicate ? state==="pass" ? "true" : state==="fail" ? "false" : state : state;
      return <div className="tt-row" key={row} data-chosen={target.row===row} data-predicate={predicate}>
        <SurfaceButton aria-label={"Select row "+row} aria-pressed={target.row===row}
          title={formula(cell.row)} onClick={()=>choose({row,tick:target.tick})}>
          <span>{row}</span><small>{cell.row.op}</small>
        </SurfaceButton>
        <Track cell={cell} tick={target.tick} choose={choose} trigger={trigger}/>
        <Badge state={label}/>
      </div>;
    })}
  </div>;
}

// Decimate in value order within each bucket. Keep a one-sample excursion.
function wave(data:ArrayLike<number>,left:number,right:number,limit:number) {
  let low=limit, high=limit;
  const indices:number[]=[];
  const step=Math.max(1, Math.ceil((right-left+1)/620));
  for (let i=left;i<=right;i+=step) {
    let min=i,max=i;
    for(let j=i+1;j<Math.min(i+step,right+1);j++) {
      if (data[j]<data[min]) min=j;
      if (data[j]>data[max]) max=j;
    }
    low=Math.min(low,data[min]); high=Math.max(high,data[max]);
    indices.push(Math.min(min,max));
    if (min!==max) indices.push(Math.max(min,max));
  }
  if (indices.at(-1)!==right) indices.push(right);
  const normalize=Math.max(Math.abs(high),Math.abs(low)) || 1;
  const span=high/normalize-low/normalize;
  const y=(v:number)=>span ? 105-92*(v/normalize-low/normalize)/span : 60;
  const x=(i:number)=>right===left ? 500 : (i-left)*1000/(right-left);
  const points=indices.map(i=>x(i).toFixed(2)+","+y(data[i]).toFixed(2)).join(" ");
  return {high,low,points,x,y};
}

type Focus = {id:string; tick:number; start?:number};
export function Signal({t,focus,choose}:{t:Tape;focus:Focus;choose:Pick}) {
  const [view,set]=useState<"Full trace"|"Detail">("Full trace");
  const cell=t.cells.get(focus.id)!;
  const {tick}=focus;
  const [over,hover]=useState<number>();
  const scope=t.program.scope;
  const row=cell.row;
  const path="path" in row ? join(scope,row.path) : "";
  const values=t.trace.series[path];
  const limit="limit" in row ? row.limit : 0;
  const radius=Math.max(4,Math.ceil(t.through/14));
  const left=view==="Detail" ? Math.max(0,Math.min(focus.start ?? tick,tick-radius)) : 0;
  const right=view==="Detail" ? Math.min(t.through,tick+radius) : t.through;
  const plot=values ? wave(values,left,right,limit) : null;
  if (!plot || !("path" in row) || tick>t.through) return null;
  const i=over===undefined || over<left || over>right ? tick : over;
  const {x,y}=plot;
  const val=values[i];
  const point=describePoint(cell,i);
  const pct=(v:number)=>x(v)/10+"%";
  return <div className="st-block tt-signal">
    <div className="st-strip">
      <h3>{path}</h3>
      {toggleList(["Full trace","Detail"] as const,view,set,"Signal range")}
    </div>
    <div className="tt-kpis">
      <strong>{reading(val,row.unit)}</strong>
      <span>at {clock(t,i)}</span>
      <span>Target {row.op==="gte" ? "≥" : "≤"} {reading(row.limit,row.unit)}</span>
      <Badge state={point.state}/>
    </div>
    <div className="tt-wave" onPointerLeave={()=>hover(undefined)}>
      <svg role="img" aria-label={"Observed "+path+" against "+row.limit+" "+row.unit} width="100%" height="119">
        <svg width="100%" height="119" viewBox="0 0 1000 119" preserveAspectRatio="none">
          {focus.start!==undefined && focus.start>=left && focus.start<tick &&
            <rect x={x(focus.start)} y={4} width={x(tick)-x(focus.start)} height={110} fill="var(--surface-selected)" />}
          {[13,59,105].map(j=><line key={j} x1={0} x2={1000} y1={j} y2={j}
            stroke="var(--line-hairline)" vectorEffect="non-scaling-stroke"/>)}
          <line x1={0} x2={1000} y1={y(row.limit)} y2={y(row.limit)}
            stroke="var(--caution-text)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke"/>
          <polyline points={plot.points} fill="none" stroke="var(--info-text)" strokeWidth={1.55}
            strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
        </svg>
        {focus.start!==undefined && focus.start>=left && focus.start<tick &&
          <line x1={pct(focus.start)} x2={pct(focus.start)} y1={4} y2={114} stroke="var(--text-tertiary)"/>}
        <line x1={pct(i)} x2={pct(i)} y1={4} y2={114} stroke="var(--text-secondary)" />
        <circle r="3.5" cx={pct(i)} cy={y(val)} fill="var(--text-primary)" stroke="var(--surface-canvas)" />
      </svg>
      <Input type="range" density="compact" aria-label="Read signal at tick" min={left} max={right} step={1} value={i}
        onPointerMove={e=>{
          if (e.pointerType!=="mouse" || e.buttons) return;
          const r=e.currentTarget.getBoundingClientRect();
          hover(Math.max(left,Math.min(right,Math.round(left+(right-left)*(e.clientX-r.left)/r.width))));
        }} onChange={e=>{ hover(undefined);choose({row:focus.id,tick:Number(e.currentTarget.value)}); }} />
    </div>
    <small className="tt-ticks">
      <span>{clock(t,left)}</span>
      <span>{number(plot.low)} – {reading(plot.high,row.unit)}</span>
      <span>{clock(t,right)}</span>
    </small>
  </div>;
}
