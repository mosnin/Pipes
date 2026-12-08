import { ExpressionError, inferUnit, parse, references, type Ast } from "./expr";
import { flatten } from "./flatten";
import type { DelayOrder, GraphEdge, GraphNode, Problem, SystemGraph, TablePoint } from "./types";
import { formatUnit, multiply, parseUnit, sameUnit, type Unit } from "./units";

/**
 * Checks a system graph as system dynamics and, when it holds, compiles it for
 * simulation. Errors refuse: a model with any is not simulated. Warnings
 * advise. See ADR 0004 for which is which and why.
 */

export type DelayLink = { edgeId: string; kind: "information" | "material"; order: DelayOrder; time: number; from: string; to: string };

export type Compiled = {
  graph: SystemGraph;
  timeUnit: Unit;
  stocks: string[];
  /** Flows, auxiliaries and agents in an order where each one's undelayed inputs come first. */
  order: string[];
  equations: Map<string, Ast>;
  initials: Map<string, Ast>;
  initialOrder: string[];
  constants: Map<string, number>;
  tables: Map<string, TablePoint[]>;
  uniflows: Set<string>;
  delays: DelayLink[];
  /** For each node, how it reads each variable: through which link, and whether that link is delayed. */
  reads: Map<string, Map<string, string>>;
  /** Per stock: flows in (with the material link, for delays) and flows out. */
  inflows: Map<string, Array<{ flow: string; edgeId: string }>>;
  outflows: Map<string, string[]>;
  /** Flows that cross the model boundary: from a cloud (+) or into one (-). */
  boundary: Array<{ flow: string; edgeId: string; sign: 1 | -1 }>;
};

export type CompileResult = { problems: Problem[]; compiled: Compiled | null; flat: SystemGraph; blackBoxes: string[] };

const VALUED = new Set(["stock", "flow", "auxiliary", "constant", "agent"]);
const COMPUTED = new Set(["flow", "auxiliary", "agent"]);

function expressionOf(n: GraphNode): string | null {
  if (n.kind === "flow" || n.kind === "auxiliary") return n.equation;
  if (n.kind === "agent") return n.rule;
  return null;
}

/** Strongly connected components (Tarjan), iterative so deep graphs do not overflow. */
export function stronglyConnected(ids: string[], next: (id: string) => string[]): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  for (const root of ids) {
    if (idx.has(root)) continue;
    const work: Array<{ v: string; i: number; succ: string[] }> = [{ v: root, i: 0, succ: next(root) }];
    idx.set(root, index);
    low.set(root, index++);
    stack.push(root);
    onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1];
      if (frame.i < frame.succ.length) {
        const w = frame.succ[frame.i++];
        if (!idx.has(w)) {
          idx.set(w, index);
          low.set(w, index++);
          stack.push(w);
          onStack.add(w);
          work.push({ v: w, i: 0, succ: next(w) });
        } else if (onStack.has(w)) low.set(frame.v, Math.min(low.get(frame.v)!, idx.get(w)!));
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1].v;
          low.set(parent, Math.min(low.get(parent)!, low.get(frame.v)!));
        }
        if (low.get(frame.v) === idx.get(frame.v)) {
          const comp: string[] = [];
          let w: string;
          do {
            w = stack.pop()!;
            onStack.delete(w);
            comp.push(w);
          } while (w !== frame.v);
          out.push(comp);
        }
      }
    }
  }
  return out;
}

export function compile(input: SystemGraph): CompileResult {
  const { graph, problems: flatProblems, blackBoxes } = flatten(input);
  const problems: Problem[] = [...flatProblems];
  const err = (code: string, message: string, at: { nodeId?: string; edgeId?: string } = {}) => problems.push({ code, message, severity: "error", ...at });
  const warn = (code: string, message: string, at: { nodeId?: string; edgeId?: string } = {}) => problems.push({ code, message, severity: "warning", ...at });

  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const name = (id: string) => byId.get(id)?.name ?? id;
  for (const b of blackBoxes) err("black_box", `${name(b)} is a system with no graph inside it yet. Draw its graph, or remove it, to simulate.`, { nodeId: b });

  const timeUnit = parseUnit(graph.time.unit) ?? new Map([[graph.time.unit, 1]]);

  // Links.
  const incoming = new Map<string, GraphEdge[]>();
  const outgoing = new Map<string, GraphEdge[]>();
  for (const e of graph.edges) {
    incoming.set(e.to, [...(incoming.get(e.to) ?? []), e]);
    outgoing.set(e.from, [...(outgoing.get(e.from) ?? []), e]);
    const from = byId.get(e.from)!;
    const to = byId.get(e.to)!;
    if (!from || !to) continue;
    if (from.kind === "system" || to.kind === "system") continue;
    if (e.kind === "material") {
      const ok = (from.kind === "flow" && (to.kind === "stock" || to.kind === "cloud")) || ((from.kind === "stock" || from.kind === "cloud") && to.kind === "flow");
      if (!ok) err("material_endpoint", `A material link joins a stock or cloud to a flow. ${from.name} to ${to.name} is not one.`, { edgeId: e.id });
      if (e.delay && from.kind !== "flow") err("material_delay_side", `Put the delay on the link from the flow into ${to.name}'s receiving stock or sink.`, { edgeId: e.id });
      if (e.polarity && e.polarity !== "?") warn("material_polarity", "A material link takes its polarity from its direction: + into a stock, - out of one. The declared polarity is ignored.", { edgeId: e.id });
    } else {
      if (from.kind === "cloud") err("cloud_information", `${from.name} is outside the model boundary and has no value to read.`, { edgeId: e.id });
      if (to.kind === "stock") err("stock_information_input", `${to.name} is a stock: only flows change it. Link ${from.name} to one of its flows instead.`, { edgeId: e.id });
      if (to.kind === "constant") err("constant_input", `${to.name} is a constant and reads nothing. Make it an auxiliary to compute it.`, { edgeId: e.id });
      if (to.kind === "cloud") err("cloud_information", `${to.name} is a source or sink and reads nothing.`, { edgeId: e.id });
    }
  }

  // Flows run between stocks and clouds.
  const inflows = new Map<string, Array<{ flow: string; edgeId: string }>>();
  const outflows = new Map<string, string[]>();
  const boundary: Compiled["boundary"] = [];
  for (const n of graph.nodes) {
    if (n.kind !== "flow") continue;
    const ins = (incoming.get(n.id) ?? []).filter((e) => e.kind === "material");
    const outs = (outgoing.get(n.id) ?? []).filter((e) => e.kind === "material");
    if (ins.length !== 1 || outs.length !== 1) {
      err("flow_unconnected", `${n.name} must run from exactly one stock or cloud to exactly one stock or cloud.`, { nodeId: n.id });
      continue;
    }
    const src = byId.get(ins[0].from)!;
    const dst = byId.get(outs[0].to)!;
    if (src.kind === "cloud" && dst.kind === "cloud") err("flow_between_clouds", `${n.name} runs from a cloud to a cloud, so it changes nothing in the model.`, { nodeId: n.id });
    if (src.kind === "stock") outflows.set(src.id, [...(outflows.get(src.id) ?? []), n.id]);
    if (src.kind === "cloud") boundary.push({ flow: n.id, edgeId: outs[0].id, sign: 1 });
    if (dst.kind === "stock") inflows.set(dst.id, [...(inflows.get(dst.id) ?? []), { flow: n.id, edgeId: outs[0].id }]);
    if (dst.kind === "cloud" && src.kind !== "cloud") boundary.push({ flow: n.id, edgeId: outs[0].id, sign: -1 });
    // Units along the pipe.
    const su = src.kind === "stock" && src.unit ? parseUnit(src.unit) : null;
    const du = dst.kind === "stock" && dst.unit ? parseUnit(dst.unit) : null;
    if (su && du && !sameUnit(su, du)) err("material_unit_mismatch", `${n.name} carries material from ${src.name} (${(src as { unit?: string }).unit}) to ${dst.name} (${(dst as { unit?: string }).unit}). A material link cannot change units.`, { nodeId: n.id });
    const fu = n.unit ? parseUnit(n.unit) : null;
    const stockUnit = su ?? du;
    if (fu && stockUnit && !sameUnit(fu, multiply(stockUnit, timeUnit, -1))) err("flow_unit", `${n.name} is in ${n.unit}, but it fills or drains ${formatUnit(stockUnit)}, so it must be ${formatUnit(multiply(stockUnit, timeUnit, -1))}.`, { nodeId: n.id });
  }

  // Units declared.
  const units = new Map<string, Unit>();
  let unitless = 0;
  for (const n of graph.nodes) {
    if (!VALUED.has(n.kind)) continue;
    const declared = (n as { unit?: string }).unit;
    if (!declared) {
      unitless++;
      continue;
    }
    const u = parseUnit(declared);
    if (!u) err("bad_unit", `${n.name}'s unit "${declared}" cannot be read. Write units like people, people/week or 1/week.`, { nodeId: n.id });
    else units.set(n.id, u);
  }
  if (unitless) warn("no_unit", `${unitless} variable${unitless === 1 ? " has" : "s have"} no unit, so ${unitless === 1 ? "its" : "their"} equations are not unit checked.`);

  // Equations: parse, read only what is linked in, balance units.
  const equations = new Map<string, Ast>();
  const reads = new Map<string, Map<string, string>>();
  const tables = new Map<string, TablePoint[]>();
  const constants = new Map<string, number>();
  const uniflows = new Set<string>();
  for (const n of graph.nodes) {
    if (n.kind === "constant") constants.set(n.id, n.value);
    if (n.kind === "flow" && n.nonNegative) uniflows.add(n.id);
    if (n.kind === "auxiliary" && n.table) tables.set(n.id, n.table);
    const source = expressionOf(n);
    if (source === null) continue;
    let ast: Ast;
    try {
      ast = parse(source);
    } catch (e) {
      err("bad_equation", `${n.name}: ${e instanceof ExpressionError ? e.message : "the equation cannot be read."}`, { nodeId: n.id });
      continue;
    }
    equations.set(n.id, ast);
    const linked = new Map<string, string>();
    for (const e of incoming.get(n.id) ?? []) if (e.kind === "information") linked.set(e.from, e.id);
    const used = references(ast);
    const myReads = new Map<string, string>();
    for (const v of used) {
      const target = byId.get(v);
      if (!target || !VALUED.has(target.kind)) {
        err("unknown_variable", `${n.name} reads "${v}", which is not a variable in this model.`, { nodeId: n.id });
        continue;
      }
      const edge = linked.get(v);
      if (!edge) {
        if (n.kind === "agent") err("agent_unseen_input", `${n.name} is an agent and sees only its information links, but its rule reads ${target.name}. Draw the link or drop it from the rule.`, { nodeId: n.id });
        else err("unlinked_reference", `${n.name} reads ${target.name} with no information link drawn. Draw the link so the loop it makes is visible.`, { nodeId: n.id });
        continue;
      }
      myReads.set(v, edge);
    }
    for (const [from, edgeId] of linked) if (!used.has(from)) warn("unused_link", `${name(from)} is linked to ${n.name} but its equation does not read it.`, { edgeId });
    reads.set(n.id, myReads);
    if (n.kind === "auxiliary" && n.table) continue;
    const declared = units.get(n.id);
    if (!declared) continue;
    const found: string[] = [];
    const inferred = inferUnit(ast, (v) => units.get(v) ?? null, timeUnit, found);
    for (const f of found) err("unit_mismatch", `${n.name}: ${f}`, { nodeId: n.id });
    if ("u" in inferred && !sameUnit(inferred.u, declared)) err("unit_mismatch", `${n.name} is declared in ${formatUnit(declared)} but its equation gives ${formatUnit(inferred.u)}.`, { nodeId: n.id });
  }

  // Agents set something.
  for (const n of graph.nodes) {
    if (n.kind !== "agent") continue;
    const sets = (outgoing.get(n.id) ?? []).filter((e) => e.kind === "information" && ["flow", "auxiliary"].includes(byId.get(e.to)?.kind ?? ""));
    if (!sets.length) err("agent_sets_nothing", `${n.name} is a decision rule but sets no flow or auxiliary. Link it to what it decides.`, { nodeId: n.id });
  }

  // Initial values read constants and other stocks.
  const initials = new Map<string, Ast>();
  for (const n of graph.nodes) {
    if (n.kind !== "stock") continue;
    try {
      const ast = parse(n.initial);
      for (const v of references(ast)) {
        const k = byId.get(v)?.kind;
        if (k !== "constant" && k !== "stock") err("initial_reads", `${n.name}'s initial value may read constants and other stocks only, not ${name(v)}.`, { nodeId: n.id });
      }
      initials.set(n.id, ast);
      if (units.get(n.id)) {
        const found: string[] = [];
        const u = inferUnit(ast, (v) => units.get(v) ?? null, timeUnit, found);
        for (const f of found) err("unit_mismatch", `${n.name}'s initial value: ${f}`, { nodeId: n.id });
        if ("u" in u && !sameUnit(u.u, units.get(n.id)!)) err("unit_mismatch", `${n.name} is in ${formatUnit(units.get(n.id)!)} but its initial value gives ${formatUnit(u.u)}.`, { nodeId: n.id });
      }
    } catch (e) {
      err("bad_equation", `${n.name}'s initial value: ${e instanceof ExpressionError ? e.message : "cannot be read."}`, { nodeId: n.id });
    }
  }
  const stockIds = graph.nodes.filter((n) => n.kind === "stock").map((n) => n.id);
  const initDeps = (id: string) => [...references(initials.get(id) ?? { t: "num", v: 0 })].filter((v) => byId.get(v)?.kind === "stock");
  const initialOrder: string[] = [];
  for (const comp of stronglyConnected(stockIds, initDeps)) {
    if (comp.length > 1 || initDeps(comp[0]).includes(comp[0])) err("initial_cycle", `The initial values of ${comp.map(name).join(", ")} depend on each other.`, { nodeId: comp[0] });
    initialOrder.push(...comp);
  }

  // Delays.
  const delays: DelayLink[] = [];
  for (const e of graph.edges) {
    if (!e.delay) continue;
    delays.push({ edgeId: e.id, kind: e.kind, order: e.delay.order, time: e.delay.time, from: e.from, to: e.to });
    const stages = e.delay.order === "pipeline" ? 1 : e.delay.order;
    if (e.delay.order === "pipeline" ? e.delay.time < graph.time.dt : graph.time.dt > e.delay.time / stages / 2) warn("dt_too_large", `The delay on ${name(e.from)} to ${name(e.to)} is short for a step of ${graph.time.dt}. Halve dt until results stop changing.`, { edgeId: e.id });
  }
  const delayed = new Set(delays.map((d) => d.edgeId));

  // No loop of simultaneous equations: every loop needs a stock or a delay.
  const computed = graph.nodes.filter((n) => COMPUTED.has(n.kind)).map((n) => n.id);
  const deps = (id: string) => [...(reads.get(id) ?? new Map())].filter(([v, edgeId]) => COMPUTED.has(byId.get(v)?.kind ?? "") && !delayed.has(edgeId)).map(([v]) => v);
  const order: string[] = [];
  for (const comp of stronglyConnected(computed, deps)) {
    if (comp.length > 1 || deps(comp[0]).includes(comp[0])) err("algebraic_loop", `${comp.map(name).join(", ")} depend on each other at the same instant with no stock in the loop. Add a stock or a delay to the loop.`, { nodeId: comp[0] });
    order.push(...comp);
  }

  const errors = problems.filter((p) => p.severity === "error");
  return {
    problems,
    flat: graph,
    blackBoxes,
    compiled: errors.length
      ? null
      : { graph, timeUnit, stocks: stockIds, order, equations, initials, initialOrder, constants, tables, uniflows, delays, reads, inflows, outflows, boundary }
  };
}

export function validate(graph: SystemGraph): Problem[] {
  return compile(graph).problems;
}
