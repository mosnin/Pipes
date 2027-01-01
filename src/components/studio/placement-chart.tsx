"use client";

import { useMemo, useRef, useState } from "react";
import { Action } from "@/components/cloud/ui";
import { Input } from "@/components/ui/input";
import type { PlacementResult } from "@/domain/studio/placement/search";
import { replay, type Alternative, type PlacementReplay } from "@/domain/studio/placement/replay";
import { saveFile, toggleList } from "./controls";
import { message, number, reading, useSize, useStudio } from "./context";
import { poly } from "./plot";
import { label, site } from "./placement-setup";

const tones = ["var(--info-text)", "var(--caution-text)", "var(--text-primary)", "var(--positive-text)", "var(--text-tertiary)"];
const signed = (v: number) => (v > 1e-12 ? "+" : "") + number(v);
const pct = (v: number) => number(100 * v, true) + "%";

function write(r: PlacementReplay) {
  const lines = [["time", ...r.curves.map((row) => label(row.index) + "_scaled_delta")].join(",")];
  r.times.forEach((t, j) => lines.push([t, ...r.curves.map((c) => c.delta[j])].join(",")));
  saveFile("fabric1-visibility.csv",lines.join("\n") + "\n","text/csv");
}

function History({ run, data }: { run: PlacementReplay; data: PlacementResult }) {
  const [at, seek] = useState(0);
  const outer = useRef<HTMLDivElement>(null);
  const { w } = useSize(outer, 194);
  const left = w < 400 ? 43 : 58, top = 16, width = Math.max(20, w - left - 14), height = w < 460 ? 134 : 182;
  const { curves, times, largest } = run;
  const index = Math.min(at, times.length - 1);
  const x = (i: number) => left + i * width / Math.max(1,times.length - 1);
  const tick = w < 440 ? 3 : 5;
  const high = Math.max(largest, 1e-12) * 1.08;
  const y = (v: number) => top + (1 - v / high) * height / 2;
  const lines = useMemo(() => [...curves].sort((a,b) => b.peak - a.peak || a.index - b.index).slice(0,8)
    .map((row, j) => ({ ...row, tone: tones[j % tones.length],
      points: poly(row.delta, { lo:-high, hi:high }, width, height, left, top) })), [curves, high, width, height, left]);
  return <>
    <div className="st-strip"><strong>{reading(times[index],data.system.unit)}</strong>
      <small>Change from baseline · % of scale · Replay {times.length} samples · Δt {number(run.step)}</small>
      <Action onClick={() => write(run)}>CSV</Action>
    </div>
    <div className="pc-figure" ref={outer}>
      <svg width="100%" height={top + height + 29} role="img" aria-label={"Perturbation over time for " + lines.length + " states"}>
        {[-1,-.5,0,.5,1].map((p) => <g key={p}>
          <path d={"M" + left + " " + y(p*largest) + "h" + width} stroke={p ? "var(--line-border)" : "var(--text-tertiary)"} strokeDasharray={p ? "2 4" : undefined} />
          <text x={left-8} y={y(p*largest)+4} textAnchor="end">{pct(p*largest)}</text>
        </g>)}
        {Array.from({length:tick+1},(_,j) => {
          const k = Math.round(j * (times.length - 1) / tick);
          return <text key={j} x={x(k)} y={top+height+19} textAnchor={j === tick ? "end" : j ? "middle" : "start"}>{number(times[k],true)}</text>;
        })}
        {lines.map((c,j) => <polyline key={c.index} points={c.points} stroke={c.tone} fill="none"
          strokeDasharray={c.seen ? "5 3" : j >= 5 ? "2 3" : undefined} strokeWidth="1.8" />)}
        <path d={"M" + x(index) + " " + top + "v" + height} stroke="var(--text-tertiary)" />
        {lines.map((c) => <circle key={c.index} cx={x(index)} cy={y(c.delta[index])} fill={c.tone} stroke="var(--surface-canvas)" r="3.4" />)}
      </svg>
      <Input density="compact" type="range" min={0} max={times.length-1} value={index}
        aria-label="Replay time" aria-valuetext={reading(times[index],data.system.unit)} onChange={(e) => seek(Number(e.target.value))}
        style={{ left:left - 7, width:width + 14, top, height }} />
    </div>
    <div className="pc-legend">{lines.map((c) => {
      const state = data.system.states[c.index];
      return <div key={c.index}>
        <span><i style={{ color:c.tone }} data-seen={c.seen} />{label(c.index)} · {site(data,c.index)}</span>
        <small>{c.seen ? "Measured" : "Unmeasured"}</small>
        <strong>{signed(c.delta[index] * state.scale)} {state.unit}</strong>
      </div>;
    })}</div>
    {curves.length > lines.length && <small>Showing the eight largest changes. The CSV includes every visible stock.</small>}
    <p data-warn={run.invalid || !run.converged}>Peak change {pct(run.largest)} · Measured {pct(run.observed)} · {run.converged ? "Two step sizes agree" : "Check step size"}
      {run.invalid && " · A nonnegative stock went below zero"}</p>
    <div className="st-strip"><h3>New limit breaches</h3><strong data-warn={!!run.breaches.length}>{run.breaches.length}</strong></div>
    {run.breaches.map((r) => <div key={r.index} className="pc-reading">
      <span>{r.name}<small>{r.path}</small></span><strong data-warn>{reading(r.value, r.unit)}</strong>
    </div>)}
    {!run.breaches.length && <small>No previously passing limit failed in this replay.</small>}
  </>;
}

export function Motion({ data, choice, lost }: { data: PlacementResult; choice: Alternative; lost?: string }) {
  const { a } = useStudio();
  const [amount, set] = useState(.1);
  const [value, put] = useState("10");
  const result = useMemo(() => {
    try { return { data: replay(a, data, choice, amount, lost) }; }
    catch (e) { return { issue:message(e) }; }
  }, [a,data,choice,amount,lost]);
  return <section className="st-block st-list">
    <div className="st-strip"><h3>Hidden change</h3>
      <form className="pc-amplitude" onSubmit={(e) => { e.preventDefault(); set(Math.sign(amount)*Number(value)/100); }}>
        <Input density="compact" type="number" aria-label="Change size in percent" value={value} min={.0001} max={100}
          step="any" required onChange={(e) => put(e.target.value)} /><span>%</span>
        <Action type="submit">Replay</Action>
      </form>
      {toggleList(["Positive","Negative"] as const, amount > 0 ? "Positive" : "Negative",
        (s) => set((s === "Positive" ? 1 : -1) * Math.abs(amount)), "Direction")}
    </div>
    {result.data ? <History run={result.data} data={data} /> : <p role="alert">{result.issue}</p>}
  </section>;
}
