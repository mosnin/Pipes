import { flatten } from "./flatten";
import type { SimulationResult } from "./simulate";
import type { AgentNode, SystemGraph } from "./types";

/**
 * Agents as decision rules. An agent node sees only what its information links
 * bring it (bounded rationality, enforced when the model is checked) and sets
 * the flows and auxiliaries it links to. In simulation its `rule` stands in for
 * it. Outside simulation, an agent bound to a workflow is handed the same
 * observation as a run input, so the real agent decides from exactly what the
 * model says it can see.
 */

export type AgentSummary = {
  id: string;
  name: string;
  rule: string;
  reads: Array<{ id: string; name: string; delayed: boolean }>;
  sets: Array<{ id: string; name: string }>;
  binding?: AgentNode["binding"];
};

export function agentSummaries(graph: SystemGraph): AgentSummary[] {
  const { graph: flat } = flatten(graph);
  const byId = new Map(flat.nodes.map((n) => [n.id, n]));
  return flat.nodes
    .filter((n): n is AgentNode => n.kind === "agent")
    .map((a) => ({
      id: a.id,
      name: a.name,
      rule: a.rule,
      reads: flat.edges.filter((e) => e.kind === "information" && e.to === a.id).map((e) => ({ id: e.from, name: byId.get(e.from)?.name ?? e.from, delayed: Boolean(e.delay) })),
      sets: flat.edges.filter((e) => e.kind === "information" && e.from === a.id).map((e) => ({ id: e.to, name: byId.get(e.to)?.name ?? e.to })),
      ...(a.binding ? { binding: a.binding } : {})
    }));
}

export type AgentObservation = {
  agentId: string;
  time: number;
  timeUnit: string;
  /** Exactly the values on the agent's information links, as it would see them (delayed where the link is). */
  sees: Record<string, { name: string; value: number; unit?: string }>;
  decides: string[];
};

/** What an agent sees at step `k` of a run, and nothing more. */
export function agentObservation(graph: SystemGraph, agentId: string, run: SimulationResult, k = run.times.length - 1): AgentObservation | null {
  const { graph: flat } = flatten(graph);
  const agent = flat.nodes.find((n) => n.id === agentId && n.kind === "agent");
  if (!agent || !run.times.length) return null;
  const byId = new Map(flat.nodes.map((n) => [n.id, n]));
  const step = Math.max(0, Math.min(k, run.times.length - 1));
  const sees: AgentObservation["sees"] = {};
  for (const e of flat.edges) {
    if (e.kind !== "information" || e.to !== agentId) continue;
    const source = byId.get(e.from);
    const value = e.delay && run.delayed[e.id] ? run.delayed[e.id][step] : run.series[e.from]?.[step];
    if (value === undefined) continue;
    sees[e.from] = { name: source?.name ?? e.from, value, ...((source as { unit?: string })?.unit ? { unit: (source as { unit?: string }).unit } : {}) };
  }
  return { agentId, time: run.times[step], timeUnit: flat.time.unit, sees, decides: flat.edges.filter((e) => e.kind === "information" && e.from === agentId).map((e) => e.to) };
}
