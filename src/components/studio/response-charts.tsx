"use client";

import { useId, useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import { SurfaceButton } from "@/components/ui/button";
import { at } from "@/domain/studio/response/linear";
import { describe } from "@/domain/studio/projection";
import { parentOf } from "@/domain/studio/format";
import { type ResponseReport } from "@/domain/studio/response/run";
import { number, reading, useSize, useStudio } from "./context";
import { toggleList } from "./controls";
import { poly } from "./plot";

export type Projection = {
  r: ResponseReport; sign: number; index: number; seek: (k: number) => void;
  selected: number; inspect: (i: number) => void;
};

export function Label({path, short = false}: {path: string; short?: boolean}) {
  const { a } = useStudio();
  const owner = parentOf(path);
  return <span className="rp-label" title={path}>
    <span className="st-clip">{describe(a, owner || path)}</span>
    {owner && !short && <small className="st-clip">{describe(a, path)}</small>}
  </span>;
}

export function signed(n: number, unit = "", compact = false) {
  return (n > 1e-12 ? "+" : "") + reading(n, unit, compact);
}

export const gain = (x: number) => number(x, true) + "×";
const cursor = (index: number, length: number) => "min(" + (index * 100 / (length - 1)) + "%, 100% - 1px)";

export function Trace({r, index, seek, sign}: Projection) {
  const { times, predicted, envelope, plan: { spec } } = r;
  const trial = r.replays[sign];
  const pane = useRef<HTMLDivElement>(null);
  const { w } = useSize(pane, 165);
  const id = useId().replaceAll(":","");
  const left = 46, right = 16, top = 13, bottom = 24;
  const width = Math.max(140, w - left - right), height = w < 440 ? 119 : 145;
  const hi = (Math.max(trial.peak, r.summary.estimated, 1e-10)) * 1.1;
  const x = (k: number) => left + k * width / (times.length - 1);
  const y = (v: number) => top + height * (1 - v / hi);
  const points = useMemo(() => [trial.norm, predicted, envelope].map(values =>
    poly(values, {lo:0, hi}, width, height, left, top)), [trial.norm, predicted, envelope, width, height, hi]);
  const position = times.indexOf(trial.time);
  const [estimate, setEstimate] = useState<"Local peak" | "Fixed mix">(spec.mix?"Fixed mix":"Local peak");
  const focus = (n: number) => seek(Math.max(0, Math.min(times.length-1, n)));
  const overlay = estimate === "Local peak" ? 2 : 1;
  const reference = [predicted, envelope][overlay-1];
  const xticks = Math.min(times.length-1,w < 460 ? 3 : 6);
  const ymax = Math.max(trial.peak, r.summary.estimated);
  return <div className="rp-line">
    <div className="st-strip">
      <h3>Combined response</h3>
      {toggleList(["Local peak","Fixed mix"] as const,estimate,setEstimate,"Comparison curve")}
    </div>
    <div className="rp-legend">
      <span>{reading(times[index],spec.timeUnit)}</span>
      <span className="rp-live">Replay <b>{gain(trial.norm[index])}</b></span>
      <span className="rp-compare">{estimate} <b>{gain(reference[index])}</b></span>
    </div>
    <div ref={pane} className="rp-plot">
      <svg width={w} height={height + top + bottom} aria-hidden="true">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--info-text)" stopOpacity=".15" />
            <stop offset="1" stopColor="var(--info-text)" stopOpacity=".01" />
          </linearGradient>
        </defs>
        {(ymax?[0,.5,1]:[0]).map(k => <g key={k}>
          <path d={"M"+left+" "+y(k*ymax)+"h"+width} stroke="var(--line-border)"/>
          <text x={left-7} textAnchor="end" y={y(k*ymax)+3}>{number(k*ymax,true)}</text>
        </g>)}
        {Array.from({length:xticks+1},(_,i)=>{
          const k=Math.round(i*(times.length-1)/xticks);
          return <text key={i} x={x(k)} y={top+height+17} textAnchor={i===xticks?"end":i===0?"start":"middle"}>{number(times[k],true)}</text>;
        })}
        {spec.limit < hi && <g className="rp-limit">
          <path d={"M"+left+" "+y(spec.limit)+"h"+width} stroke="currentColor" strokeDasharray="3 4" />
          <text x={left+width-3} y={y(spec.limit)-4} textAnchor="end">Limit {gain(spec.limit)}</text>
        </g>}
        <polygon points={left+","+y(0)+" "+points[0]+" "+(left+width)+","+y(0)} fill={"url(#"+id+")"} />
        <polyline points={points[0]} stroke="var(--info-text)" strokeWidth="1.85" fill="none" />
        <polyline points={points[overlay]} stroke="var(--text-secondary)" strokeDasharray="4 4" strokeWidth="1.15" fill="none" />
        <path d={"M"+x(index)+" "+top+"v"+height} stroke="var(--text-tertiary)" strokeWidth="1" />
        <circle cx={x(index)} cy={y(trial.norm[index])} r="3.5" fill="var(--info-text)" stroke="var(--surface-canvas)" />
      </svg>
      <Input type="range" density="compact" aria-label="Response time" value={index} min={0} max={times.length-1} step={1}
        aria-valuetext={reading(times[index],spec.timeUnit) + ", replay " + gain(trial.norm[index])}
        onChange={e=>focus(Number(e.currentTarget.value))}
        style={{left,width}} />
    </div>
    <div className="rp-jumps">
      <Action onClick={()=>seek(0)}>Shock</Action>
      <Action onClick={()=>seek(position)}>Peak</Action>
      {trial.settled !== undefined && <Action onClick={()=>seek(times.indexOf(trial.settled!))}>Recovery</Action>}
      <Action onClick={()=>seek(times.length-1)}>End</Action>
      <small>{estimate === "Local peak" ? "Best scaled direction at each time" : "Local estimate for the replayed direction"}</small>
    </div>
  </div>;
}

// Collapse to a bounded row of signed bins. Each bin retains the sample with
// the largest magnitude. The cursor and numeric cells use the original trace.
function Ribbon({values, limit, index}: {values: number[]; limit: number; index: number}) {
  const cells = useMemo(() => {
    const n = Math.min(values.length, 124);
    const result = Array<number>(n).fill(0);
    values.forEach((value,k) => {
      const i = Math.min(n - 1,Math.floor(k * n / values.length));
      if (Math.abs(value)>Math.abs(result[i])) result[i]=value;
    });
    return result.map((value,k)=><rect key={k} x={k*100/n} width={100/n+.01} height={10}
      opacity={Math.sqrt(Math.abs(value)/(limit||1))} fill={value<0?"var(--series-2)":"var(--info-text)"} />);
  },[values,limit]);
  return <span className="rp-ribbon" aria-hidden="true">
    <svg viewBox="0 0 100 10" preserveAspectRatio="none">{cells}</svg>
    <span style={{left:cursor(index,values.length)}} />
  </span>;
}

export function Propagation({r, sign, index, seek, selected, inspect}: Projection) {
  const trial=r.replays[sign];
  const {outputs,timeUnit}=r.plan.spec;
  const max=Math.max(...trial.effects.map(e=>Math.abs(e.scaled)));
  return <div className="rp-ribbons">
    <div className="rp-strip"><small>Signal</small><small>Change over time</small><small>At cursor</small><small>Peak time</small></div>
    {trial.effects.map((effect,i)=><SurfaceButton key={effect.path} surface="studioResponseRow"
      aria-pressed={selected===i} aria-label={"Inspect " + effect.path} onClick={()=>{inspect(i);if(effect.signal)seek(r.times.indexOf(effect.time));}}>
      <Label path={effect.path}/>
      <Ribbon values={trial.values[i]} limit={max} index={index} />
      <span>{signed(trial.values[i][index]*outputs[i].scale,"",true)}</span>
      <span>{effect.signal?reading(effect.time,timeUnit,true):"—"}</span>
    </SurfaceButton>)}
    <div className="rp-key"><small>Magnitude relative to the largest scaled change</small>
      <small className="rp-higher">Increase</small><small className="rp-lower">Decrease</small></div>
  </div>;
}

export function Coupling({r,index,seek}: Projection) {
  const {inputs,outputs,timeUnit}=r.plan.spec;
  const [tab,setTab]=useState<"Instant" | "Whole window">("Instant");
  const instant=tab==="Instant";
  const columns=instant?at(r.columns,index):r.matrix;
  const rows=instant?outputs:inputs;
  const max=Math.max(...columns.flat().map(Math.abs));
  const weak=r.spectrum.at(-1)!;
  return <div className="st-block st-list">
    <div className="st-strip">
      <h3>{instant?"Response per input scale":"Time-averaged Gramian"}</h3>
      {toggleList(["Instant","Whole window"] as const,tab,setTab,"Coupling period")}
    </div>
    {instant && <div className="rp-period">
      <small>{reading(r.times[index],timeUnit)}</small>
      <Input density="compact" type="range" min={0} max={r.times.length-1} value={index} step={1}
        aria-label="Matrix time" aria-valuetext={reading(r.times[index],timeUnit)} onChange={e=>seek(Number(e.currentTarget.value))}/>
      <Action onClick={()=>seek(r.peak)}>Local peak</Action></div>}
    <div className="rp-overflow" role="region" tabIndex={0} aria-label="Scaled coupling matrix">
      <table className="rp-matrix">
        <thead><tr><th>{instant?"Output":"Input"}</th>
          {inputs.map((v,i)=><th key={v.path} title={v.path}>S{i+1}</th>)}</tr></thead>
        <tbody>{rows.map((channel,i)=><tr key={channel.path}>
          <th scope="row"><Label path={channel.path} /></th>
          {columns.map((col,j)=>{
            const v=col[i];
            const color=v>=0?"var(--info-text)":"var(--series-2)";
            return <td key={j} title={inputs[j].path + " → " + channel.path + " · " + v}
              style={{backgroundColor:"color-mix(in srgb, "+color+" "+(34*Math.sqrt(Math.abs(v)/(max||1)))+"%, transparent)"}}>
              {number(v,true)}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <p>{instant?"Each column is a source. A value of 2 means that a small change of one tenth of a source scale predicts two tenths of this output scale.":
      "Diagonal entries measure average squared response. Off-diagonal entries show whether two sources move the observed signals together."}</p>
    <div className="rp-sources">{inputs.map((v,i)=><span key={v.path}><b>S{i+1}</b> {v.path}</span>)}</div>
    <h3>Visibility across the full window</h3>
    <p>{r.summary.rank} of {inputs.length} directions exceed the numerical floor of {number(r.floor)}.
      {r.summary.rank<inputs.length?" At least one source combination is indistinguishable at this resolution. Add an independent signal.":" This applies only to these signals, scales and times."}</p>
    <div className="rp-spectrum">
      {r.spectrum.map(({gain:energy},i)=><div key={i}>
        <small>Mode {i+1}</small>
        <span><i style={{width:100*energy/(r.spectrum[0].gain||1)+"%"}}/></span>
        <b>{number(energy,true)}</b>
      </div>)}
    </div>
    <small>Root mean square response for each unit direction. A least visible combination of source scales follows.</small>
    <div className="rp-sources">{weak.vector.map((v,i)=><span key={i}><b>S{i+1}</b> {signed(v,"",true)}</span>)}</div>
  </div>;
}
