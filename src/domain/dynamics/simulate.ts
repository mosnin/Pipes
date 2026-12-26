import { compile, type Compiled } from "./compile";
import { evaluate, type Ast, type EvalEnv } from "./expr";
import type { IntegrationMethod, Problem, SystemGraph, TablePoint } from "./types";

/**
 * Simulation: fixed step, Euler or fourth-order Runge-Kutta, seeded and pure.
 * The same graph and options always give the same numbers. Delays on links
 * become hidden stocks (first and third order) or a time shift (pipeline);
 * material in transit inside a delay is tracked so conservation can be checked.
 *
 * `createStepper` is the engine's one step: (state, inputs, dt) to (next
 * state, outputs), with the state plain data that is never changed in place.
 * `simulate` is a loop over it, and so is the system graph's adapter
 * (src/domain/systemgraph/from_dynamics.ts), so the two cannot drift.
 */

/** An internally compiled controller may choose piecewise constant
 * inputs after inspecting the state at a sample boundary. No callback is
 * accepted in a model file or serialized across the application boundary. */
export type Sampler = (time:number, index:number, observe:(inputs:StepInputs)=>StepOutputs) => StepInputs;

export type SimulateOptions = {
  sample?: Sampler;
  /** Use the interval start for step and pulse time gates at every stage. */
  sampledForcing?: boolean;
  /** Integrate material links with the same stages used to update stocks. */
  account?: boolean;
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
  transfers?: Record<string, number>;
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

/**
 * Everything a model carries from one step to the next. `stocks` holds the
 * model's stocks in `Stepper.stocks` order, then the hidden stages of its
 * first and third order delays. `pipes` holds, per pipeline delay, the input
 * history the delay still needs to look back over (older points are dropped,
 * which changes no value it can return).
 */
export type StepState = {
  readonly step: number;
  readonly stocks: readonly number[];
  readonly pipes: readonly (readonly (readonly [number, number])[])[];
};

/**
 * What comes in from outside for one step. `values` replaces a constant or a
 * computed variable for the step (an `info_in` port); `rates` adds to a stock's
 * net flow, positive filling and negative draining (`inflow` and `outflow` ports).
 */
export type StepInputs = { readonly values?: Readonly<Record<string, number>>; readonly rates?: Readonly<Record<string, number>> };

/** Every variable at the state the step starts from, and what each delayed link shows. */
export type StepOutputs = { readonly transfers?: Readonly<Record<string, number>>; readonly values: Readonly<Record<string, number>>; readonly delayed: Readonly<Record<string, number>> };

export type StepperOptions = { sampledForcing?: boolean; account?: boolean; method?: IntegrationMethod; dt?: number; seed?: number; overrides?: Record<string, number> };

export type Stepper = {
  readonly compiled: Compiled;
  readonly method: IntegrationMethod;
  /** The step size the initial state was settled with, and the default for `step`. */
  readonly dt: number;
  readonly start: number;
  /** The model's stock ids, in state order. */
  readonly stocks: readonly string[];
  readonly initial: StepState;
  /**
   * One fixed step. Time is `start + state.step * dt`, so pass the same dt on
   * every call of a run. `outputs` are the values at `state`, before the step.
   */
  step(state: StepState, inputs?: StepInputs, dt?: number): { next: StepState; outputs: StepOutputs };
  /** The values at a state without stepping it. */
  observe(state: StepState, inputs?: StepInputs, dt?: number): StepOutputs;
  /** Material held inside material delays. */
  held(state: StepState): number;
  /** Net flow across the model boundary: from clouds minus into clouds. */
  boundary(outputs: StepOutputs): number;
};

type Runtime = ReturnType<typeof prepare>;
type Pipes = StepState["pipes"];

function prepare(c: Compiled, opts: StepperOptions) {
  const stockIndex = new Map(c.stocks.map((id, i) => [id, i]));
  let size = c.stocks.length;
  let pipes = 0;
  const delays = c.delays.map((d) => {
    const stages = d.order === "pipeline" ? (d.kind === "material" ? 1 : 0) : d.order;
    const offset = size;
    size += stages;
    return { ...d, stages, offset, pipe: d.order === "pipeline" ? pipes++ : -1 };
  });
  const delayByEdge = new Map(delays.map((d) => [d.edgeId, d]));
  const constants = new Map(c.constants);
  for (const [k, v] of Object.entries(opts.overrides ?? {})) if (constants.has(k) && Number.isFinite(v)) constants.set(k, v);
  const nodeIndex = new Map(c.graph.nodes.map((n, i) => [n.id, i]));
  return { c, sampledForcing:opts.sampledForcing, stockIndex, delays, delayByEdge, size, constants, nodeIndex, seed: opts.seed ?? c.graph.seed };
}

function delayOutput(d: Runtime["delays"][number], state: ArrayLike<number>, pipes: Pipes, t: number, initialInput: number): number {
  if (d.order === "pipeline") {
    const at = t - d.time;
    const h = pipes[d.pipe] ?? [];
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

const NONE: StepInputs = {};

/** Every computed variable at one state and time. */
function evaluateAll(rt: Runtime, state: ArrayLike<number>, pipes: Pipes, t: number, step: number, dt: number, inputs: StepInputs, initialInputs: Record<string, number>): Evaluated {
  const { c } = rt;
  const given = inputs.values ?? {};
  const values: Record<string, number> = {};
  const delayOut: Record<string, number> = {};
  for (const d of rt.delays) delayOut[d.edgeId] = delayOutput(d, state, pipes, t, initialInputs[d.edgeId] ?? 0);
  for (const [id, v] of rt.constants) values[id] = id in given ? given[id] : v;
  for (const [id, i] of rt.stockIndex) values[id] = state[i];
  for (const id of c.order) {
    if (id in given) {
      values[id] = given[id];
      continue;
    }
    const reads = c.reads.get(id)!;
    const env: EvalEnv = {
      time: t,
      triggerTime: rt.sampledForcing ? c.graph.time.start+step*dt : undefined,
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

function derivative(rt: Runtime, state: ArrayLike<number>, ev: Evaluated, inputs: StepInputs): Float64Array {
  const { c } = rt;
  const rates = inputs.rates ?? {};
  const d = new Float64Array(rt.size);
  for (const [stock, i] of rt.stockIndex) {
    let net = 0;
    for (const f of c.inflows.get(stock) ?? []) net += f.edgeId in ev.delayOut && rt.delayByEdge.get(f.edgeId)!.kind === "material" ? ev.delayOut[f.edgeId] : ev.values[f.flow];
    for (const f of c.outflows.get(stock) ?? []) net -= ev.values[f];
    if (stock in rates) net += rates[stock];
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

function initialState(rt: Runtime, dt: number, start: number): StepState {
  const { c } = rt;
  const state = new Float64Array(rt.size);
  const pipes: Array<Array<[number, number]>> = rt.delays.filter((d) => d.pipe >= 0).map(() => []);
  const known: Record<string, number> = Object.fromEntries(rt.constants);
  for (const id of c.initialOrder) {
    const v = evaluate(c.initials.get(id) as Ast, { time: start, dt, get: (n) => known[n] ?? Number.NaN, draw: (k) => hashDraw(rt.seed, rt.nodeIndex.get(id) ?? 0, -1, k) });
    known[id] = v;
    state[rt.stockIndex.get(id)!] = v;
  }
  // Delays start in equilibrium with their inputs: settle by repeated passes.
  const inputs: Record<string, number> = {};
  for (let pass = 0; pass < 40 && rt.delays.length; pass++) {
    const ev = evaluateAll(rt, state, pipes, start, 0, dt, NONE, inputs);
    let moved = 0;
    for (const d of rt.delays) {
      const input = ev.values[d.from];
      if (!Number.isFinite(input)) continue;
      moved = Math.max(moved, Math.abs((inputs[d.edgeId] ?? 0) - input));
      inputs[d.edgeId] = input;
      if (d.order === "pipeline") {
        pipes[d.pipe] = [[start, input]];
        if (d.kind === "material") state[d.offset] = input * d.time;
      } else for (let k = 0; k < d.stages; k++) state[d.offset + k] = d.kind === "material" ? (input * d.time) / d.stages : input;
    }
    if (pass > 0 && moved < 1e-12) break;
  }
  return { step: 0, stocks: Array.from(state), pipes };
}

/** A model's one step, or the problems that keep it from running. */
export function createStepper(graph: SystemGraph, opts: StepperOptions = {}): { stepper: Stepper | null; problems: Problem[] } {
  const { problems, compiled } = compile(graph);
  if (!compiled) return { stepper: null, problems };
  return { stepper: stepperOf(compiled, opts), problems };
}

function stepperOf(c: Compiled, opts: StepperOptions): Stepper {
  const rt = prepare(c, opts);
  const method = opts.method ?? c.graph.method;
  const dt0 = opts.dt && opts.dt > 0 ? opts.dt : c.graph.time.dt;
  const start = c.graph.time.start;
  const noInitial: Record<string, number> = {};
  const pipelines = rt.delays.filter((d) => d.pipe >= 0);
  const flows = new Set(opts.account ? c.graph.nodes.filter((n) => n.kind === "flow").map((n) => n.id) : []);
  const ledger = opts.account ? c.graph.edges.filter((e) => e.kind === "material").map((e) => ({
    id: e.id, variable: flows.has(e.from) ? e.from : e.to
  })) : undefined;

  const observeAt = (state: StepState, inputs: StepInputs, dt: number): Evaluated => evaluateAll(rt, state.stocks, state.pipes, start + state.step * dt, state.step, dt, inputs, noInitial);
  const outputs = (ev: Evaluated): StepOutputs => ({ values: ev.values, delayed: ev.delayOut });

  return {
    compiled: c,
    method,
    dt: dt0,
    start,
    stocks: c.stocks,
    initial: initialState(rt, dt0, start),
    observe: (state, inputs = NONE, dt = dt0) => outputs(observeAt(state, inputs, dt)),
    step(state, inputs = NONE, dt = dt0) {
      const k = state.step;
      const t = start + k * dt;
      const ev = observeAt(state, inputs, dt);
      // The pipeline histories gain this step's input, and drop what no later look back can reach.
      let pipes = state.pipes;
      if (k > 0 && pipelines.length) {
        pipes = state.pipes.map((h, j) => {
          const d = pipelines[j];
          let from = 0;
          for (let i = h.length - 1; i > 0; i--) if (h[i][0] <= t - d.time) {
            from = i;
            break;
          }
          return [...h.slice(from), [t, ev.values[d.from]] as const];
        });
      }
      const x = state.stocks;
      const k1 = derivative(rt, x, ev, inputs);
      let next: number[];
      const transfer: Record<string, number> | undefined = ledger ? {} : undefined;
      if (method === "euler") {
        if (transfer && ledger) for (const f of ledger)
          transfer[f.id] = dt * (ev.delayOut[f.id] ?? ev.values[f.variable]);
        next = Array.from(x, (v, i) => v + dt * k1[i]);
      } else {
        const at = (slope: Float64Array, h: number) => Float64Array.from(x, (v, i) => v + h * slope[i]);
        const s2 = at(k1, dt / 2);
        const stage2 = evaluateAll(rt, s2, pipes, t + dt / 2, k, dt, inputs, noInitial);
        const k2 = derivative(rt, s2, stage2, inputs);
        const s3 = at(k2, dt / 2);
        const stage3 = evaluateAll(rt, s3, pipes, t + dt / 2, k, dt, inputs, noInitial);
        const k3 = derivative(rt, s3, stage3, inputs);
        const s4 = at(k3, dt);
        const stage4 = evaluateAll(rt, s4, pipes, t + dt, k, dt, inputs, noInitial);
        const k4 = derivative(rt, s4, stage4, inputs);
        if (transfer && ledger) for (const f of ledger) {
          const v1 = ev.delayOut[f.id] ?? ev.values[f.variable];
          const v2 = stage2.delayOut[f.id] ?? stage2.values[f.variable];
          const v3 = stage3.delayOut[f.id] ?? stage3.values[f.variable];
          const v4 = stage4.delayOut[f.id] ?? stage4.values[f.variable];
          transfer[f.id] = (dt / 6) * (v1 + 2 * v2 + 2 * v3 + v4);
        }
        next = Array.from(x, (v, i) => v + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
      }
      return { next: { step: k + 1, stocks: next, pipes }, outputs: transfer ? { ...outputs(ev), transfers: transfer } : outputs(ev) };
    },
    held(state) {
      let held = 0;
      for (const d of rt.delays) if (d.kind === "material") for (let k = 0; k < Math.max(d.stages, 0); k++) held += state.stocks[d.offset + k];
      return held;
    },
    boundary(out) {
      let net = 0;
      for (const b of c.boundary) net += b.sign * (b.edgeId in out.delayed && b.sign < 0 ? out.delayed[b.edgeId] : out.values[b.flow]);
      return net;
    }
  };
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

  const stepper = stepperOf(compiled, { ...opts, method, dt });
  const transfers: Record<string, number> | undefined = opts.account ? {} : undefined;
  const recorded = compiled.graph.nodes.filter((n) => n.kind !== "cloud" && n.kind !== "system").map((n) => n.id);
  const delayIds = compiled.delays.map((d) => d.edgeId);
  const series: Record<string, number[]> = Object.fromEntries(recorded.map((id) => [id, []]));
  const delayed: Record<string, number[]> = Object.fromEntries(delayIds.map((id) => [id, []]));
  const times: number[] = [];
  const transit: number[] = [];
  const boundary: number[] = [];
  let status: SimulationResult["status"] = "completed";
  const out: Problem[] = [...problems];

  const record = (o: StepOutputs, t: number, st: StepState) => {
    times.push(t);
    for (const id of recorded) series[id].push(o.values[id]);
    for (const id of delayIds) delayed[id].push(o.delayed[id]);
    transit.push(stepper.held(st));
    boundary.push(stepper.boundary(o));
  };

  let state = stepper.initial;
  for (let k = 0; k <= steps; k++) {
    const t = start + k * dt;
    const inputs = opts.sample?.(t, k, (given) => stepper.observe(state,given,dt)) ?? NONE;
    if (k === steps) {
      record(stepper.observe(state, inputs, dt), t, state);
      break;
    }
    const { next, outputs } = stepper.step(state, inputs, dt);
    record(outputs, t, state);
    if (transfers && outputs.transfers) for (const [key, v] of Object.entries(outputs.transfers)) transfers[key] = (transfers[key] ?? 0) + v;
    if (next.stocks.some((v) => !Number.isFinite(v))) {
      status = "diverged";
      out.push({ code: "diverged", severity: "error", message: `The run stopped at time ${+(t + dt).toPrecision(6)}: a value became infinite or undefined. Check for division by zero, or lower dt.` });
      break;
    }
    state = next;
  }
  return { ok: status === "completed", status, problems: out, method, dt, times, series, delayed, transit, boundary, ...(transfers ? { transfers } : {}) };
}
