import { compile, type Compiled } from "@/domain/dynamics/compile";
import { evaluate, references, type Ast } from "@/domain/dynamics/expr";
import { hashDraw, tableLookup } from "@/domain/dynamics/simulate";
import type { IntegrationMethod, Problem, SystemGraph, SystemNode } from "@/domain/dynamics/types";
import { multiply, parseUnit, raise, type Unit } from "@/domain/dynamics/units";
import type { Dimensions, PortType } from "./ports";
import type { Signals, System } from "./system";

/**
 * Adapts a system dynamics model (ADR 0004, `src/domain/dynamics`) into a
 * system (spec section 2): its stocks are the state, its system node's ports
 * are the interface, one step of `dt` is the update.
 *
 * - `info_in` becomes an information input: the bound auxiliary or constant
 *   takes the input's value for the step.
 * - `inflow` becomes a material input: a rate added to the bound stock.
 * - `info_out` becomes an information output: the bound variable's value.
 *   The readout must depend on state alone, so an output whose value depends,
 *   without passing through a stock, on an input is refused (`not_moore`).
 *
 * Two cases are refused for now and named so they can be added: models with
 * delays (`adapter_delay`), and `outflow` ports (`adapter_outflow`), whose
 * rate the dynamics layer sets from outside the system and so is an input in
 * disguise. The stepping mirrors `simulate` exactly (same evaluation order,
 * same draws, same Euler and RK4 arithmetic), and a test holds it to that.
 */

export type DynamicsState = { readonly step: number; readonly stocks: readonly number[] };

export type AdaptOptions = { method?: IntegrationMethod; dt?: number; seed?: number; overrides?: Record<string, number> };

export type Adapted = { system: System<DynamicsState> | null; problems: Problem[] };

const toDimensions = (u: Unit): Dimensions => Object.fromEntries([...u].sort(([a], [b]) => a.localeCompare(b)));

export function fromDynamics(node: SystemNode, opts: AdaptOptions = {}): Adapted {
  const refuse = (code: string, message: string): Adapted => ({ system: null, problems: [{ code, severity: "error", message, nodeId: node.id }] });
  if (!node.graph) return refuse("black_box", `${node.name} has no graph inside it to run.`);
  const graph: SystemGraph = node.graph;
  const { compiled, problems } = compile(graph);
  if (!compiled) return { system: null, problems };
  if (compiled.delays.length) return refuse("adapter_delay", `${node.name} has delays on its links; the adapter does not step delays yet.`);
  const outflow = node.ports.find((p) => p.kind === "outflow");
  if (outflow) return refuse("adapter_outflow", `${node.name}'s port ${outflow.name} is an outflow; the adapter does not take outflow ports yet.`);

  const byId = new Map(compiled.graph.nodes.map((n) => [n.id, n]));
  const unitOf = (id: string): Unit => {
    const n = byId.get(id);
    const text = n && "unit" in n ? n.unit : undefined;
    return (text ? parseUnit(text) : null) ?? new Map();
  };
  const timeUnit = compiled.timeUnit;
  const portType = (name: string, kind: PortType["kind"], unit: Unit): PortType => ({ name, kind, unit: toDimensions(unit), schema: { type: "number" } });

  const infoIn = node.ports.filter((p) => p.kind === "info_in");
  const inflow = node.ports.filter((p) => p.kind === "inflow");
  const infoOut = node.ports.filter((p) => p.kind === "info_out");
  for (const p of [...infoIn, ...inflow, ...infoOut]) if (!byId.has(p.binds)) return refuse("port_binding", `Port ${p.name} binds ${p.binds}, which is not in ${node.name}.`);
  const inputBound = new Set(infoIn.map((p) => p.binds));

  // Moore check: walk an output's undelayed dependencies; stocks are state and stop the walk.
  const computed = new Set(compiled.order);
  const dependsOnInput = (start: string): boolean => {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      if (inputBound.has(id)) return true;
      if (!computed.has(id)) continue;
      for (const r of references(compiled.equations.get(id)!)) stack.push(r);
    }
    return false;
  };
  for (const p of infoOut) if (dependsOnInput(p.binds)) return refuse("not_moore", `Output ${p.name} depends on an input in the same step; a readout may depend on state only. Put a stock between them.`);

  const iface = {
    inputs: [...infoIn.map((p) => portType(p.id, "information", unitOf(p.binds))), ...inflow.map((p) => portType(p.id, "material", multiply(unitOf(p.binds), raise(timeUnit, -1))))],
    outputs: infoOut.map((p) => portType(p.id, "information", unitOf(p.binds)))
  };

  const method = opts.method ?? graph.method;
  const dt = opts.dt && opts.dt > 0 ? opts.dt : graph.time.dt;
  const start = graph.time.start;
  const seed = opts.seed ?? graph.seed;
  const constants = new Map(compiled.constants);
  for (const [k, v] of Object.entries(opts.overrides ?? {})) if (constants.has(k) && Number.isFinite(v)) constants.set(k, v);
  const nodeIndex = new Map(compiled.graph.nodes.map((n, i) => [n.id, i]));
  const stockIndex = new Map(compiled.stocks.map((id, i) => [id, i]));
  const inflowIndex = inflow.map((p) => stockIndex.get(p.binds)!);

  const values = (state: Float64Array, t: number, step: number, inputs: Signals | null): Record<string, number> => {
    const v: Record<string, number> = {};
    for (const [id, c] of constants) v[id] = c;
    for (const [id, i] of stockIndex) v[id] = state[i];
    for (const p of infoIn) v[p.binds] = inputs ? Number(inputs[p.id]) : Number.NaN;
    for (const id of compiled.order) {
      if (inputBound.has(id)) continue;
      let x = evaluate(compiled.equations.get(id) as Ast, { time: t, dt, get: (name) => v[name] ?? Number.NaN, draw: (k) => hashDraw(seed, nodeIndex.get(id) ?? 0, step, k) });
      const table = compiled.tables.get(id);
      if (table) x = tableLookup(table, x);
      if (compiled.uniflows.has(id)) x = Math.max(0, x);
      v[id] = x;
    }
    return v;
  };

  const derivative = (v: Record<string, number>, inputs: Signals): Float64Array => {
    const d = new Float64Array(compiled.stocks.length);
    for (const [stock, i] of stockIndex) {
      let net = 0;
      for (const f of compiled.inflows.get(stock) ?? []) net += v[f.flow];
      for (const f of compiled.outflows.get(stock) ?? []) net -= v[f];
      d[i] = net;
    }
    inflow.forEach((p, j) => (d[inflowIndex[j]] += Number(inputs[p.id])));
    return d;
  };

  const initial = (): DynamicsState => {
    const known: Record<string, number> = Object.fromEntries(constants);
    const s = new Array<number>(compiled.stocks.length).fill(0);
    for (const id of compiled.initialOrder) {
      const x = evaluate(compiled.initials.get(id) as Ast, { time: start, dt, get: (n) => known[n] ?? Number.NaN, draw: (k) => hashDraw(seed, nodeIndex.get(id) ?? 0, -1, k) });
      known[id] = x;
      s[stockIndex.get(id)!] = x;
    }
    return { step: 0, stocks: s };
  };

  const system: System<DynamicsState> = {
    iface,
    initial: initial(),
    readout(x) {
      const v = values(Float64Array.from(x.stocks), start + x.step * dt, x.step, null);
      return Object.fromEntries(infoOut.map((p) => [p.id, v[p.binds]]));
    },
    update(x, inputs) {
      const k = x.step;
      const t = start + k * dt;
      const state = Float64Array.from(x.stocks);
      const k1 = derivative(values(state, t, k, inputs), inputs);
      let next: Float64Array;
      if (method === "euler") {
        next = state.map((v, i) => v + dt * k1[i]);
      } else {
        const at = (base: Float64Array, slope: Float64Array, h: number) => base.map((v, i) => v + h * slope[i]);
        const s2 = at(state, k1, dt / 2);
        const k2 = derivative(values(s2, t + dt / 2, k, inputs), inputs);
        const s3 = at(state, k2, dt / 2);
        const k3 = derivative(values(s3, t + dt / 2, k, inputs), inputs);
        const s4 = at(state, k3, dt);
        const k4 = derivative(values(s4, t + dt, k, inputs), inputs);
        next = state.map((v, i) => v + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      }
      return { step: k + 1, stocks: Array.from(next) };
    }
  };
  return { system, problems };
}

/** The stocks in state order, so a caller can line the state up with `simulate`'s series. */
export function stockIds(node: SystemNode): string[] {
  const compiled: Compiled | null = node.graph ? compile(node.graph).compiled : null;
  return compiled ? [...compiled.stocks] : [];
}
