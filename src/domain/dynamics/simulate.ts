import { compile, type Compiled } from "./compile";
import { evaluate, type Ast, type EvalEnv } from "./expr";
import type { IntegrationMethod, Problem, SystemGraph, TablePoint } from "./types";

/**
 * Simulation: fixed step, Euler or fourth-order Runge-Kutta, seeded and pure.
 * The same graph and options always give the same numbers. Delays on links
 * become hidden stocks (first and third order) or a time shift (pipeline);
 * material in transit inside a delay is tracked so conservation can be checked.
 */

export type SimulateOptions = {
  method?: IntegrationMethod;
  dt?: number;
  stop?: number;
  seed?: number;
  /** Constant values to use instead of the drawn ones, by id. */
  overrides?: Record<string, number>;
};

export type SimulationResult = {
  ok: boolean;
  status: "completed" | "refused" | "diverged";
  problems: Problem[];
  method: IntegrationMethod;
  dt: number;
  times: number[];
  /** Every variable's value at every time, by id (flattened ids for nested systems). */
  series: Record<string, number[]>;
  /** The value seen through each delayed link, by link id. */
  delayed: Record<string, number[]>;
  /** Material held inside material delays at each time. */
  transit: number[];
  /** Net flow across the model boundary at each time (from clouds minus into clouds). */
  boundary: number[];
};

export function tableLookup(table: TablePoint[], x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x <= table[0][0]) return table[0][1];
  const last = table[table.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    if (x <= x1) {
      const [x0, y0] = table[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return last[1];
}

/** A stable [0, 1) draw from integers, so random() repeats exactly for a seed. */
export function hashDraw(...parts: number[]): number {
  let h = 0x811c9dc5;
  for (const p of parts) {
    h = Math.imul(h ^ (p | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return (h >>> 0) / 4294967296;
}

type Runtime = ReturnType<typeof prepare>;

function prepare(c: Compiled, opts: SimulateOptions) {
  const stockIndex = new Map(c.stocks.map((id, i) => [id, i]));
  let size = c.stocks.length;
  const delays = c.delays.map((d) => {
    const stages = d.order === "pipeline" ? (d.kind === "material" ? 1 : 0) : d.order;
    const offset = size;
    size += stages;
    return { ...d, stages, offset, history: [] as Array<[number, number]> };
  });
  const delayByEdge = new Map(delays.map((d) => [d.edgeId, d]));
  const constants = new Map(c.constants);
  for (const [k, v] of Object.entries(opts.overrides ?? {})) if (constants.has(k) && Number.isFinite(v)) constants.set(k, v);
  const nodeIndex = new Map(c.graph.nodes.map((n, i) => [n.id, i]));
  return { c, stockIndex, delays, delayByEdge, size, constants, nodeIndex, seed: opts.seed ?? c.graph.seed };
}

function delayOutput(rt: Runtime, d: Runtime["delays"][number], state: Float64Array, t: number, initialInput: number): number {
  if (d.order === "pipeline") {
    const at = t - d.time;
    const h = d.history;
    if (!h.length || at <= h[0][0]) return h.length ? h[0][1] : initialInput;
    for (let i = h.length - 1; i > 0; i--) {
      if (h[i - 1][0] <= at) {
        const [t0, v0] = h[i - 1];
        const [t1, v1] = h[i];
        return at >= t1 ? v1 : v0 + ((v1 - v0) * (at - t0)) / (t1 - t0 || 1);
      }
    }
    return h[h.length - 1][1];
  }
  const last = state[d.offset + d.stages - 1];
  return d.kind === "material" ? last / (d.time / d.stages) : last;
}

type Evaluated = { values: Record<string, number>; delayOut: Record<string, number> };

/** Every computed variable at one state and time. */
function evaluateAll(rt: Runtime, state: Float64Array, t: number, step: number, dt: number, initialInputs: Record<string, number>): Evaluated {
  const { c } = rt;
  const values: Record<string, number> = {};
  const delayOut: Record<string, number> = {};
  for (const d of rt.delays) delayOut[d.edgeId] = delayOutput(rt, d, state, t, initialInputs[d.edgeId] ?? 0);
  for (const [id, v] of rt.constants) values[id] = v;
  for (const [id, i] of rt.stockIndex) values[id] = state[i];
  for (const id of c.order) {
    const reads = c.reads.get(id)!;
    const env: EvalEnv = {
      time: t,
      dt,
      get: (name) => {
        const edge = reads.get(name);
        if (edge && edge in delayOut && rt.delayByEdge.get(edge)!.kind === "information") return delayOut[edge];
        return values[name] ?? Number.NaN;
      },
      draw: (k) => hashDraw(rt.seed, rt.nodeIndex.get(id) ?? 0, step, k)
    };
    let v = evaluate(c.equations.get(id)!, env);
    const table = c.tables.get(id);
    if (table) v = tableLookup(table, v);
    if (c.uniflows.has(id)) v = Math.max(0, v);
    values[id] = v;
  }
  return { values, delayOut };
}

function derivative(rt: Runtime, state: Float64Array, ev: Evaluated): Float64Array {
  const { c } = rt;
  const d = new Float64Array(rt.size);
  for (const [stock, i] of rt.stockIndex) {
    let net = 0;
    for (const f of c.inflows.get(stock) ?? []) net += f.edgeId in ev.delayOut && rt.delayByEdge.get(f.edgeId)!.kind === "material" ? ev.delayOut[f.edgeId] : ev.values[f.flow];
    for (const f of c.outflows.get(stock) ?? []) net -= ev.values[f];
    d[i] = net;
  }
  for (const dl of rt.delays) {
    const input = ev.values[dl.from];
    if (dl.order === "pipeline") {
      if (dl.kind === "material") d[dl.offset] = input - ev.delayOut[dl.edgeId];
      continue;
    }
    const tau = dl.time / dl.stages;
    for (let k = 0; k < dl.stages; k++) {
      const here = state[dl.offset + k];
      const before = k === 0 ? input : state[dl.offset + k - 1];
      d[dl.offset + k] = dl.kind === "material" ? (k === 0 ? input : before / tau) - here / tau : (before - here) / tau;
    }
  }
  return d;
}

function initialState(rt: Runtime, dt: number, start: number): { state: Float64Array; inputs: Record<string, number> } {
  const { c } = rt;
  const state = new Float64Array(rt.size);
  const known: Record<string, number> = Object.fromEntries(rt.constants);
  for (const id of c.initialOrder) {
    const v = evaluate(c.initials.get(id) as Ast, { time: start, dt, get: (n) => known[n] ?? Number.NaN, draw: (k) => hashDraw(rt.seed, rt.nodeIndex.get(id) ?? 0, -1, k) });
    known[id] = v;
    state[rt.stockIndex.get(id)!] = v;
  }
  // Delays start in equilibrium with their inputs: settle by repeated passes.
  const inputs: Record<string, number> = {};
  for (let pass = 0; pass < 40 && rt.delays.length; pass++) {
    const ev = evaluateAll(rt, state, start, 0, dt, inputs);
    let moved = 0;
    for (const d of rt.delays) {
      const input = ev.values[d.from];
      if (!Number.isFinite(input)) continue;
      moved = Math.max(moved, Math.abs((inputs[d.edgeId] ?? 0) - input));
      inputs[d.edgeId] = input;
      if (d.order === "pipeline") {
        d.history = [[start, input]];
        if (d.kind === "material") state[d.offset] = input * d.time;
      } else for (let k = 0; k < d.stages; k++) state[d.offset + k] = d.kind === "material" ? (input * d.time) / d.stages : input;
    }
    if (pass > 0 && moved < 1e-12) break;
  }
  return { state, inputs };
}

export function simulate(graph: SystemGraph, opts: SimulateOptions = {}): SimulationResult {
  const method = opts.method ?? graph.method;
  const dt = opts.dt && opts.dt > 0 ? opts.dt : graph.time.dt;
  const start = graph.time.start;
  const stop = opts.stop && opts.stop > start ? opts.stop : graph.time.stop;
  const empty = { method, dt, times: [], series: {}, delayed: {}, transit: [], boundary: [] };
  const { problems, compiled } = compile(graph);
  if (!compiled) return { ok: false, status: "refused", problems, ...empty };
  const steps = Math.round((stop - start) / dt);
  if (steps > 20000 || steps < 1) return { ok: false, status: "refused", problems: [...problems, { code: "steps", severity: "error", message: "A run takes 1 to 20000 steps." }], ...empty };

  const rt = prepare(compiled, opts);
  const { state: s0, inputs } = initialState(rt, dt, start);
  let state = s0;
  const recorded = compiled.graph.nodes.filter((n) => n.kind !== "cloud" && n.kind !== "system").map((n) => n.id);
  const series: Record<string, number[]> = Object.fromEntries(recorded.map((id) => [id, []]));
  const delayed: Record<string, number[]> = Object.fromEntries(rt.delays.map((d) => [d.edgeId, []]));
  const times: number[] = [];
  const transit: number[] = [];
  const boundary: number[] = [];
  let status: SimulationResult["status"] = "completed";
  const out: Problem[] = [...problems];

  const record = (ev: Evaluated, t: number, st: Float64Array) => {
    times.push(t);
    for (const id of recorded) series[id].push(ev.values[id]);
    for (const d of rt.delays) delayed[d.edgeId].push(ev.delayOut[d.edgeId]);
    let held = 0;
    for (const d of rt.delays) if (d.kind === "material") for (let k = 0; k < Math.max(d.stages, 0); k++) held += st[d.offset + k];
    transit.push(held);
    let net = 0;
    for (const b of compiled.boundary) net += b.sign * (b.edgeId in ev.delayOut && b.sign < 0 ? ev.delayOut[b.edgeId] : ev.values[b.flow]);
    boundary.push(net);
  };

  for (let k = 0; k <= steps; k++) {
    const t = start + k * dt;
    const ev = evaluateAll(rt, state, t, k, dt, inputs);
    for (const d of rt.delays) if (d.order === "pipeline" && k > 0) d.history.push([t, ev.values[d.from]]);
    record(ev, t, state);
    if (k === steps) break;
    const k1 = derivative(rt, state, ev);
    let next: Float64Array;
    if (method === "euler") {
      next = state.map((v, i) => v + dt * k1[i]);
    } else {
      const at = (base: Float64Array, slope: Float64Array, h: number) => base.map((v, i) => v + h * slope[i]);
      const s2 = at(state, k1, dt / 2);
      const k2 = derivative(rt, s2, evaluateAll(rt, s2, t + dt / 2, k, dt, inputs));
      const s3 = at(state, k2, dt / 2);
      const k3 = derivative(rt, s3, evaluateAll(rt, s3, t + dt / 2, k, dt, inputs));
      const s4 = at(state, k3, dt);
      const k4 = derivative(rt, s4, evaluateAll(rt, s4, t + dt, k, dt, inputs));
      next = state.map((v, i) => v + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
    }
    if (next.some((v) => !Number.isFinite(v))) {
      status = "diverged";
      out.push({ code: "diverged", severity: "error", message: `The run stopped at time ${+(t + dt).toPrecision(6)}: a value became infinite or undefined. Check for division by zero, or lower dt.` });
      break;
    }
    state = next;
  }
  return { ok: status === "completed", status, problems: out, method, dt, times, series, delayed, transit, boundary };
}
