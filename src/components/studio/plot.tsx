"use client";

import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { Pulse } from "@/components/ui/icon";
import { describe } from "@/domain/studio/projection";
import { prettyUnit, unitOf } from "@/domain/studio/evaluate";
import { classifyBehaviour, MODE_LABEL } from "@/domain/dynamics/modes";
import { ink, number, reading, useSize, useStudio } from "./context";

type Domain = { lo: number; hi: number };

export function domain(values: number[]): Domain {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
  if (hi - lo < 1e-10) { const delta = Math.max(1, Math.abs(lo) * .1); lo -= delta; hi += delta; }
  return { lo, hi };
}

const ratio = (i: number, n: number) => i / Math.max(n - 1, 1);
const vertical = (n: number, { lo, hi }: Domain) => (hi - n) / (hi - lo);

export function poly(values: number[], d: Domain, width: number, height: number, offset = 0, top = 0) {
  // Keep both extrema of each pixel bin so short spikes don't disappear when zoomed out.
  const step = Math.max(1, Math.floor(values.length / width));
  const pts: string[] = [];
  const add = (i: number) => pts.push((offset + width * ratio(i, values.length)).toFixed(2) + "," + (top + height * vertical(values[i], d)).toFixed(2));
  for (let i = 0; i < values.length; i += step) {
    let a = i, b = i;
    for (let j = i + 1; j < i + step && j < values.length; j++) {
      if (values[j] < values[a]) a = j;
      if (values[j] > values[b]) b = j;
    }
    add(Math.min(a, b));
    if (a !== b) add(Math.max(a, b));
  }
  if (step > 1) add(values.length - 1);
  return pts.join(" ");
}

export function Spark({ values, index = 0 }: { values?: number[]; index?: number }) {
  return values?.length ? <svg viewBox="0 0 68 24" className="st-spark" aria-hidden="true" color={ink(index)}>
    <polyline points={poly(values, domain(values), 66, 18, 1, 3)} fill="none" stroke="currentColor" strokeWidth="1.35" />
  </svg> : null;
}

export function Timeline({ large = false, channel, compare }: { large?: boolean; channel?: string; compare?: string }) {
  const { a, report: r, step, seek, time, active, plot, change, reference } = useStudio();
  const ref = useRef<HTMLDivElement>(null);
  const size = useSize(ref, large ? 279 : 112);
  const key = channel ?? active;
  const series = r?.run.series[key];
  if (!r || !series?.length) return null;
  const { times } = r.run;
  const unit = unitOf(a, key);
  const second = compare && unitOf(a, compare) === unit ? r.run.series[compare] : undefined;
  const prior = reference?.run;
  const baseline = prior && prior.times[0] === times[0] && prior.times.at(-1) === times.at(-1) && prior.series[key];
  const d = domain(series.concat(second || [], baseline || []));
  const width = Math.max(180, size.w), height = Math.max(72, size.h);
  const left = large ? 74 : 58, top = 11;
  const dx = width - 26 - left, dy = height - 32;
  const x = left + dx * ratio(step, times.length), y = top + dy * vertical(series[step], d);
  const phases = large ? r.dominance?.phases ?? [] : [];
  const start = times[0], span = times[times.length - 1] - start;
  const ticks = large ? 4 : 2;
  const xticks = size.w > 580 ? 6 : 3;
  const label = describe(a, key);
  const options = [...a.variables].flatMap(([value, v]) => r.run.series[value] && (v.part.kind !== "constant" || value === key) ?
    [{ value, label: value === key ? label : (v.owner ? describe(a, v.owner) + " / " : "") + v.part.name }] : []);
  return <div className={"st-time" + (large ? " large" : "")}>
    <div className="st-timebar">
      <Pulse animate="none" />
      <Select size="sm" variant="quiet" aria-label="Chart variable" menuClassName="max-w-72" value={key} options={options} onValueChange={plot} />
      <span className="st-strong">{reading(series[step], unit)}</span>
      <span className="st-muted">at {number(time)} {a.book.time.unit}</span>
      <div className="grow" />
      {baseline && <span className="st-base-key">Baseline</span>}
      {second && <span className="st-second-key">{describe(a, compare!)}</span>}
      {!large && <SurfaceButton onClick={() => change("Behavior")} surface="studioMode">{MODE_LABEL[classifyBehaviour(series)]}</SurfaceButton>}
    </div>
    <div ref={ref} className="st-time-chart">
      <svg role="img" aria-label={label + " · " + MODE_LABEL[classifyBehaviour(series)] + " from " + reading(series[0], unit) + " to " + reading(series.at(-1), unit)}
        width="100%" height="100%" viewBox={"0 0 " + width + " " + height} preserveAspectRatio="none">
        {phases.map((p, i) => {
          const x = left + (p.start - start) / span * dx;
          const width = (p.end - p.start) / span * dx;
          return <g key={i}>
            <rect x={x} y={top} width={width} height={dy} fill={ink(p.polarity === "R" ? 2 : p.polarity === "B" ? 3 : 1)} opacity=".08" />
            {width > 30 && <text x={x + 5} y={top + 14}>{p.label}</text>}
          </g>;
        })}
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const y = top + dy * i / ticks;
          return <g key={i}>
            <line x1={left} x2={left + dx} y1={y} y2={y} stroke="var(--line-border)" strokeDasharray={i < ticks ? "3 3" : undefined} />
            <text x={left - 11} y={y + 3} textAnchor="end">{number(d.hi - i / ticks * (d.hi - d.lo), true)}</text>
          </g>;
        })}
        {Array.from({ length: xticks + 1 }, (_, i) =>
          <text key={i} x={left + i / xticks * dx} y={height - 5} textAnchor="middle">{number(start + span * i / xticks, true)}</text>)}
        {baseline && <polyline points={poly(baseline, d, dx, dy, left, top)} fill="none" stroke="var(--text-secondary)" strokeWidth={1.25} strokeDasharray="4 3" />}
        {second && <polyline points={poly(second, d, dx, dy, left, top)} fill="none" stroke={ink(2)} strokeWidth={1.45} />}
        <polyline points={poly(series, d, dx, dy, left, top)} fill="none" stroke="var(--info-text)" strokeWidth={1.65} strokeLinejoin="round" />
        <line x1={x} x2={x} y1={top} y2={top + dy} stroke="var(--text-tertiary)" strokeWidth=".8" />
        <circle cx={x} cy={y} r={3.75} fill="var(--info-text)" stroke="var(--surface-canvas)" />
      </svg>
      <Input density="compact" type="range" min={0} max={times.length - 1} step={1} value={step} aria-label="Simulation time"
        aria-valuetext={number(time) + " " + a.book.time.unit + ", " + label + " " + number(series[step]) + " " + prettyUnit(unit)}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const rect = e.currentTarget.getBoundingClientRect();
          seek(Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * (times.length - 1)));
        }}
        onChange={(e) => seek(+e.target.value)} />
    </div>
  </div>;
}
