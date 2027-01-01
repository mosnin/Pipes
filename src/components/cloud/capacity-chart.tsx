"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import type { CapacityReport } from "@/domain/cloud/capacity";
import { Action, cost, duration, Section } from "./ui";

export function CapacityChart({ report }: { report: CapacityReport }) {
  const { designs, targetMs, selected, closest, inputs } = report;
  const focus = Math.max(0, designs.findIndex((d) => d.size === (selected ?? closest)?.size));
  const [cursor, choose] = useState(focus);
  const point = designs[cursor];
  if (designs.length < 2) return null;
  const max = Math.max(targetMs, ...designs.map((d) => d.p95Ms), 1);
  const minSlots = designs[0].size;
  const maxSlots = designs.at(-1)!.size;
  const x = (size: number) => (size - minSlots) / (maxSlots - minSlots);
  const y = (value: number) => 1 - value / max;
  const path = designs.map(({ size, p95Ms }) => [x(size) * 1000, y(p95Ms) * 118].join(",")).join(" ");
  function select(ratio: number) {
    let best = 0;
    for (let i = 1; i < designs.length; i++) {
      if (Math.abs(x(designs[i].size) - ratio) < Math.abs(x(designs[best].size) - ratio)) best = i;
    }
    choose(best);
  }
  return <Section title="P95 by staffing level" actions={cursor !== focus &&
    <Action onClick={() => choose(focus)}>{selected ? "Selected plan" : "Closest plan"}</Action>}>
    <div className="capacity-curve">
      <div className="capacity-cursor" aria-live="polite">
        <strong>{point.size} {point.size === 1 ? "slot" : "slots"}</strong>
        <span>{duration(point.p95Ms)} P95</span>
        <span>{point.met} / {inputs.projects} on time</span>
        {!!point.price && <span>{cost(point.price)} reserved</span>}
      </div>
      <div className="capacity-plot">
        <div className="capacity-ticks"><span>{duration(max)}</span><span>{duration(max / 2)}</span><span>0 s</span></div>
        <div className="capacity-series">
          <svg aria-hidden="true" preserveAspectRatio="none" viewBox="0 0 1000 118">
            <line x1="0" x2="1000" y1="59" y2="59" stroke="var(--line-hairline)" />
            <line x1="0" x2="1000" y1={y(targetMs) * 118} y2={y(targetMs) * 118} stroke="var(--text-tertiary)" strokeDasharray="5 5" />
            <polyline points={path} fill="none" stroke="var(--text-primary)" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="capacity-mark" style={{ left: x(point.size) * 100 + "%" }}>
            <span style={{ top: y(point.p95Ms) * 100 + "%" }} />
          </div>
          <Input density="compact" type="range" min={0} max={designs.length - 1} step={1} value={cursor} aria-label="Inspect staffing level"
            aria-valuetext={point.size + " slots, P95 " + duration(point.p95Ms) + ", " + point.met + " on time"}
            onPointerMove={(e) => {
              if (e.pointerType !== "mouse") return;
              const rect = e.currentTarget.getBoundingClientRect();
              select((e.clientX - rect.left) / rect.width);
            }}
            onChange={(e) => choose(Number(e.target.value))} />
        </div>
        <div className="capacity-axis"><span>{minSlots} {minSlots === 1 ? "slot" : "slots"}</span>
          <span>Target {duration(targetMs)}</span><span>{maxSlots} slots</span></div>
      </div>
    </div>
  </Section>;
}
