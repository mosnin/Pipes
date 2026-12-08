import { parse, print, renameVars } from "./expr";
import type { GraphEdge, GraphNode, Problem, SystemGraph, SystemNode } from "./types";

/**
 * Replaces every expanded system node by its inner graph, joined through its
 * ports, so the whole model can be checked and simulated as one. Inner ids are
 * prefixed with the system's id and a dot (`market.demand`). An equation
 * outside reads a system's `info_out` port as `<system>.<port>`.
 *
 * A system node with no graph is a black box: it can be drawn and linked, but
 * a model that still holds one is not simulated.
 */

const prefix = (sys: string, id: string) => `${sys}.${id}`;

function rewrite(expression: string, rename: (name: string) => string): string {
  try {
    return print(renameVars(parse(expression), rename));
  } catch {
    // A broken equation stays as written; validation names it.
    return expression;
  }
}

export type Flattened = { graph: SystemGraph; problems: Problem[]; blackBoxes: string[] };

export function flatten(graph: SystemGraph): Flattened {
  const problems: Problem[] = [];
  const blackBoxes: string[] = [];
  const systems = new Map(graph.nodes.filter((n): n is SystemNode => n.kind === "system").map((n) => [n.id, n]));
  if (systems.size === 0) return { graph, problems, blackBoxes };

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  /** Outer names to inner names: `<system>.<port>` reads the port's bound variable. */
  const outerRename = new Map<string, string>();
  const inputFeeds = new Map<string, string[]>();

  for (const node of graph.nodes) {
    if (node.kind !== "system") {
      nodes.push(node);
      continue;
    }
    if (!node.graph) {
      blackBoxes.push(node.id);
      nodes.push(node);
      continue;
    }
    const inner = flatten(node.graph);
    for (const p of inner.problems) problems.push({ ...p, nodeId: p.nodeId ? prefix(node.id, p.nodeId) : node.id, edgeId: p.edgeId ? prefix(node.id, p.edgeId) : undefined });
    blackBoxes.push(...inner.blackBoxes.map((b) => prefix(node.id, b)));
    const innerIds = new Set(inner.graph.nodes.map((n) => n.id));
    const rename = (name: string) => (innerIds.has(name) ? prefix(node.id, name) : name);
    const innerById = new Map(inner.graph.nodes.map((n) => [n.id, n]));
    for (const port of node.ports) {
      const bound = innerById.get(port.binds);
      const ok =
        bound &&
        ((port.kind === "inflow" || port.kind === "outflow") ? bound.kind === "stock" : port.kind === "info_in" ? bound.kind === "auxiliary" || bound.kind === "constant" : bound.kind !== "cloud" && bound.kind !== "system");
      if (!ok) problems.push({ code: "port_binding", severity: "error", nodeId: node.id, message: `Port ${port.name} on ${node.name} must bind ${port.kind === "info_in" ? "an auxiliary or constant" : port.kind === "info_out" ? "a variable" : "a stock"} inside it.` });
      if (port.kind === "info_out") outerRename.set(`${node.id}.${port.id}`, prefix(node.id, port.binds));
    }
    for (const n of inner.graph.nodes) {
      const id = prefix(node.id, n.id);
      const name = `${node.name}: ${n.name}`;
      if (n.kind === "flow" || n.kind === "auxiliary") nodes.push({ ...n, id, name, equation: rewrite(n.equation, rename) });
      else if (n.kind === "stock") nodes.push({ ...n, id, name, initial: rewrite(n.initial, rename) });
      else if (n.kind === "agent") nodes.push({ ...n, id, name, rule: rewrite(n.rule, rename) });
      else nodes.push({ ...n, id, name } as GraphNode);
    }
    for (const e of inner.graph.edges) edges.push({ ...e, id: prefix(node.id, e.id), from: prefix(node.id, e.from), to: prefix(node.id, e.to) });
  }

  const resolve = (nodeId: string, portId: string | undefined, end: "from" | "to", edge: GraphEdge): string | null => {
    const sys = systems.get(nodeId);
    if (!sys) return nodeId;
    if (!sys.graph) return nodeId;
    const port = sys.ports.find((p) => p.id === portId);
    if (!port) return null;
    const wanted = edge.kind === "material" ? (end === "to" ? "inflow" : "outflow") : end === "to" ? "info_in" : "info_out";
    if (port.kind !== wanted) {
      problems.push({ code: "port_kind", severity: "error", edgeId: edge.id, message: `${edge.kind === "material" ? "A material" : "An information"} link ${end === "to" ? "into" : "out of"} ${sys.name} must use a ${wanted.replace("_", " ")} port, not ${port.name}.` });
      return null;
    }
    return prefix(sys.id, port.binds);
  };

  for (const e of graph.edges) {
    const from = resolve(e.from, e.fromPort, "from", e);
    const to = resolve(e.to, e.toPort, "to", e);
    if (!from || !to) continue;
    const { fromPort: _f, toPort: _t, ...rest } = e;
    const flatEdge = systems.get(e.from)?.graph || systems.get(e.to)?.graph ? { ...rest, from, to } : e;
    edges.push(flatEdge);
    if (e.kind === "information" && systems.get(e.to)?.graph) inputFeeds.set(to, [...(inputFeeds.get(to) ?? []), from]);
  }

  // An info_in port's bound variable takes the value linked in from outside.
  for (const [target, sources] of inputFeeds) {
    const i = nodes.findIndex((n) => n.id === target);
    const n = nodes[i];
    if (!n || (n.kind !== "auxiliary" && n.kind !== "constant")) continue;
    if (sources.length > 1) problems.push({ code: "port_fan_in", severity: "error", nodeId: target, message: `${n.name} is fed by ${sources.length} links through one port; a port takes one.` });
    nodes[i] = { id: n.id, name: n.name, kind: "auxiliary", ...(n.unit ? { unit: n.unit } : {}), equation: sources[0], ...(n.position ? { position: n.position } : {}) };
  }

  const renameOuter = (name: string) => outerRename.get(name) ?? name;
  const flat = nodes.map((n) => {
    if (n.id.includes(".") || outerRename.size === 0) return n;
    if (n.kind === "flow" || n.kind === "auxiliary") return { ...n, equation: rewrite(n.equation, renameOuter) };
    if (n.kind === "agent") return { ...n, rule: rewrite(n.rule, renameOuter) };
    if (n.kind === "stock") return { ...n, initial: rewrite(n.initial, renameOuter) };
    return n;
  });
  return { graph: { ...graph, nodes: flat, edges }, problems, blackBoxes };
}
