import { compile } from "./compile";
import { classifyBehaviour, type BehaviourMode } from "./modes";
import { simulate } from "./simulate";
import type { SystemGraph } from "./types";

/**
 * Confidence building beyond the structure checks: extreme condition tests and
 * sensitivity analysis. Both only run the model; neither changes it.
 */

export type ExtremeFinding = { constant: string; value: number; kind: "diverged" | "negative_stock"; stock?: string; message: string };

const MAX_CONSTANTS = 24;

/** Each constant at zero and at ten times its value: stocks marked non-negative must stay so, and the run must finish. */
export function extremeConditions(graph: SystemGraph): { tested: number; findings: ExtremeFinding[] } {
  const { compiled } = compile(graph);
  if (!compiled) return { tested: 0, findings: [] };
  const findings: ExtremeFinding[] = [];
  const guarded = compiled.graph.nodes.filter((n) => n.kind === "stock" && n.nonNegative).map((n) => n.id);
  const constants = [...compiled.constants].slice(0, MAX_CONSTANTS);
  let tested = 0;
  for (const [id, base] of constants) {
    for (const value of [0, base === 0 ? 10 : base * 10]) {
      tested++;
      const run = simulate(graph, { overrides: { [id]: value } });
      if (run.status === "diverged") {
        findings.push({ constant: id, value, kind: "diverged", message: `With ${id} at ${value}, the run blows up.` });
        continue;
      }
      for (const s of guarded) {
        const min = Math.min(...(run.series[s] ?? [0]));
        if (min < -1e-9) findings.push({ constant: id, value, kind: "negative_stock", stock: s, message: `With ${id} at ${value}, ${s} goes below zero (${+min.toPrecision(4)}).` });
      }
    }
  }
  return { tested, findings };
}

export type SensitivityRow = { factor: number; value: number; final: number; peak: number; mode: BehaviourMode };

/** One constant scaled by each factor; how the focus variable ends, peaks and behaves. */
export function sensitivity(graph: SystemGraph, constant: string, focus: string, factors: number[] = [0.5, 0.75, 1, 1.25, 1.5]): SensitivityRow[] {
  const { compiled } = compile(graph);
  const base = compiled?.constants.get(constant);
  if (!compiled || base === undefined) return [];
  return factors.slice(0, 12).map((factor) => {
    const run = simulate(graph, { overrides: { [constant]: base * factor } });
    const series = run.series[focus] ?? [];
    return { factor, value: base * factor, final: series.at(-1) ?? Number.NaN, peak: series.length ? Math.max(...series) : Number.NaN, mode: classifyBehaviour(series) };
  });
}
