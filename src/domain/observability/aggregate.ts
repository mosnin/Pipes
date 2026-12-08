import type { BusEvent, Level, Observation, ObservationType } from "./trace";

/**
 * The observed graph (ADR 0006 decisions 4 and 5).
 *
 * Node keys: an observation bound to a node is keyed by that node (`node:<id>`);
 * an unbound one by its name (`name:<name>`), except an unbound trace root,
 * which stands for the whole execution rather than a step in it and is keyed
 * `trace:<name>`. Each observation therefore lands on exactly one key.
 *
 * Edges come from the trace, as Langfuse infers them: nesting (a parent to its
 * child) and timing (a child to the next sibling under the same parent, when
 * the first ends before the second starts). Bus lineage adds edges from the
 * node of the event that caused another to the node of the event it caused.
 * A step that repeats under one parent draws a self edge: a loop is a cycle.
 *
 * Everything is a sum of whole numbers over observations, and siblings are
 * ordered by (start, id), so the result does not depend on input order.
 */

export type Evidence = "trace" | "bus";

export type NodeStats = { key: string; count: number; errors: number; durationMs: number; costMicroUsd: number; types: Partial<Record<ObservationType, number>> };
export type EdgeStats = { from: string; to: string; evidence: Evidence; count: number };
export type ObservedGraph = { traces: number; observations: number; nodes: NodeStats[]; edges: EdgeStats[] };

export function keyOf(o: Observation): string {
  if (o.binding.nodeId) return `node:${o.binding.nodeId}`;
  return o.parentObservationId ? `name:${o.name}` : `trace:${o.name}`;
}

const busKey = (e: BusEvent) => (e.binding.nodeId ? `node:${e.binding.nodeId}` : `source:${e.source}`);
const durationOf = (o: Observation) => Date.parse(o.endTime) - Date.parse(o.startTime);
const order = (a: Observation, b: Observation) => (a.startTime < b.startTime ? -1 : a.startTime > b.startTime ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Parent to child, and each child to the next sibling it finished before, per trace. */
export function traceEdges(observations: readonly Observation[]): Array<{ from: Observation; to: Observation }> {
  const byId = new Map(observations.map((o) => [`${o.traceId}\u0000${o.id}`, o]));
  const children = new Map<string, Observation[]>();
  for (const o of observations) {
    const parentKey = o.parentObservationId ? `${o.traceId}\u0000${o.parentObservationId}` : `${o.traceId}\u0000`;
    const list = children.get(parentKey) ?? [];
    list.push(o);
    children.set(parentKey, list);
  }
  const out: Array<{ from: Observation; to: Observation }> = [];
  for (const [parentKey, list] of children) {
    const parent = byId.get(parentKey);
    list.sort(order);
    list.forEach((child, i) => {
      if (parent) out.push({ from: parent, to: child });
      const next = list[i + 1];
      if (next && child.endTime <= next.startTime) out.push({ from: child, to: next });
    });
  }
  return out;
}

export function aggregate(observations: readonly Observation[], busEvents: readonly BusEvent[] = []): ObservedGraph {
  const nodes = new Map<string, NodeStats>();
  for (const o of observations) {
    const key = keyOf(o);
    const n = nodes.get(key) ?? { key, count: 0, errors: 0, durationMs: 0, costMicroUsd: 0, types: {} };
    n.count += 1;
    if (o.level === "ERROR") n.errors += 1;
    n.durationMs += durationOf(o);
    n.costMicroUsd += o.costMicroUsd ?? 0;
    n.types[o.type] = (n.types[o.type] ?? 0) + 1;
    nodes.set(key, n);
  }
  const edges = new Map<string, EdgeStats>();
  const addEdge = (from: string, to: string, evidence: Evidence) => {
    const k = `${evidence}\u0000${from}\u0000${to}`;
    const e = edges.get(k) ?? { from, to, evidence, count: 0 };
    e.count += 1;
    edges.set(k, e);
  };
  for (const { from, to } of traceEdges(observations)) addEdge(keyOf(from), keyOf(to), "trace");
  const events = new Map(busEvents.map((e) => [e.id, e]));
  for (const e of busEvents) {
    const cause = e.causationid ? events.get(e.causationid) : undefined;
    if (cause && cause.id !== e.id) addEdge(busKey(cause), busKey(e), "bus");
  }
  return {
    traces: new Set(observations.map((o) => o.traceId)).size,
    observations: observations.length,
    nodes: [...nodes.values()].map((n) => ({ ...n, types: Object.fromEntries(Object.entries(n.types).sort(([a], [b]) => byText(a, b))) })).sort((a, b) => byText(a.key, b.key)),
    edges: [...edges.values()].sort((a, b) => byText(a.evidence, b.evidence) || byText(a.from, b.from) || byText(a.to, b.to))
  };
}

export type ExpandedNode = { id: string; key: string; name: string; type: ObservationType; level: Level; startTime: string; durationMs: number };

/** One trace, one node per call, in execution order: Langfuse's expanded view, loops unrolled. */
export function expandedView(observations: readonly Observation[], traceId: string): { nodes: ExpandedNode[]; edges: Array<{ from: string; to: string }> } {
  const own = observations.filter((o) => o.traceId === traceId).sort(order);
  return {
    nodes: own.map((o) => ({ id: o.id, key: keyOf(o), name: o.name, type: o.type, level: o.level, startTime: o.startTime, durationMs: durationOf(o) })),
    edges: traceEdges(own)
      .map(({ from, to }) => ({ from: from.id, to: to.id }))
      .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to))
  };
}

/** Observations that started in `[from, to)`; either end may be left open. */
export function inWindow(observations: readonly Observation[], window: { from?: string; to?: string }): Observation[] {
  const from = window.from ? Date.parse(window.from) : -Infinity;
  const to = window.to ? Date.parse(window.to) : Infinity;
  return observations.filter((o) => {
    const t = Date.parse(o.startTime);
    return t >= from && t < to;
  });
}
