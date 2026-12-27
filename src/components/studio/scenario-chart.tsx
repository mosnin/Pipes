"use client";

import { useMemo, useRef } from "react";
import { Input } from "@/components/ui/input";
import type { Result } from "@/domain/studio/evaluate";
import { unitOf } from "@/domain/studio/evaluate";
import type { Attempt } from "@/domain/studio/scenario";
import { advance, participants, type Network } from "@/domain/studio/protocol";
import { domain, poly } from "./plot";
import { number, reading, useStudio, useSize } from "./context";

// A reused machine can appear more than once. Pick a distinguishing
// instance segment, even when the leaves have identical display names.
function labels(n:Network,pad:number) {
  const max=Math.floor((pad-15)/7),used=new Set<string>();
  return n.regions.map((r,i)=>{
    const parts=r.path.split(".");
    const other=n.regions.filter(x=>x!==r);
    const compact=parts.find((p,j)=>!other.some(x=>x.path.split(".")[j]===p));
    const full=(!r.path ? "System" : other.some(x=>x.name===r.name) ? compact || r.path : r.name);
    // When many repeated leaves share a parent, cutting the right
    // side of a path erases the distinction between runner and log.
    // Keep a prefix from each segment, with more space for the leaf.
    const amount=Math.floor((max-parts.length+1)/parts.length);
    const tag=full.length<=max ? full : full===r.path && amount>=2 ?
      parts.map((key,j)=>key.slice(0,j===parts.length-1 ? max-(amount+1)*j : amount)).join(".") :
      full.slice(0,max-1)+"…";
    const label=used.has(tag) ? (i+1)+" "+tag.slice(0,max-3) : tag;
    used.add(label);
    return label;
  });
}

function lanes(n:Network, events:Attempt[], last:number) {
  const actions = new Map(n.actions.map((a) => [a.id,a]));
  let state=n.initial;
  const rows = n.regions.map((r) => [{ start:0,end:last,state:r.initial }]);
  for (const item of events) {
    if (item.result!=="fired") continue;
    const a=actions.get(item.event)!;
    const next=advance(state,a);
    for (const i of participants(a)) {
      if (next[i]===state[i]) continue;
      rows[i].at(-1)!.end=item.step;
      rows[i].push({start:item.step,end:last,state:next[i]});
    }
    state=next;
  }
  return rows;
}

export function ScenarioChart({data,signal,step,seek}:{data:Result;signal:string;step:number;seek:(step:number)=>void}) {
  const {a,report} = useStudio();
  const wrap=useRef<HTMLDivElement>(null);
  const {w}=useSize(wrap,260);
  const {run,events}=data;
  const n=a.network!;
  const y=run.series[signal], base=report?.run.series[signal];
  const last=run.times.length-1;
  const machineLanes = useMemo(() => lanes(n,events!.attempts,last),[events,last,n]);
  const d = useMemo(() => domain([...(y ?? []),...(base ?? [])]),[y,base]);
  const unit = unitOf(a,signal);
  const pad=w<500 ? 80 : 110, end=w-24, width=Math.max(40,end-pad);
  const names=useMemo(()=>labels(n,pad),[n,pad]);
  const h=w<500 ? 122 : 145, top=23;
  const left=(i:number) => pad+width*i/last;
  const point=(v:number) => top+h*(1-(v-d.lo)/(d.hi-d.lo));
  const coords=useMemo(() => ({
    base:base && poly(base,d,width,h,pad,top),signal:y && poly(y,d,width,h,pad,top)
  }),[base,y,d,width,h,pad]);
  const offset=top+h+33;
  const time=a.book.time.unit;
  const count=width<350 ? 3 : 6;
  const high=useMemo(() => {
    if (!y) return -1;
    let k=0;
    for (let i=1;i<y.length;i++) if (y[i]>y[k]) k=i;
    return k;
  },[y]);
  if (!y) return <p>Add a measured variable for a time plot.</p>;
  return <div ref={wrap} className="st-scenario-chart">
    <div className="st-state-scroll">
      <svg width={w} height={offset+machineLanes.length*26+12} role="img" aria-label="Measured trajectory and machine states"
        onPointerDown={(e) => {
          const x=e.clientX-e.currentTarget.getBoundingClientRect().left-pad;
          seek(Math.min(last,Math.max(0,Math.round(x*last/width))));
        }}>
        <g fontSize={11} fill="var(--text-tertiary)">
          {[d.hi,(d.hi+d.lo)/2,d.lo].map((v,i) => <g key={i}>
            <path d={"M"+pad+","+point(v)+"H"+end} stroke="var(--line-border)" />
            <text x={pad-10} y={point(v)+4} textAnchor="end">{number(v,true)}</text>
          </g>)}
          {Array.from({length:count+1},(_,i) => Math.round(last*i/count)).map((k,j) => <g key={j}>
            <text x={left(k)} y={top+h+20} textAnchor={j===0?"start":j===count?"end":"middle"}>{number(run.times[k],true)}</text>
          </g>)}
        </g>
        {events!.attempts.slice(0,300).map((item,i) => <path key={i} d={"M"+left(item.step)+",9V"+(top+h)} strokeDasharray="2 3"
          stroke={item.result==="blocked" ? "var(--caution-text)" : item.result==="unavailable" ? "var(--critical-text)" : "var(--text-tertiary)"} opacity={.52}>
          <title>{item.event + " · " + item.result}</title>
        </path>)}
        {coords.base && <polyline fill="none" points={coords.base} stroke="var(--text-tertiary)" strokeDasharray="4 3" strokeWidth={1.25} opacity={.79} />}
        <polyline fill="none" points={coords.signal} stroke="var(--info-text)" strokeWidth={1.7} strokeLinejoin="round" />
        {machineLanes.map((spans,i) => <g key={i} transform={"translate(0,"+(offset+i*26)+")"}>
          <text x={pad-10} y={14} textAnchor="end" fontSize={11} fill="var(--text-secondary)">
            {names[i]}
            <title>{n.regions[i].name} · {n.regions[i].path || "root"}</title>
          </text>
          {spans.map((s,j) => {
            const width=left(s.end)-left(s.start),label=n.regions[i].states[s.state].name;
            return <g key={j}>
              <title>{(n.regions[i].path || "root")+" · "+label + " · " + number(run.times[s.start]) + " to " + reading(run.times[s.end],time)}</title>
              <rect x={left(s.start)} y={0} width={Math.max(0,width-1)} height={21} rx={2}
                fill={s.state===n.regions[i].initial ? "var(--text-tertiary)" : "var(--info-text)"}
                fillOpacity={s.state===n.regions[i].initial ? .12 : .16+(s.state%4)*.06} />
              {label.length*6+15<width && <text x={left(s.start)+width/2} y={14.5} textAnchor="middle" fill="var(--text-primary)" fontSize={10.5}>{label}</text>}
            </g>;
          })}
        </g>)}
        <path d={"M"+left(step)+",9V"+(offset+machineLanes.length*26)} stroke="var(--text-secondary)" strokeWidth={1} />
        <circle cx={left(step)} cy={point(y[step])} r={4} stroke="var(--surface-canvas)" strokeWidth={1.5} fill="var(--info-text)" />
      </svg>
    </div>
    <div className="st-scenario-time">
      <strong>{reading(run.times[step],time)}</strong>
      <Input density="compact" aria-label="Trace time" type="range" min={0} max={last} step={1} value={step} onChange={(e) => seek(Number(e.target.value))} />
      <span>{reading(y[step],unit)}</span>
    </div>
    <div className="st-state-key">
      <span className="st-clip">{base ? "Dashed line · no events" : "Time in " + time}</span>
      <span>Peak {reading(y[high],unit,true)} at {reading(run.times[high],time,true)}</span>
    </div>
  </div>;
}
