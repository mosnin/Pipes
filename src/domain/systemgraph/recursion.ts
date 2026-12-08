import type { SystemNode as DynamicsSystemNode } from "@/domain/dynamics/types";
import { sameInterface, type Interface, type WireProblem } from "./ports";
import { createInstantiator, templateProblems, type Template } from "./templates";
import { validateDiagram, type Diagram, type Source as BoxSource } from "./wiring";

/**
 * The system graph and its recursion (spec section 4). A system graph is a
 * wiring diagram whose boxes are system nodes, addressed by id. Each node has
 * an interface and exactly one of:
 *
 * - `behaviour`: a primitive (a dynamics model, a workflow, an agent, an
 *   external product, or an opaque box not described yet);
 * - `expansion`: a system graph drawn inline, whose outer interface is the node's;
 * - `ref`: another system in the workspace, by id, used as this node's expansion;
 * - `instance`: a template at a depth (see templates.ts).
 *
 * Flattening expands every node down to primitives; by law L4 (section 3.3) a
 * graph and its flattening behave the same, so any node can be opened at any
 * depth and stays consistent with the level above. A flattened primitive is
 * named by its path of node ids joined with dots, the way the dynamics layer
 * names nested nodes (`market.demand`).
 */

export type VsmRole = "s1" | "s2" | "s3" | "s3_audit" | "s4" | "s5";

export type Behaviour =
  | { kind: "dynamics"; model: DynamicsSystemNode }
  | { kind: "workflow"; workflowId: string; versionId?: string }
  | { kind: "agent"; agentId: string }
  | { kind: "external"; product: string }
  | { kind: "opaque" };

export type InstanceRef = { template: string; depth: number } | { template: string; minus: number };

type NodeBase = { id: string; name: string; iface: Interface; role?: VsmRole };
export type SgNode = NodeBase & ({ behaviour: Behaviour } | { expansion: SgGraph } | { ref: string } | { instance: InstanceRef });

export type SgSource = { node: string; port: string } | { outer: string };
export type SgTap = { node: string; port: string };

export type SgGraph = {
  outer: Interface;
  nodes: readonly SgNode[];
  /** Node id to its input ports' sources. */
  inputs: Readonly<Record<string, Readonly<Record<string, SgSource>>>>;
  /** Outer output port to the node output it reads. */
  outputs: Readonly<Record<string, SgTap>>;
};

/** Everything a graph may point at: other systems' graphs and the templates. */
export type Library = { systems: Readonly<Record<string, SgGraph>>; templates: Readonly<Record<string, Template>> };

export const EMPTY_LIBRARY: Library = { systems: {}, templates: {} };

export type GraphProblem = { code: string; severity: "error" | "warning"; message: string; path?: string };

export const SG_NODE_ID = /^[a-z][a-z0-9_]{0,63}$/;

const isOuter = (s: SgSource): s is { outer: string } => "outer" in s;

/** The S2 diagram of one level of a graph: boxes in node order. */
export function toDiagram(g: SgGraph): Diagram {
  const index = new Map(g.nodes.map((n, i) => [n.id, i]));
  const map = (s: SgSource): BoxSource => (isOuter(s) ? s : { box: index.get(s.node) ?? -1, port: s.port });
  return {
    outer: g.outer,
    boxes: g.nodes.map((n) => n.iface),
    inputs: g.nodes.map((n) => Object.fromEntries(Object.entries(g.inputs[n.id] ?? {}).map(([p, s]) => [p, map(s)]))),
    outputs: Object.fromEntries(Object.entries(g.outputs).map(([p, t]) => [p, { box: index.get(t.node) ?? -1, port: t.port }]))
  };
}

/** One level opened: what a node stands for. */
export type Opened = { behaviour: Behaviour } | { graph: SgGraph } | { missing: string };

export function createOpener(lib: Library) {
  const instantiate = createInstantiator(lib.templates);
  return (n: SgNode): Opened => {
    if ("behaviour" in n) return { behaviour: n.behaviour };
    if ("expansion" in n) return { graph: n.expansion };
    if ("ref" in n) return lib.systems[n.ref] ? { graph: lib.systems[n.ref] } : { missing: `system ${n.ref}` };
    if ("depth" in n.instance) return instantiate(n.instance.template, n.instance.depth) ?? { missing: `template ${n.instance.template}` };
    return { missing: `a depth for template ${n.instance.template}` };
  };
}

/** Which other systems and templates a graph points at, at any inline depth. */
export function dependencies(g: SgGraph): { systems: Set<string>; templates: Set<string> } {
  const systems = new Set<string>();
  const templates = new Set<string>();
  const walk = (h: SgGraph) => {
    for (const n of h.nodes) {
      if ("ref" in n) systems.add(n.ref);
      if ("instance" in n) templates.add(n.instance.template);
      if ("expansion" in n) walk(n.expansion);
    }
  };
  walk(g);
  return { systems, templates };
}

/** The reference relation of a library, as `sys:<id>` and `tpl:<id>` vertices. Template self uses are not edges. */
export function referenceGraph(lib: Library): Map<string, Set<string>> {
  const edges = new Map<string, Set<string>>();
  const add = (from: string, g: SgGraph, self?: string) => {
    const deps = dependencies(g);
    edges.set(from, new Set([...[...deps.systems].map((s) => `sys:${s}`), ...[...deps.templates].filter((t) => t !== self).map((t) => `tpl:${t}`)]));
  };
  for (const [id, g] of Object.entries(lib.systems)) add(`sys:${id}`, g);
  for (const [id, t] of Object.entries(lib.templates)) add(`tpl:${id}`, t.body, id);
  return edges;
}

function reaches(edges: ReadonlyMap<string, ReadonlySet<string>>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const v = stack.pop()!;
    if (v === to) return true;
    if (seen.has(v)) continue;
    seen.add(v);
    for (const w of edges.get(v) ?? []) stack.push(w);
  }
  return false;
}

/**
 * Rule R1: would making system `from` refer to system `to` let a system
 * contain itself? True when `to` already reaches `from` (or is it).
 */
export function wouldCycle(lib: Library, from: string, to: string): boolean {
  return reaches(referenceGraph(lib), `sys:${to}`, `sys:${from}`);
}

/** Every vertex on a reference cycle (R1 violations in a stored library). */
export function referenceCycles(lib: Library): string[] {
  const edges = referenceGraph(lib);
  return [...edges.keys()].filter((v) => [...(edges.get(v) ?? [])].some((w) => reaches(edges, w, v))).sort();
}

const describeBox = (ids: readonly string[]) => (message: string) => message.replace(/\b([Bb])ox (\d+)\b/g, (_m, b: string, k: string) => `${b === "B" ? "Node" : "node"} ${ids[Number(k)] ?? k}`);

/**
 * Checks a graph and everything inline in it: node ids, wiring (rules P1, P2
 * through S2's diagram check), each expansion fits its node's interface,
 * references and templates exist, and the library has no reference cycle.
 * Referenced systems and templates are checked where they are stored, not
 * re-checked at every use.
 */
export function validateGraph(g: SgGraph, lib: Library = EMPTY_LIBRARY): GraphProblem[] {
  const problems: GraphProblem[] = [];
  const open = createOpener(lib);
  const walk = (h: SgGraph, path: string) => {
    const ids = h.nodes.map((n) => n.id);
    const seen = new Set<string>();
    for (const id of ids) {
      if (!SG_NODE_ID.test(id)) problems.push({ code: "node_id", severity: "error", message: `Node id ${JSON.stringify(id)} must be lower case letters, digits and underscores, starting with a letter.`, path });
      if (seen.has(id)) problems.push({ code: "duplicate_node", severity: "error", message: `Two nodes are named ${id}.`, path });
      seen.add(id);
    }
    for (const nodeId of Object.keys(h.inputs)) if (!seen.has(nodeId)) problems.push({ code: "unknown_node", severity: "error", message: `Wiring names node ${nodeId}, which is not in the graph.`, path });
    const rename = describeBox(ids);
    for (const p of validateDiagram(toDiagram(h)) as WireProblem[]) problems.push({ code: p.code, severity: p.severity, message: rename(p.message), path });
    for (const n of h.nodes) {
      const at = path ? `${path}.${n.id}` : n.id;
      const opened = open(n);
      if ("missing" in opened) {
        problems.push({ code: "missing_reference", severity: "error", message: `${n.name} points at ${opened.missing}, which does not exist.`, path: at });
        continue;
      }
      if ("graph" in opened && !sameInterface(opened.graph.outer, n.iface)) problems.push({ code: "expansion_interface", severity: "error", message: `What ${n.name} expands into does not have ${n.name}'s interface.`, path: at });
      if ("expansion" in n) walk(n.expansion, at);
    }
  };
  walk(g, "");
  const known = new Set(Object.keys(lib.templates));
  for (const t of Object.values(lib.templates)) for (const p of templateProblems(t, known)) problems.push({ code: p.code, severity: "error", message: p.message });
  for (const v of referenceCycles(lib)) problems.push({ code: "R1", severity: "error", message: `Rule R1: ${v.replace(":", " ")} contains itself through its references.` });
  return problems;
}

/** A flattened graph: primitive boxes by path, wired to each other and to the outer ports. */
export type FlatSource = { path: string; port: string } | { outer: string };
/** `depth` counts the path's segments, so it is the same however the graph was expanded. */
export type FlatBox = { path: string; depth: number; iface: Interface; behaviour: Behaviour | null };
export type Flat = {
  outer: Interface;
  /** Primitives, or, when flattening stops at a depth, the collapsed nodes at that depth (`behaviour: null`). */
  boxes: FlatBox[];
  inputs: Array<Record<string, FlatSource>>;
  outputs: Record<string, { path: string; port: string }>;
};

export class FlattenError extends Error {}

type Instance = { graph: SgGraph; prefix: string; parent: Instance | null; nodeInParent: string | null; children: Map<string, Instance> };

/**
 * Flattens a graph. With `maxDepth`, nodes at that depth (top-level nodes are
 * depth 1) are kept as boxes rather than opened: the level-k view. Wires are
 * resolved through every expansion: a wire into an expanded node goes to the
 * inner input its outer port feeds, and a wire out of one comes from the
 * inner output its outer port reads.
 */
export function flattenGraph(g: SgGraph, lib: Library = EMPTY_LIBRARY, opts: { maxDepth?: number; maxBoxes?: number } = {}): Flat {
  const maxDepth = opts.maxDepth ?? Number.POSITIVE_INFINITY;
  const maxBoxes = opts.maxBoxes ?? 200_000;
  const open = createOpener(lib);
  const boxes: FlatBox[] = [];
  const owners: Array<{ inst: Instance; node: SgNode }> = [];

  const build = (graph: SgGraph, prefix: string, depth: number, parent: Instance | null, nodeInParent: string | null): Instance => {
    if (depth > 64) throw new FlattenError("The graph nests deeper than 64 levels; a reference probably contains itself.");
    const inst: Instance = { graph, prefix, parent, nodeInParent, children: new Map() };
    for (const n of graph.nodes) {
      const path = prefix + n.id;
      const opened = open(n);
      if ("missing" in opened) throw new FlattenError(`${path} points at ${opened.missing}, which does not exist.`);
      if ("graph" in opened && depth < maxDepth) inst.children.set(n.id, build(opened.graph, `${path}.`, depth + 1, inst, n.id));
      else {
        if (boxes.length >= maxBoxes) throw new FlattenError(`Flattening stopped at ${maxBoxes} primitives.`);
        boxes.push({ path, depth: path.split(".").length, iface: n.iface, behaviour: "behaviour" in opened ? opened.behaviour : null });
        owners.push({ inst, node: n });
      }
    }
    return inst;
  };
  const root = build(g, "", 1, null, null);

  const resolveOut = (inst: Instance, node: string, port: string): { path: string; port: string } => {
    for (let guard = 0; guard < 128; guard++) {
      const child = inst.children.get(node);
      if (!child) return { path: inst.prefix + node, port };
      const tap = child.graph.outputs[port];
      if (!tap) throw new FlattenError(`${inst.prefix}${node} has no inner output for ${port}.`);
      inst = child;
      node = tap.node;
      port = tap.port;
    }
    throw new FlattenError("An output resolves through more than 128 levels.");
  };
  const resolveIn = (inst: Instance, source: SgSource): FlatSource => {
    for (let guard = 0; guard < 128; guard++) {
      if (!isOuter(source)) return resolveOut(inst, source.node, source.port);
      if (!inst.parent) return source;
      const fed = inst.parent.graph.inputs[inst.nodeInParent!]?.[source.outer];
      if (!fed) throw new FlattenError(`${inst.prefix.slice(0, -1)} input ${source.outer} has no source.`);
      inst = inst.parent;
      source = fed;
    }
    throw new FlattenError("An input resolves through more than 128 levels.");
  };

  const inputs = owners.map(({ inst, node }) => Object.fromEntries(node.iface.inputs.map((p) => {
    const s = inst.graph.inputs[node.id]?.[p.name];
    if (!s) throw new FlattenError(`${inst.prefix}${node.id} input ${p.name} has no source.`);
    return [p.name, resolveIn(inst, s)];
  })));
  const outputs = Object.fromEntries(g.outer.outputs.map((p) => {
    const t = g.outputs[p.name];
    if (!t) throw new FlattenError(`Outer output ${p.name} reads nothing.`);
    return [p.name, resolveOut(root, t.node, t.port)];
  }));
  return { outer: g.outer, boxes, inputs, outputs };
}

/** The S2 diagram of a flattened graph, boxes in the order flattening found them. */
export function flatToDiagram(f: Flat): Diagram {
  const index = new Map(f.boxes.map((b, i) => [b.path, i]));
  const map = (s: FlatSource): BoxSource => ("outer" in s ? s : { box: index.get(s.path)!, port: s.port });
  return {
    outer: f.outer,
    boxes: f.boxes.map((b) => b.iface),
    inputs: f.inputs.map((w) => Object.fromEntries(Object.entries(w).map(([p, s]) => [p, map(s)]))),
    outputs: Object.fromEntries(Object.entries(f.outputs).map(([p, t]) => [p, { box: index.get(t.path)!, port: t.port }]))
  };
}

/**
 * Expands one node in place: its children join the graph as `<node>.<child>`
 * and the wires are reconnected through its outer ports. Rule R2:
 * `flattenGraph(expand(G, v)) = flattenGraph(G)`.
 */
export function expand(g: SgGraph, nodeId: string, lib: Library = EMPTY_LIBRARY): SgGraph {
  const k = g.nodes.findIndex((n) => n.id === nodeId);
  if (k < 0) throw new FlattenError(`There is no node ${nodeId} to expand.`);
  const opened = createOpener(lib)(g.nodes[k]);
  if (!("graph" in opened)) throw new FlattenError(`${nodeId} is a primitive; there is nothing inside it to show.`);
  const h = opened.graph;
  const inner = (id: string) => `${nodeId}.${id}`;
  const fromOuter = (s: SgSource): SgSource => {
    if (isOuter(s) || s.node !== nodeId) return s;
    const tap = h.outputs[s.port];
    if (!tap) throw new FlattenError(`${nodeId} has no inner output for ${s.port}.`);
    return { node: inner(tap.node), port: tap.port };
  };
  const fromInner = (s: SgSource): SgSource => {
    if (!isOuter(s)) return { node: inner(s.node), port: s.port };
    const fed = g.inputs[nodeId]?.[s.outer];
    if (!fed) throw new FlattenError(`${nodeId} input ${s.outer} has no source.`);
    return fromOuter(fed);
  };
  const mapWires = (w: Readonly<Record<string, SgSource>>, f: (s: SgSource) => SgSource) => Object.fromEntries(Object.entries(w).map(([p, s]) => [p, f(s)]));
  const inputs: Record<string, Record<string, SgSource>> = {};
  for (const n of g.nodes) if (n.id !== nodeId) inputs[n.id] = mapWires(g.inputs[n.id] ?? {}, fromOuter);
  for (const n of h.nodes) inputs[inner(n.id)] = mapWires(h.inputs[n.id] ?? {}, fromInner);
  return {
    outer: g.outer,
    nodes: [...g.nodes.slice(0, k), ...h.nodes.map((n) => ({ ...n, id: inner(n.id) })), ...g.nodes.slice(k + 1)],
    inputs,
    outputs: Object.fromEntries(Object.entries(g.outputs).map(([p, t]) => [p, fromOuter(t) as SgTap]))
  };
}
