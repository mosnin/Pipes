import type { ObservedGraph } from "./aggregate";

/**
 * Designed against observed (ADR 0006 decision 5): what was designed but never
 * ran, and what ran but was never designed. Both sides are plain shapes of
 * node keys and directed edges, so the comparison is symmetric: swapping the
 * two shapes swaps the two reported sets.
 */

export type Shape = { nodes: string[]; edges: Array<[string, string]> };
export type Comparison = { designedOnly: Shape; observedOnly: Shape; both: Shape };

const edgeKey = ([a, b]: [string, string]) => `${a}\u0000${b}`;
const sortShape = (s: Shape): Shape => ({
  nodes: [...new Set(s.nodes)].sort(),
  edges: [...new Map(s.edges.map((e) => [edgeKey(e), e])).values()].sort((x, y) => (edgeKey(x) < edgeKey(y) ? -1 : edgeKey(x) > edgeKey(y) ? 1 : 0))
});

export function compareShapes(designed: Shape, observed: Shape): Comparison {
  const d = sortShape(designed);
  const o = sortShape(observed);
  const dn = new Set(d.nodes);
  const on = new Set(o.nodes);
  const de = new Set(d.edges.map(edgeKey));
  const oe = new Set(o.edges.map(edgeKey));
  return {
    designedOnly: { nodes: d.nodes.filter((n) => !on.has(n)), edges: d.edges.filter((e) => !oe.has(edgeKey(e))) },
    observedOnly: { nodes: o.nodes.filter((n) => !dn.has(n)), edges: o.edges.filter((e) => !de.has(edgeKey(e))) },
    both: { nodes: d.nodes.filter((n) => on.has(n)), edges: d.edges.filter((e) => oe.has(edgeKey(e))) }
  };
}

/**
 * The observed graph as a shape. Trace roots (`trace:` keys) stand for whole
 * executions, not steps, so they and their edges are left out; self edges
 * (a step repeating) are kept, as a designed loop is a self edge too.
 */
export function observedShape(g: ObservedGraph): Shape {
  const step = (k: string) => !k.startsWith("trace:");
  return { nodes: g.nodes.map((n) => n.key).filter(step), edges: g.edges.filter((e) => step(e.from) && step(e.to)).map((e) => [e.from, e.to]) };
}

/** A Pipes workflow (nodes and pipes) as a shape, with the same `node:` keys observations bind to. */
export function workflowShape(nodes: ReadonlyArray<{ id: string }>, pipes: ReadonlyArray<{ fromNodeId?: string; toNodeId?: string }>): Shape {
  return {
    nodes: nodes.map((n) => `node:${n.id}`),
    edges: pipes.filter((p) => p.fromNodeId && p.toNodeId).map((p) => [`node:${p.fromNodeId}`, `node:${p.toNodeId}`])
  };
}
