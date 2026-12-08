"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { RunReport } from "@/domain/dynamics/report";
import { cn } from "@/lib/utils";
import { Term } from "./term";

const W = 1000;
const H = 100;

const fmt = (v: number) => {
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-2)) return v.toExponential(1);
  return String(+v.toPrecision(3));
};

/** The plot column: a fixed label gutter on the left, so the strip and every chart share one time axis. */
function Row({ gutter, children, className }: { gutter?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[3rem_minmax(0,1fr)] gap-2", className)}>
      <div className="t-micro flex flex-col justify-between text-right tabular-nums text-ink-3">{gutter}</div>
      {children}
    </div>
  );
}

/**
 * Behaviour over time, one small chart per variable so each keeps its own
 * scale and unit, under a strip of dominance phases. Choosing a phase marks
 * its loop in the diagram. Lines are drawn in SVG; every word is HTML, so
 * type stays the same size at any width.
 */
export function BehaviourChart({ run, variables, names, phase, onPhase }: { run: RunReport; variables: string[]; names: Map<string, string>; phase: number; onPhase: (i: number) => void }): ReactNode {
  const t0 = run.times[0] ?? 0;
  const t1 = run.times[run.times.length - 1] ?? 1;
  const span = t1 - t0 || 1;
  const x = (t: number) => ((t - t0) / span) * W;
  const pct = (t: number) => `${((t - t0) / span) * 100}%`;
  const chosen = run.dominance.phases[phase];
  return (
    <div className="flex flex-col gap-4">
      {run.dominance.phases.length ? (
        <div className="flex flex-col gap-2">
          <p className="t-micro text-muted-foreground">
            <Term id="loop-dominance">Dominant loop</Term>
          </p>
          <Row>
            <div className="flex h-7 overflow-hidden rounded-8 border border-border" aria-hidden="true">
              {run.dominance.phases.map((p, i) => (
                <div
                  key={`${p.loop}-${p.start}`}
                  style={{ width: pct(t0 + p.end - p.start) }}
                  className={cn("t-micro flex min-w-0 items-center justify-center overflow-hidden border-l border-border tabular-nums first:border-l-0", phase === i ? "bg-selected text-ink" : "bg-subtle text-ink-3")}
                >
                  {p.label}
                </div>
              ))}
            </div>
          </Row>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Dominant loop over time">
            {run.dominance.phases.map((p, i) => (
              <Button key={`${p.loop}-${p.start}`} size="xs" variant="ghost" aria-pressed={phase === i} onClick={() => onPhase(i)}>
                {`${p.label}, ${fmt(p.start)} to ${fmt(p.end)} ${run.timeUnit}`}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {variables.map((id, k) => {
        const values = run.series[id];
        if (!values) return null;
        let lo = Math.min(...values);
        let hi = Math.max(...values);
        if (hi - lo < 1e-9) {
          hi += Math.abs(hi) * 0.1 || 1;
          lo -= Math.abs(lo) * 0.1 || 1;
        }
        const y = (v: number) => (1 - (v - lo) / (hi - lo)) * H;
        const d = values.map((v, i) => `${i ? "L" : "M"} ${x(run.times[i]).toFixed(2)} ${y(v).toFixed(2)}`).join(" ");
        const mode = run.modes[id];
        const last = k === variables.length - 1;
        return (
          <figure key={id} className="m-0 flex flex-col gap-1">
            <figcaption className="t-caption flex items-baseline justify-between gap-3">
              <span className="truncate font-medium text-ink">{names.get(id) ?? id}</span>
              {mode ? (
                <Term id={mode.term} className="shrink-0 text-muted-foreground">
                  {mode.label}
                </Term>
              ) : null}
            </figcaption>
            <Row
              gutter={
                <>
                  <span>{fmt(hi)}</span>
                  <span>{fmt(lo)}</span>
                </>
              }
            >
              <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-24 w-full overflow-visible border-b border-l border-border" role="img" aria-label={`${names.get(id) ?? id} over time, ${fmt(values[0])} to ${fmt(values[values.length - 1])}`}>
                {chosen ? <rect x={x(chosen.start)} y={0} width={Math.max(1, x(chosen.end) - x(chosen.start))} height={H} className="fill-selected" /> : null}
                <path d={d} fill="none" strokeWidth={1.75} vectorEffect="non-scaling-stroke" strokeLinejoin="round" className={["stroke-series-1", "stroke-series-2", "stroke-series-3", "stroke-series-4"][k % 4]} />
              </svg>
            </Row>
            {last ? (
              <Row>
                <div className="t-micro flex justify-between tabular-nums text-ink-3">
                  <span>{fmt(t0)}</span>
                  <span>{`${fmt(t1)} ${run.timeUnit}`}</span>
                </div>
              </Row>
            ) : null}
          </figure>
        );
      })}
    </div>
  );
}
