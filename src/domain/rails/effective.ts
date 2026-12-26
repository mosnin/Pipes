import type { WorkflowRails } from "./types";

/** Preserve the workflow snapshot byte for byte. A loop may only tighten its execution limits. */
export function effectiveRails(base?: WorkflowRails, loop?: WorkflowRails): WorkflowRails | undefined {
  if (!loop) return base;
  const min = (a?: number, b?: number) => a === undefined ? b : b === undefined ? a : Math.min(a, b);
  return {
    budgets: {
      maxSteps: min(base?.budgets?.maxSteps, loop.budgets?.maxSteps),
      maxCostMicros: min(base?.budgets?.maxCostMicros, loop.budgets?.maxCostMicros),
      maxDurationMs: min(base?.budgets?.maxDurationMs, loop.budgets?.maxDurationMs)
    },
    concurrency: { maxActiveRuns: min(base?.concurrency?.maxActiveRuns, loop.concurrency?.maxActiveRuns) }
  };
}
