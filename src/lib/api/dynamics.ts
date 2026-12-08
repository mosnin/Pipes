import { normalizeGraph, type SimulateOptions, type SystemGraph } from "@/domain/dynamics";
import { RunError } from "@/domain/runs/engine";

/** Run options from an untrusted body: only numbers and the two methods pass. */
export function readRunOptions(body: Record<string, unknown>): SimulateOptions {
  const overrides = body.overrides && typeof body.overrides === "object" ? Object.fromEntries(Object.entries(body.overrides as Record<string, unknown>).filter(([, v]) => typeof v === "number" && Number.isFinite(v))) : undefined;
  return {
    ...(body.method === "euler" || body.method === "rk4" ? { method: body.method } : {}),
    ...(typeof body.dt === "number" ? { dt: body.dt } : {}),
    ...(typeof body.stop === "number" ? { stop: body.stop } : {}),
    ...(overrides ? { overrides: overrides as Record<string, number> } : {})
  };
}

export function readGraph(input: unknown): SystemGraph {
  const result = normalizeGraph(input);
  if (!result.ok) throw new RunError("bad_request", result.problems.join(" "));
  return result.graph;
}
