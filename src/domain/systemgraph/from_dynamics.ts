import { compile, type Compiled } from "@/domain/dynamics/compile";
import { references } from "@/domain/dynamics/expr";
import { createStepper, type StepInputs, type StepState } from "@/domain/dynamics/simulate";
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
 * - `outflow` becomes a material input marked `drain` (rule P3): the rate the outer flow drains the
 *   bound stock at, set outside the system, so it is subtracted.
 * - `info_out` becomes an information output: the bound variable's value.
 *   The readout must depend on state alone, so an output whose value depends,
 *   without passing through a stock or a delay, on an input is refused
 *   (`not_moore`).
 *
 * `held` is every stock plus the material in transit inside material delays,
 * so conservation (law L6) holds across a delay as well as across a stock.
 *
 * The update is the dynamics engine's own step (`createStepper`), the one
 * `simulate` loops over, so delays step exactly as they simulate and a test
 * holds the adapter to `simulate`.
 */

export type DynamicsState = StepState;

export type AdaptOptions = { method?: IntegrationMethod; dt?: number; seed?: number; overrides?: Record<string, number> };

export type Adapted = { system: System<DynamicsState> | null; problems: Problem[] };

const toDimensions = (u: Unit): Dimensions => Object.fromEntries([...u].sort(([a], [b]) => a.localeCompare(b)));

export function fromDynamics(node: SystemNode, opts: AdaptOptions = {}): Adapted {
  const refuse = (code: string, message: string): Adapted => ({ system: null, problems: [{ code, severity: "error", message, nodeId: node.id }] });
  if (!node.graph) return refuse("black_box", `${node.name} has no graph inside it to run.`);
  const graph: SystemGraph = node.graph;
  const { stepper, problems } = createStepper(graph, opts);
  if (!stepper) return { system: null, problems };
  const compiled = stepper.compiled;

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
  const outflow = node.ports.filter((p) => p.kind === "outflow");
  const infoOut = node.ports.filter((p) => p.kind === "info_out");
  for (const p of [...infoIn, ...inflow, ...outflow, ...infoOut]) if (!byId.has(p.binds)) return refuse("port_binding", `Port ${p.name} binds ${p.binds}, which is not in ${node.name}.`);
  for (const p of [...inflow, ...outflow]) if (byId.get(p.binds)?.kind !== "stock") return refuse("port_binding", `Port ${p.name} is material, so it binds a stock; ${p.binds} is not one.`);
  const inputBound = new Set(infoIn.map((p) => p.binds));

  // Moore check: walk an output's undelayed dependencies; stocks and delayed links are state and stop the walk.
  const computed = new Set(compiled.order);
  const delayedEdges = new Set(compiled.delays.map((d) => d.edgeId));
  const dependsOnInput = (start: string): boolean => {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      if (inputBound.has(id)) return true;
      if (!computed.has(id)) continue;
      const reads = compiled.reads.get(id);
      for (const r of references(compiled.equations.get(id)!)) {
        const edge = reads?.get(r);
        if (!edge || !delayedEdges.has(edge)) stack.push(r);
      }
    }
    return false;
  };
  for (const p of infoOut) if (dependsOnInput(p.binds)) return refuse("not_moore", `Output ${p.name} depends on an input in the same step; a readout may depend on state only. Put a stock or a delay between them.`);

  const rate = (p: { binds: string }) => multiply(unitOf(p.binds), raise(timeUnit, -1));
  const iface = {
    inputs: [...infoIn.map((p) => portType(p.id, "information", unitOf(p.binds))), ...inflow.map((p) => portType(p.id, "material", rate(p))), ...outflow.map((p): PortType => ({ ...portType(p.id, "material", rate(p)), drain: true }))],
    outputs: infoOut.map((p) => portType(p.id, "information", unitOf(p.binds)))
  };

  const dt = stepper.dt;
  const toInputs = (u: Signals | null): StepInputs => {
    const values: Record<string, number> = {};
    for (const p of infoIn) values[p.binds] = u ? Number(u[p.id]) : Number.NaN;
    if (!u || (!inflow.length && !outflow.length)) return { values };
    const rates: Record<string, number> = {};
    for (const p of inflow) rates[p.binds] = (rates[p.binds] ?? 0) + Number(u[p.id]);
    for (const p of outflow) rates[p.binds] = (rates[p.binds] ?? 0) - Number(u[p.id]);
    return { values, rates };
  };

  const system: System<DynamicsState> = {
    iface,
    initial: stepper.initial,
    readout(x) {
      const v = stepper.observe(x, toInputs(null), dt).values;
      return Object.fromEntries(infoOut.map((p) => [p.id, v[p.binds]]));
    },
    update(x, inputs) {
      return stepper.step(x, toInputs(inputs), dt).next;
    },
    // Material inside: every stock plus what is in transit inside material delays (law L6).
    // It adds stocks as they are, so it means one material when the model carries one.
    held(x) {
      let sum = stepper.held(x);
      for (let i = 0; i < stepper.stocks.length; i++) sum += x.stocks[i];
      return sum;
    }
  };
  return { system, problems };
}

/** The stocks in state order, so a caller can line the state up with `simulate`'s series. */
export function stockIds(node: SystemNode): string[] {
  const compiled: Compiled | null = node.graph ? compile(node.graph).compiled : null;
  return compiled ? [...compiled.stocks] : [];
}
