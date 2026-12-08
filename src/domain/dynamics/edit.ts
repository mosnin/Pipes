import type { GraphEdge, GraphNode, Position, SystemGraph } from "./types";

/**
 * Small, pure edits the editor makes to a graph. Each returns a new graph and
 * leaves its input alone, so undo is keeping the old value. None of them
 * validates: the engine does that, and a half-drawn model is allowed.
 */

export type AddableKind = "stock" | "auxiliary" | "constant" | "cloud" | "agent";

const NAMES: Record<AddableKind | "flow", string> = { stock: "Stock", auxiliary: "Auxiliary", constant: "Constant", cloud: "Cloud", agent: "Agent", flow: "Flow" };

/** A fresh id like `stock_3`, unique among the graph's nodes and edges. */
export function freshId(graph: SystemGraph, prefix: string): string {
  const taken = new Set([...graph.nodes.map((n) => n.id), ...graph.edges.map((e) => e.id)]);
  for (let i = 1; ; i++) if (!taken.has(`${prefix}_${i}`)) return `${prefix}_${i}`;
}

function fresh(kind: AddableKind | "flow", id: string, at: Position): GraphNode {
  const base = { id, name: kind === "cloud" ? "" : `${NAMES[kind]} ${id.split("_").pop()}`, position: at };
  switch (kind) {
    case "stock":
      return { ...base, kind, initial: "0" };
    case "flow":
      return { ...base, kind, equation: "0" };
    case "auxiliary":
      return { ...base, kind, equation: "0" };
    case "constant":
      return { ...base, kind, value: 1 };
    case "agent":
      return { ...base, kind, rule: "0" };
    case "cloud":
      return { ...base, kind };
  }
}

export function addNode(graph: SystemGraph, kind: AddableKind, at: Position): { graph: SystemGraph; id: string } {
  const id = freshId(graph, kind);
  return { graph: { ...graph, nodes: [...graph.nodes, fresh(kind, id, at)] }, id };
}

/** An information link, unsigned until someone marks it or a run signs it. */
export function addLink(graph: SystemGraph, from: string, to: string): { graph: SystemGraph; id: string | null } {
  if (from === to || graph.edges.some((e) => e.kind === "information" && e.from === from && e.to === to)) return { graph, id: null };
  const id = freshId(graph, "link");
  const edge: GraphEdge = { id, kind: "information", from, to, polarity: "?" };
  return { graph: { ...graph, edges: [...graph.edges, edge] }, id };
}

/**
 * A flow from one end to the other. An end that is not a stock or a cloud (a
 * place on the canvas) becomes a new cloud there, so a flow always has two.
 */
export function addFlow(graph: SystemGraph, from: string | Position, to: string | Position): { graph: SystemGraph; id: string } {
  let g = graph;
  const end = (e: string | Position): { id: string; at: Position } => {
    if (typeof e === "string") {
      const n = g.nodes.find((x) => x.id === e);
      if (n && (n.kind === "stock" || n.kind === "cloud")) return { id: n.id, at: n.position ?? { x: 0, y: 0 } };
      const at = n?.position ?? { x: 0, y: 0 };
      return end({ x: at.x, y: at.y + 90 });
    }
    const made = addNode(g, "cloud", e);
    g = made.graph;
    return { id: made.id, at: e };
  };
  const a = end(from);
  const b = end(to);
  const id = freshId(g, "flow");
  const flow = fresh("flow", id, { x: Math.round((a.at.x + b.at.x) / 2), y: Math.round((a.at.y + b.at.y) / 2) });
  const stock = g.nodes.find((n) => (n.id === b.id || n.id === a.id) && n.kind === "stock");
  if (flow.kind === "flow" && stock?.kind === "stock" && stock.unit) flow.unit = `${stock.unit}/${graph.time.unit}`;
  g = { ...g, nodes: [...g.nodes, flow] };
  const e1 = freshId(g, "pipe");
  g = { ...g, edges: [...g.edges, { id: e1, kind: "material", from: a.id, to: id }] };
  const e2 = freshId(g, "pipe");
  g = { ...g, edges: [...g.edges, { id: e2, kind: "material", from: id, to: b.id }] };
  return { graph: g, id };
}

export function moveNode(graph: SystemGraph, id: string, at: Position): SystemGraph {
  return { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, position: at } : n)) };
}

export function updateNode(graph: SystemGraph, id: string, patch: Partial<GraphNode>): SystemGraph {
  return { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? ({ ...n, ...patch, id: n.id, kind: n.kind } as GraphNode) : n)) };
}

export function updateEdge(graph: SystemGraph, id: string, patch: Partial<GraphEdge>): SystemGraph {
  return {
    ...graph,
    edges: graph.edges.map((e) => {
      if (e.id !== id) return e;
      const next = { ...e, ...patch, id: e.id, kind: e.kind, from: e.from, to: e.to };
      if (patch.delay === undefined && "delay" in patch) delete next.delay;
      return next;
    })
  };
}

/** Remove a node, every link touching it, and a flow's pipes with it. */
export function removeNode(graph: SystemGraph, id: string): SystemGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => n.id !== id),
    edges: graph.edges.filter((e) => e.from !== id && e.to !== id),
    annotations: graph.annotations.map((a) => (a.kind === "loop" ? { ...a, nodes: a.nodes.filter((n) => n !== id) } : a)).filter((a) => a.kind !== "loop" || a.nodes.length > 0)
  };
}

export function removeEdge(graph: SystemGraph, id: string): SystemGraph {
  return { ...graph, edges: graph.edges.filter((e) => e.id !== id) };
}
