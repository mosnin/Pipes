import fc from "fast-check";
import type { GraphEdge, GraphNode, SystemGraph } from "@/domain/dynamics/types";
import { emptyGraph } from "@/domain/dynamics";
import type { Interface, PortType, Schema } from "@/domain/systemgraph/ports";
import type { Signals, System, Value } from "@/domain/systemgraph/system";
import type { Diagram, Source } from "@/domain/systemgraph/wiring";
import type { OpenModel } from "@/domain/systemgraph/shared_stock";
import type { SgGraph, SgNode, SgSource } from "@/domain/systemgraph/recursion";

/**
 * Generators for the system graph laws (spec section 3.3): random finite
 * state Moore machines, random legal wiring diagrams with a given outer
 * interface, and random stock and flow models. Each draws from a seeded
 * generator so a failing case replays from fast-check's seed alone.
 */

export type Rng = { int(lo: number, hi: number): number; pick<T>(xs: readonly T[]): T; chance(p: number): boolean };

/** mulberry32: small, fast, and the same everywhere. */
export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  return { int, pick: (xs) => xs[int(0, xs.length - 1)], chance: (p) => next() < p };
}

export const seeds = fc.integer({ min: 1, max: 2 ** 31 - 1 });

/** The port types random machines use. Few, so random wiring finds matches. */
const LABEL: Schema = { type: "label", values: ["a", "b", "c"] };
const SHAPES: ReadonlyArray<Omit<PortType, "name">> = [
  { kind: "information", unit: {}, schema: LABEL },
  { kind: "information", unit: { tasks: 1 }, schema: { type: "number" } },
  { kind: "control", unit: {}, schema: { type: "boolean" } },
  { kind: "evaluation", unit: {}, schema: { type: "number" } }
];
export const MATERIAL: Omit<PortType, "name"> = { kind: "material", unit: { tasks: 1, week: -1 }, schema: { type: "number" } };

const sameShape = (a: Omit<PortType, "name">, b: Omit<PortType, "name">) => a.kind === b.kind && a.schema.type === b.schema.type && Object.keys(a.unit).join() === Object.keys(b.unit).join();

type Draft = { inputs: PortType[]; outputs: PortType[] };

/**
 * A random legal diagram whose outer interface is `outer`. Every material
 * source is consumed exactly once, so conservation (law L6) is exact; other
 * inputs read a random source of their type.
 */
export function randomDiagram(r: Rng, outer: Interface, maxBoxes = 3): Diagram {
  const n = r.int(1, maxBoxes);
  const boxes: Draft[] = Array.from({ length: n }, () => ({ inputs: [], outputs: [] }));
  const inputs: Array<Record<string, Source>> = Array.from({ length: n }, () => ({}));
  const outputs: Record<string, { box: number; port: string }> = {};
  const fresh = (list: PortType[], prefix: string) => `${prefix}${list.length}`;
  const addOut = (b: number, shape: Omit<PortType, "name">) => {
    const name = fresh(boxes[b].outputs, "o");
    boxes[b].outputs.push({ ...shape, name });
    return name;
  };
  const addIn = (b: number, shape: Omit<PortType, "name">, source: Source) => {
    const name = fresh(boxes[b].inputs, "i");
    boxes[b].inputs.push({ ...shape, name });
    inputs[b][name] = source;
  };

  // Outer outputs: each read from a new output of a random box.
  for (const o of outer.outputs) {
    const b = r.int(0, n - 1);
    outputs[o.name] = { box: b, port: addOut(b, o) };
  }
  // Free information outputs.
  for (let b = 0; b < n; b++) for (let j = r.int(0, 2); j > 0; j--) addOut(b, r.pick(SHAPES));
  // Material: each outer material input feeds exactly one new box input; some inner transfers.
  for (const p of outer.inputs) if (p.kind === "material") addIn(r.int(0, n - 1), p, { outer: p.name });
  for (let j = r.int(0, 2); j > 0; j--) {
    const a = r.int(0, n - 1);
    const b = r.int(0, n - 1);
    addIn(b, MATERIAL, { box: a, port: addOut(a, MATERIAL) });
  }
  // Information inputs: each reads a random source of its shape, made if missing.
  for (let b = 0; b < n; b++)
    for (let j = r.int(0, 3); j > 0; j--) {
      const shape = r.pick(SHAPES);
      const candidates: Source[] = [
        ...outer.inputs.filter((p) => p.kind !== "material" && sameShape(p, shape)).map((p) => ({ outer: p.name })),
        ...boxes.flatMap((box, k) => box.outputs.filter((p) => p.kind !== "material" && sameShape(p, shape)).map((p) => ({ box: k, port: p.name })))
      ];
      const source: Source = candidates.length && r.chance(0.85) ? r.pick(candidates) : (() => {
        const k = r.int(0, n - 1);
        return { box: k, port: addOut(k, shape) };
      })();
      addIn(b, shape, source);
    }
  return { outer, boxes, inputs, outputs };
}

/** A random outer interface. */
export function randomInterface(r: Rng): Interface {
  const ports = (prefix: string, max: number, material: boolean) => {
    const out: PortType[] = [];
    for (let j = r.int(0, max); j > 0; j--) out.push({ name: `${prefix}${out.length}`, ...r.pick(SHAPES) });
    if (material && r.chance(0.5)) out.push({ name: `${prefix}${out.length}`, ...MATERIAL });
    return out;
  };
  const inputs = ports("x", 2, true);
  // Sometimes an outer drain too: material taken out from outside (rule P3).
  if (r.chance(0.3)) inputs.push({ name: `x${inputs.length}`, ...MATERIAL, drain: true });
  return { inputs, outputs: ports("y", 2, true) };
}

export const diagrams = (maxBoxes = 3) => seeds.map((s) => randomDiagram(rng(s), randomInterface(rng(s ^ 0x5bd1e995)), maxBoxes));

/** A deterministic hash of a value to a small integer, for table lookups. */
function code(v: Value): number {
  if (typeof v === "number") return Math.abs(Math.floor(v * 7)) % 97;
  if (typeof v === "boolean") return v ? 1 : 2;
  if (typeof v === "string") return [...v].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7);
  return Object.values(v).reduce<number>((h, x) => (h * 17 + code(x)) % 997, 3);
}

export type MachineState = { q: number; stock: number };

/**
 * A random finite state Moore machine with interface `iface`: `q` moves by a
 * random table indexed by state and a hash of the inputs; information outputs
 * read a random table on `q`; it holds a stock that material inputs fill and
 * material outputs drain. Material ports carry rates per unit time (spec
 * section 3.3, L6): each material output is a state-dependent fraction of the
 * stock per unit time, and one step of `dt` moves the stock by `dt` times
 * inflow minus outflow. The shares sum to at most 0.5, so `dt` up to 2 keeps
 * the stock from going below zero.
 */
export function randomMachine(r: Rng, iface: Interface, dt = 1): System<MachineState> {
  const m = r.int(1, 5);
  const K = 11;
  const next = Array.from({ length: m }, () => Array.from({ length: K }, () => r.int(0, m - 1)));
  const materialOut = iface.outputs.filter((p) => p.kind === "material");
  const share = Array.from({ length: m }, () => r.int(0, 50) / (100 * Math.max(1, materialOut.length)));
  const table = Array.from({ length: m }, () =>
    iface.outputs.map((p): Value => {
      if (p.schema.type === "label") return r.pick(p.schema.values);
      if (p.schema.type === "boolean") return r.chance(0.5);
      return r.int(-20, 20) / 4;
    })
  );
  return {
    iface,
    initial: { q: r.int(0, m - 1), stock: r.int(0, 40) },
    update(x, u) {
      let h = x.q;
      let flow = 0;
      for (const p of iface.inputs) {
        h = (h * 13 + code(u[p.name])) % 1_000_003;
        if (p.kind === "material") flow += (p.drain ? -1 : 1) * (u[p.name] as number);
      }
      const out = materialOut.length * x.stock * share[x.q];
      return { q: next[x.q][h % K], stock: x.stock + dt * (flow - out) };
    },
    readout(x) {
      return Object.fromEntries(iface.outputs.map((p, j) => [p.name, p.kind === "material" ? x.stock * share[x.q] : table[x.q][j]]));
    },
    held: (x) => x.stock
  };
}

/** A random input sequence for an interface: values drawn from each port's schema. */
export function randomInputs(r: Rng, iface: Interface, length: number): Signals[] {
  const value = (p: PortType): Value => {
    if (p.kind === "material") return r.int(0, 12) / 4;
    if (p.schema.type === "label") return r.pick(p.schema.values);
    if (p.schema.type === "boolean") return r.chance(0.5);
    return r.int(-40, 40) / 8;
  };
  return Array.from({ length }, () => Object.fromEntries(iface.inputs.map((p) => [p.name, value(p)])));
}

/**
 * A random stock and flow model from the dynamics layer's node kinds: 1 to 3
 * stocks, constants, and linear flows between stocks and clouds, each flow
 * reading its source stock and one constant through information links.
 */
export function randomModel(r: Rng, prefix = "m"): OpenModel {
  const g = emptyGraph();
  const nodes: GraphNode[] = [{ id: "src", name: "source", kind: "cloud" }, { id: "snk", name: "sink", kind: "cloud" }];
  const edges: GraphEdge[] = [];
  const stocks = Array.from({ length: r.int(1, 3) }, (_, i) => `s${i}`);
  for (const s of stocks) nodes.push({ id: s, name: s, kind: "stock", unit: "tasks", initial: String(r.int(0, 50)) });
  const flows = r.int(1, 4);
  for (let f = 0; f < flows; f++) {
    const id = `f${f}`;
    const k = `k${f}`;
    const from = r.chance(0.3) ? "src" : r.pick(stocks);
    const to = r.chance(0.3) || from === "src" ? r.pick(stocks) : "snk";
    const reads = from === "src" ? r.pick(stocks) : from;
    nodes.push({ id: k, name: k, kind: "constant", unit: "1/week", value: r.int(1, 20) / 40 });
    nodes.push({ id, name: id, kind: "flow", unit: "tasks/week", equation: `${k} * ${reads}`, nonNegative: r.chance(0.5) });
    edges.push({ id: `${id}_in`, kind: "material", from, to: id }, { id: `${id}_out`, kind: "material", from: id, to });
    edges.push({ id: `${id}_r`, kind: "information", from: reads, to: id, polarity: "+" }, { id: `${id}_k`, kind: "information", from: k, to: id, polarity: "+" });
  }
  const graph: SystemGraph = { ...g, method: r.chance(0.5) ? "euler" : "rk4", time: { start: 0, stop: 10, dt: 0.25, unit: "week" }, nodes, edges };
  return { prefix, graph, feet: stocks };
}

/**
 * A random system graph of nested inline expansions with outer interface
 * `outer`: each level is a random legal diagram, and each box is a primitive
 * or, while `depth` lasts, a graph drawn for its interface.
 */
export function randomSgGraph(r: Rng, outer: Interface, depth: number, maxBoxes = 3): SgGraph {
  const d = randomDiagram(r, outer, maxBoxes);
  const ids = d.boxes.map((_, k) => `n${k}`);
  const nodes: SgNode[] = d.boxes.map((iface, k) =>
    depth > 0 && r.chance(0.6)
      ? { id: ids[k], name: `Node ${k}`, iface, expansion: randomSgGraph(r, iface, depth - 1, maxBoxes) }
      : { id: ids[k], name: `Node ${k}`, iface, behaviour: { kind: "opaque" } }
  );
  const map = (s: Source): SgSource => ("outer" in s ? s : { node: ids[s.box], port: s.port });
  return {
    outer,
    nodes,
    inputs: Object.fromEntries(d.inputs.map((w, k) => [ids[k], Object.fromEntries(Object.entries(w).map(([p, s]) => [p, map(s)]))])),
    outputs: Object.fromEntries(Object.entries(d.outputs).map(([p, t]) => [p, { node: ids[t.box], port: t.port }]))
  };
}
