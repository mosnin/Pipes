import { compile } from "@/domain/dynamics/compile";
import { parse, print, renameVars } from "@/domain/dynamics/expr";
import type { GraphEdge, GraphNode, Problem, StockNode, SystemGraph } from "@/domain/dynamics/types";
import { parseUnit, sameUnit } from "@/domain/dynamics/units";

/**
 * Undirected composition (spec section 3.4): two models that draw on one
 * budget or one backlog share a stock rather than send messages. An open
 * model exposes some stocks as its feet; composing identifies feet of
 * different models as one stock (a pushout, after Baez et al.), and the
 * composite's equation for that stock is the sum of each model's flows into
 * and out of it. Law L7: composing and then deriving equations gives the same
 * equations as deriving each model and adding them on the shared stocks.
 *
 * Every other node keeps its own identity, renamed `<prefix>.<id>` the way
 * `flatten` names nested nodes, so nothing is merged by accident.
 */

export type OpenModel = { prefix: string; graph: SystemGraph; feet: readonly string[] };

/** One shared stock: its id in the composite, and the foot of each model it joins. */
export type Sharing = { id: string; feet: ReadonlyArray<{ model: number; stock: string }> };

/** A stock's equation as lists of flows in and out; a flow's as its printed expression. */
export type Equations = {
  stocks: Record<string, { inflows: string[]; outflows: string[] }>;
  flows: Record<string, string>;
};

function rewrite(expression: string, rename: (name: string) => string): string {
  try {
    return print(renameVars(parse(expression), rename));
  } catch {
    return expression;
  }
}

/** The rename each model's ids go through when composed. */
export function renamer(models: readonly OpenModel[], sharing: readonly Sharing[], model: number): (id: string) => string {
  const joined = new Map<string, string>();
  for (const s of sharing) for (const f of s.feet) if (f.model === model) joined.set(f.stock, s.id);
  const ids = new Set(models[model].graph.nodes.map((n) => n.id));
  return (id) => joined.get(id) ?? (ids.has(id) ? `${models[model].prefix}.${id}` : id);
}

export function composeShared(models: readonly OpenModel[], sharing: readonly Sharing[]): { graph: SystemGraph | null; problems: Problem[] } {
  const problems: Problem[] = [];
  const err = (code: string, message: string, nodeId?: string) => problems.push({ code, message, severity: "error", ...(nodeId ? { nodeId } : {}) });
  if (!models.length) return { graph: null, problems: [{ code: "no_models", severity: "error", message: "Compose at least one model." }] };
  const prefixes = new Set(models.map((m) => m.prefix));
  if (prefixes.size !== models.length) err("duplicate_prefix", "Each model needs its own prefix.");
  const timeUnit = models[0].graph.time.unit;
  for (const m of models) {
    if (m.graph.time.unit !== timeUnit) err("time_unit", `${m.prefix} runs in ${m.graph.time.unit} and ${models[0].prefix} in ${timeUnit}; shared stocks need one clock.`);
    if (m.graph.nodes.some((n) => n.kind === "system")) err("nested_system", `${m.prefix} holds a system node; flatten it before sharing stocks.`);
  }

  const used = new Set<string>();
  const merged = new Map<string, StockNode>();
  for (const s of sharing) {
    if (s.feet.length < 2) err("share_one", `Shared stock ${s.id} joins fewer than two feet.`);
    if (new Set(s.feet.map((f) => f.model)).size !== s.feet.length) err("share_same_model", `Shared stock ${s.id} joins two feet of one model.`);
    let first: StockNode | null = null;
    for (const f of s.feet) {
      const m = models[f.model];
      const key = `${f.model}:${f.stock}`;
      if (!m) {
        err("unknown_model", `Shared stock ${s.id} names model ${f.model}, which is not there.`);
        continue;
      }
      if (used.has(key)) err("foot_twice", `${m.prefix}.${f.stock} is shared twice.`);
      used.add(key);
      const node = m.graph.nodes.find((n) => n.id === f.stock);
      if (!node || node.kind !== "stock") {
        err("not_a_stock", `${m.prefix}.${f.stock} is not a stock.`, `${m.prefix}.${f.stock}`);
        continue;
      }
      if (!m.feet.includes(f.stock)) err("not_a_foot", `${m.prefix}.${f.stock} is not one of ${m.prefix}'s feet; only feet are shared.`, `${m.prefix}.${f.stock}`);
      const initial = rewrite(node.initial, renamer(models, sharing, f.model));
      if (!first) {
        first = { ...node, id: s.id, name: s.id, initial };
        continue;
      }
      const a = parseUnit(first.unit ?? "");
      const b = parseUnit(node.unit ?? "");
      if (!a || !b || !sameUnit(a, b)) err("unit_mismatch", `${m.prefix}.${f.stock} is in ${node.unit ?? "no unit"} and shared stock ${s.id} in ${first.unit ?? "no unit"}.`, s.id);
      if (initial !== first.initial) problems.push({ code: "initial_disagrees", severity: "warning", message: `${m.prefix}.${f.stock} starts at ${initial} and shared stock ${s.id} at ${first.initial}; the first is used.`, nodeId: s.id });
      if (node.nonNegative) first = { ...first, nonNegative: true };
    }
    if (first) merged.set(s.id, first);
  }
  if (problems.some((p) => p.severity === "error")) return { graph: null, problems };

  const nodes: GraphNode[] = [...merged.values()];
  const edges: GraphEdge[] = [];
  models.forEach((m, i) => {
    const rename = renamer(models, sharing, i);
    for (const n of m.graph.nodes) {
      const id = rename(n.id);
      if (merged.has(id)) continue;
      const name = `${m.prefix}: ${n.name}`;
      if (n.kind === "flow" || n.kind === "auxiliary") nodes.push({ ...n, id, name, equation: rewrite(n.equation, rename) });
      else if (n.kind === "stock") nodes.push({ ...n, id, name, initial: rewrite(n.initial, rename) });
      else if (n.kind === "agent") nodes.push({ ...n, id, name, rule: rewrite(n.rule, rename) });
      else nodes.push({ ...n, id, name } as GraphNode);
    }
    for (const e of m.graph.edges) edges.push({ ...e, id: `${m.prefix}.${e.id}`, from: rename(e.from), to: rename(e.to) });
  });
  const base = models[0].graph;
  return { graph: { ...base, nodes, edges, annotations: [] }, problems };
}

/** A model's equations, read from the dynamics compiler. Null when the model does not compile. */
export function deriveEquations(graph: SystemGraph): Equations | null {
  const { compiled } = compile(graph);
  if (!compiled) return null;
  const stocks: Equations["stocks"] = {};
  for (const s of compiled.stocks)
    stocks[s] = { inflows: (compiled.inflows.get(s) ?? []).map((f) => f.flow).sort(), outflows: [...(compiled.outflows.get(s) ?? [])].sort() };
  const flows: Equations["flows"] = {};
  for (const n of compiled.graph.nodes) if (n.kind === "flow") flows[n.id] = print(compiled.equations.get(n.id)!);
  return { stocks, flows };
}

/** Renames every id in a set of equations. */
export function renameEquations(eq: Equations, rename: (id: string) => string): Equations {
  const stocks: Equations["stocks"] = {};
  for (const [s, v] of Object.entries(eq.stocks)) stocks[rename(s)] = { inflows: v.inflows.map(rename).sort(), outflows: v.outflows.map(rename).sort() };
  const flows: Equations["flows"] = {};
  for (const [f, e] of Object.entries(eq.flows)) flows[rename(f)] = rewrite(e, rename);
  return { stocks, flows };
}

/** Adds equations: a stock that appears in several gets the union of their flows. */
export function addEquations(list: readonly Equations[]): Equations {
  const stocks: Equations["stocks"] = {};
  const flows: Equations["flows"] = {};
  for (const eq of list) {
    for (const [s, v] of Object.entries(eq.stocks)) {
      const cur = stocks[s] ?? { inflows: [], outflows: [] };
      stocks[s] = { inflows: [...cur.inflows, ...v.inflows].sort(), outflows: [...cur.outflows, ...v.outflows].sort() };
    }
    Object.assign(flows, eq.flows);
  }
  return { stocks, flows };
}
