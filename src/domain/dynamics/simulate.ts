import { compile, type Compiled } from "./compile";
import { bindEquation, evaluate, type Ast, type EvalEnv } from "./expr";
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

/** External change of visible stocks at one grid boundary. The baseline
 * state, hidden delay stores and controller history stay independent. */
export type Impulse = { step: number; changes: Record<string, number> };

export type SimulateOptions = {
  impulse?: Impulse;
  sample?: Sampler;
  /** Optional sensor projection for an internal event controller. */
  sensors?: readonly string[];
  /** Use the interval start for step and pulse time gates at every stage. */
  sampledForcing?: boolean;
  /** Integrate material links with the same stages used to update stocks. */
  account?: boolean;
  /** Optional private solver ledger for reviewing subwindows and boundaries. */
  traceTransfers?: boolean;
  method?: IntegrationMethod;
  dt?: number;
  stop?: number;
  seed?: number;
  /** Constant values to use instead of the drawn ones, by id. */
  overrides?: Record<string, number>;
};

/** Movement and adjustments have one value per solver interval. Stored
 * amount has a value at both ends. Keep this off remote run receipts. */
export type MaterialTrace = {
  movement: Record<string, Float64Array>;
  stored: Record<string, Float64Array>;
  adjustments: Record<string, Float64Array>;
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
  material?: MaterialTrace;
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
  // Resolve names once, including delayed information links. A material
  // delay only affects the receiving stock. Its flow still reads the input.
  const ids = [...constants.keys(), ...c.stocks, ...c.order];
  const indices = new Map(ids.map((id, i) => [id, i]));
  const delaySlots = new Map(delays.map((d, i) => [d.edgeId, ids.length + i]));
  function slot(id:string, edge?:string, kind:"material"|"information"="information") {
    if (edge && delayByEdge.get(edge)?.kind === kind) return delaySlots.get(edge)!;
    return indices.get(id)!;
  }
  const operations = c.order.map(id => {
    const reads=c.reads.get(id)!;
    return {
      id, index:indices.get(id)!, node:nodeIndex.get(id)!,
      run:bindEquation(c.equations.get(id)!, name => slot(name, reads.get(name))),
      table:c.tables.get(id), positive:c.uniflows.has(id)
    };
  });
  const connections = c.stocks.map(id => ({
    id, incoming:(c.inflows.get(id) ?? []).map(link=>slot(link.flow, link.edgeId, "material")),
    outgoing:(c.outflows.get(id) ?? []).map(flow=>slot(flow))
  }));
  const initial = new Float64Array(ids.length + delays.length);
  initial.set([...constants.values()]);
  const delaySources = delays.map(d=>slot(d.from));
  return { c, sampledForcing:opts.sampledForcing, stockIndex, delays, size, constants, nodeIndex,
    ids, indices, operations, connections, initial, delaySources, seed: opts.seed ?? c.graph.seed };
}

// Greatest timestamp at or before an observation. At a jump this index is
// the right limit. Older history is sorted and can be long for transport lags.
function latest(h: Pipes[number], at: number): number {
  let low = 0, high = h.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (h[mid][0] <= at) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

function delayOutput(d: Runtime["delays"][number], state: ArrayLike<number>, pipes: Pipes, t: number, initialInput: number, closing: boolean): number {
  if (d.order === "pipeline") {
    const at = t - d.time;
    const h = pipes[d.pipe] ?? [];
    if (!h.length) return initialInput;
    const i = latest(h, at);
    // At a discontinuity, RK4 closes the preceding interval on the left.
    // The next observation reads the right. Check both neighbors because
    // decimal subtraction can land on either side (0.5 - 0.4 < 0.1).
    const eps = 8 * Number.EPSILON * Math.max(Math.abs(t), d.time, Math.abs(at));
    if (i > 0 && h[i - 1][0] === h[i][0] && at - h[i][0] <= eps)
      return h[closing ? i - 1 : i][1];
    if (i + 2 < h.length && h[i + 1][0] === h[i + 2][0] && h[i + 1][0] - at <= eps)
      return h[closing ? i + 1 : i + 2][1];
    if (i < 0) return h[0][1];
    if (i + 1 === h.length) return h[i][1];
    const [t0, v0] = h[i], [t1, v1] = h[i + 1];
    return v0 + ((v1 - v0) * (at - t0)) / (t1 - t0);
  }
  const last = state[d.offset + d.stages - 1];
  return d.kind === "material" ? last / (d.time / d.stages) : last;
}

type Evaluated = { slots: Float64Array; delayOut: Record<string, number> };

const NONE: StepInputs = {};

/** Per-stage numbers stay local to the step. Only observation and output
 * boundaries materialize a named record, which a caller can safely retain. */
function evaluateAll(rt: Runtime, state: ArrayLike<number>, pipes: Pipes, t: number, step: number, dt: number, inputs: StepInputs, initialInputs: Record<string, number>, closing = false, buffer?:Float64Array): Evaluated {
  const slots = buffer ?? rt.initial.slice();
  if(buffer) slots.set(rt.initial);
  const given = inputs.values;
  const delayOut: Record<string, number> = {};
  for (let i = 0; i < rt.delays.length; i++) {
    const d = rt.delays[i];
    slots[rt.ids.length + i] = delayOut[d.edgeId] = delayOutput(d, state, pipes, t, initialInputs[d.edgeId] ?? 0, closing);
  }
  if (given) for (let i=0; i<rt.constants.size; i++) {
    const id=rt.ids[i];
    if (id in given) slots[i] = given[id];
  }
  for (let i = 0; i < rt.connections.length; i++) slots[rt.constants.size + i] = state[i];
  let node = 0;
  const env:EvalEnv = {
    slots, time:t, dt,
    triggerTime: rt.sampledForcing ? rt.c.graph.time.start+step*dt : undefined,
    get: () => Number.NaN,
    draw: (k) => hashDraw(rt.seed, node, step, k)
  };
  for (const op of rt.operations) {
    if (given && op.id in given) {
      slots[op.index] = given[op.id];
      continue;
    }
    node=op.node;
    let v=op.run(env);
    if (op.table) v=tableLookup(op.table,v);
    slots[op.index] = op.positive ? Math.max(0,v) : v;
  }
  return { slots, delayOut };
}

function derivative(rt: Runtime, state: ArrayLike<number>, ev: Evaluated, inputs: StepInputs, d:Float64Array=new Float64Array(rt.size)): Float64Array {
  const rates = inputs.rates, slots = ev.slots;
  for (let i = 0; i < rt.connections.length; i++) {
    const {id,incoming,outgoing} = rt.connections[i];
    let net = 0;
    for (const index of incoming) net += slots[index];
    for (const index of outgoing) net -= slots[index];
    if (rates && id in rates) net += rates[id];
    d[i] = net;
  }
  for (let i = 0; i < rt.delays.length; i++) {
    const dl = rt.delays[i];
    const input = slots[rt.delaySources[i]];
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
      const input = ev.slots[rt.indices.get(d.from)!];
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

/**
 * Instantaneous derivative at a frozen clock tick. Uses the same compiled
 * equations, delay coordinates, unidirectional flow limits and random draws
 * as the simulator. A transport pipeline requires a history, not a finite
 * vector of states, so it cannot be represented here.
 */
export function finiteDynamics(compiled: Compiled, options: StepperOptions, tick: number) {
  if (compiled.delays.some((d) => d.order === "pipeline")) throw new Error("A pipeline needs its full input history.");
  const rt = prepare(compiled, options);
  const { publicStep: engine } = stepperOf(compiled, options);
  let state = engine.initial;
  for (let i = 0; i < tick; i++) state = engine.step(state).next;
  const time = engine.start + tick * engine.dt;
  const rates = (values: number[]) => {
    if (values.length !== rt.size) throw new Error("Use every dynamic state.");
    const ev = evaluateAll(rt, values, state.pipes, time, tick, engine.dt, NONE, {});
    return Array.from(derivative(rt, values, ev, NONE));
  };
  return { time, point: [...state.stocks], rates, delays: rt.delays };
}

/** A model's one step, or the problems that keep it from running. */
export function createStepper(graph: SystemGraph, opts: StepperOptions = {}): { stepper: Stepper | null; problems: Problem[] } {
  const { problems, compiled } = compile(graph);
  if (!compiled) return { stepper: null, problems };
  return { stepper: stepperOf(compiled, opts).publicStep, problems };
}

function stepperOf(c: Compiled, opts: StepperOptions) {
  const rt = prepare(c, opts);
  const method = opts.method ?? c.graph.method;
  const dt0 = opts.dt && opts.dt > 0 ? opts.dt : c.graph.time.dt;
  const start = c.graph.time.start;
  const noInitial: Record<string, number> = {};
  const pipelines = rt.delays.filter((d) => d.pipe >= 0);
  const flows = new Set(opts.account ? c.graph.nodes.filter((n) => n.kind === "flow").map((n) => n.id) : []);
  const ledger = opts.account ? c.graph.edges.filter((e) => e.kind === "material").map((e) => ({
    id: e.id, slot: rt.indices.get(flows.has(e.from) ? e.from : e.to)!
  })) : undefined;

  const observeAt = (state: StepState, inputs: StepInputs, dt: number, buffer?:Float64Array): Evaluated =>
    evaluateAll(rt, state.stocks, state.pipes, start + state.step * dt, state.step, dt, inputs, noInitial, false, buffer);
  const outputs = (ev: Evaluated): StepOutputs => {
    const values: Record<string,number> = {};
    for (let i = 0; i < rt.ids.length; i++) values[rt.ids[i]] = ev.slots[i];
    return { values, delayed: ev.delayOut };
  };

  // Only the private run loop can borrow these arrays. Each derivative
  // overwrites every stock and delay stage. RK4 retains all four slopes
  // and flow vectors until integration, but needs only one stage state.
  function workspace() {
    const count=method==="euler"?1:4;
    return {
      slots:Array.from({length:count},()=>new Float64Array(rt.initial.length)),
      slopes:Array.from({length:count},()=>new Float64Array(rt.size)),
      stage:count===4?new Float64Array(rt.size):undefined
    };
  }

  function advance(state:StepState, inputs:StepInputs, dt:number, jump = false, work?:ReturnType<typeof workspace>) {
    const k = state.step;
    const t = start + k * dt;
    const ev = observeAt(state, inputs, dt, work?.slots[0]);
    // The pipeline histories gain this step's input, and drop what no later look back can reach.
    let pipes = state.pipes;
    if ((k > 0 || jump) && pipelines.length) {
      pipes = state.pipes.map((h, j) => {
        const d = pipelines[j];
        const from = Math.max(0, latest(h, t - d.time));
        return [...h.slice(from), [t, ev.slots[rt.indices.get(d.from)!]] as const];
      });
    }
    const x = state.stocks;
    const k1 = derivative(rt, x, ev, inputs, work?.slopes[0]);
    const next = new Array<number>(x.length);
    const transfer: Record<string, number> | undefined = ledger ? {} : undefined;
    if (method === "euler") {
      if (transfer && ledger) for (const f of ledger)
        transfer[f.id] = dt * (ev.delayOut[f.id] ?? ev.slots[f.slot]);
      for (let i=0; i<x.length; i++) next[i] = x[i] + dt * k1[i];
    } else {
      const at = (slope: Float64Array, h: number) => {
        const stage = work?.stage ?? new Float64Array(x.length);
        for (let i=0; i<x.length; i++) stage[i] = x[i] + h * slope[i];
        return stage;
      };
      const s2 = at(k1, dt / 2);
      const stage2 = evaluateAll(rt, s2, pipes, t + dt / 2, k, dt, inputs, noInitial, false, work?.slots[1]);
      const k2 = derivative(rt, s2, stage2, inputs, work?.slopes[1]);
      const s3 = at(k2, dt / 2);
      const stage3 = evaluateAll(rt, s3, pipes, t + dt / 2, k, dt, inputs, noInitial, false, work?.slots[2]);
      const k3 = derivative(rt, s3, stage3, inputs, work?.slopes[2]);
      const s4 = at(k3, dt);
      const stage4 = evaluateAll(rt, s4, pipes, t + dt, k, dt, inputs, noInitial, true, work?.slots[3]);
      const k4 = derivative(rt, s4, stage4, inputs, work?.slopes[3]);
      if (transfer && ledger) for (const f of ledger) {
        const v1 = ev.delayOut[f.id] ?? ev.slots[f.slot];
        const v2 = stage2.delayOut[f.id] ?? stage2.slots[f.slot];
        const v3 = stage3.delayOut[f.id] ?? stage3.slots[f.slot];
        const v4 = stage4.delayOut[f.id] ?? stage4.slots[f.slot];
        transfer[f.id] = (dt / 6) * (v1 + 2 * v2 + 2 * v3 + v4);
      }
      for (let i=0; i<x.length; i++) next[i] = x[i] + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    }
    return { next: { step: k + 1, stocks: next, pipes }, ev, transfer };
  }

  const publicStep: Stepper = {
    compiled: c,
    method,
    dt: dt0,
    start,
    stocks: c.stocks,
    initial: initialState(rt, dt0, start),
    observe: (state, inputs = NONE, dt = dt0) => outputs(observeAt(state, inputs, dt)),
    step(state, inputs=NONE, dt=dt0) {
      const {next, ev, transfer} = advance(state, inputs, dt);
      return { next, outputs: transfer ? { ...outputs(ev), transfers: transfer } : outputs(ev) };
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
  function perturb(state: StepState, changes: Record<string, number>, previous: StepInputs): StepState {
    const stocks = state.stocks.slice();
    for (const [id, delta] of Object.entries(changes)) stocks[rt.stockIndex.get(id)!] += delta;
    // Duplicate the timestamp, first the left limit and then (in advance)
    // the right limit. A pipeline must not interpolate a future shock into
    // the history before it arrives. At t0 the left limit is already there.
    if (!pipelines.length || !state.step) return { ...state, stocks };
    const t = start + state.step * dt0;
    const before = observeAt(state, previous, dt0);
    const pipes = state.pipes.map((h, j) =>
      [...h, [t, before.slots[rt.indices.get(pipelines[j].from)!]] as const]);
    return { ...state, stocks, pipes };
  }
  return { publicStep, advance, observeAt, perturb, workspace, indices:rt.indices, delays:rt.delays };
}

/** Pin a graph for independent trials. The compiled equations never escape.
 * Options, stocks, controllers, histories and diagnostic objects are local
 * to each run, including refusals and partial runs. */
export function simulationSeries(source:SystemGraph) {
  const graph=structuredClone(source);
  const {compiled,problems}=compile(graph);
  return (opts:SimulateOptions={})=>run(graph,opts,compiled,problems.map(p=>({...p})));
}

export function simulate(graph: SystemGraph, opts: SimulateOptions = {}): SimulationResult {
  const {problems,compiled}=compile(graph);
  return run(graph,opts,compiled,problems);
}

function run(graph:SystemGraph,opts:SimulateOptions,compiled:Compiled|null,problems:Problem[]): SimulationResult {
  const method = opts.method ?? graph.method;
  const dt = opts.dt && opts.dt > 0 ? opts.dt : graph.time.dt;
  const start = graph.time.start;
  const stop = opts.stop && opts.stop > start ? opts.stop : graph.time.stop;
  const empty = { method, dt, times: [], series: {}, delayed: {}, transit: [], boundary: [] };
  if (!compiled) return { ok: false, status: "refused", problems, ...empty };
  const steps = Math.round((stop - start) / dt);
  if (steps > 20000 || steps < 1) return { ok: false, status: "refused", problems: [...problems, { code: "steps", severity: "error", message: "A run takes 1 to 20000 steps." }], ...empty };

  const jump = opts.impulse;
  if (jump && (!Number.isInteger(jump.step) || jump.step < 0 || jump.step >= steps ||
    !Object.keys(jump.changes).length || Object.entries(jump.changes).some(([id, n]) =>
      !compiled.stocks.includes(id) || !Number.isFinite(n)))) {
    return { ok: false, status: "refused", problems: [...problems, {
      code: "impulse", severity: "error", message: "Choose finite changes to visible stocks at a step before the end."
    }], ...empty };
  }
  const account=!!(opts.account||opts.traceTransfers);
  const { publicStep:stepper, observeAt, advance, perturb, workspace, indices, delays } = stepperOf(compiled, { ...opts, method, dt, account });
  const transfers: Record<string, number> | undefined = account ? {} : undefined;
  const stores=opts.traceTransfers ? delays.filter(d=>d.kind==="material") : [];
  const links=opts.traceTransfers ? compiled.graph.edges.filter(e=>e.kind==="material") : [];
  if(opts.traceTransfers&&(steps+1)*(stores.length+links.length+compiled.stocks.length)>3_000_000)
    return {ok:false,status:"refused",problems:[...problems,{code:"trace_size",severity:"error",
      message:"Shorten the recorded interval before tracing all transfers."}],...empty};
  const material:MaterialTrace|undefined=opts.traceTransfers ? {
    movement:Object.fromEntries(links.map(e=>[e.id,new Float64Array(steps)])),
    stored:Object.fromEntries(stores.map(d=>[d.edgeId,new Float64Array(steps+1)])),
    adjustments:Object.create(null)
  }:undefined;
  const adjust=(amounts:Readonly<Record<string,number>>,k:number,factor:number)=>{
    if(!material||k<0||k>=steps)return;
    for(const [id,v] of Object.entries(amounts)){
      if(!v||!compiled.stocks.includes(id))continue;
      (material.adjustments[id]??=new Float64Array(steps))[k]+=v*factor;
    }
  };
  const recorded = compiled.graph.nodes.filter((n) => n.kind !== "cloud" && n.kind !== "system").map((n) => n.id);
  const delayIds = compiled.delays.map((d) => d.edgeId);
  const series: Record<string, number[]> = Object.fromEntries(recorded.map((id) => [id, []]));
  const delayed: Record<string, number[]> = Object.fromEntries(delayIds.map((id) => [id, []]));
  const times: number[] = [];
  const transit: number[] = [];
  const boundary: number[] = [];
  let status: SimulationResult["status"] = "completed";
  const out: Problem[] = [...problems];

  const traces = recorded.map(id => ({data:series[id], slot:indices.get(id)!}));
  const edges = compiled.boundary.map(b=>({...b,slot:indices.get(b.flow)!}));
  const sensors = opts.sensors?.map(id=>({id,slot:indices.get(id)!}));
  const observe = (st:StepState, inputs:StepInputs) => {
    if (!sensors) return stepper.observe(st,inputs,dt);
    const ev=observeAt(st,inputs,dt);
    const values:Record<string,number>={};
    for (const {id,slot} of sensors) values[id]=ev.slots[slot];
    return {values,delayed:ev.delayOut};
  };
  const record = (ev: Evaluated, t: number, st: StepState) => {
    times.push(t);
    for (const {data, slot} of traces) data.push(ev.slots[slot]);
    for (const id of delayIds) delayed[id].push(ev.delayOut[id]);
    transit.push(stepper.held(st));
    if(material)for(const d of stores){
      let total=0;
      for(let s=0;s<d.stages;s++)total+=st.stocks[d.offset+s];
      material.stored[d.edgeId][st.step]=total;
    }
    let net=0;
    for (const b of edges) net += b.sign * (b.edgeId in ev.delayOut && b.sign < 0 ? ev.delayOut[b.edgeId] : ev.slots[b.slot]);
    boundary.push(net);
  };

  const work=workspace();
  let state = stepper.initial;
  let prior = NONE;
  for (let k = 0; k <= steps; k++) {
    const t = start + k * dt;
    if (jump?.step === k) {
      state = perturb(state, jump.changes, prior);
      // Samples include the jump at k. The change belongs to (k-1,k].
      // A jump at zero is already in the opening inventory.
      if(material)adjust(jump.changes,k-1,1);
    }
    const inputs = opts.sample?.(t, k, (given) => observe(state,given)) ?? NONE;
    prior = inputs;
    if (k === steps) {
      record(observeAt(state, inputs, dt), t, state);
      break;
    }
    const { next, ev, transfer } = advance(state, inputs, dt, jump?.step === k, work);
    record(ev, t, state);
    if (transfers && transfer) for (const [key, v] of Object.entries(transfer)) {
      transfers[key] = (transfers[key] ?? 0) + v;
      if(material)material.movement[key][k]=v;
    }
    if(material&&inputs.rates)adjust(inputs.rates,k,dt);
    if (next.stocks.some((v) => !Number.isFinite(v))) {
      status = "diverged";
      out.push({ code: "diverged", severity: "error", message: `The run stopped at time ${+(t + dt).toPrecision(6)}: a value became infinite or undefined. Check for division by zero, or lower dt.` });
      break;
    }
    state = next;
  }
  return { ok: status === "completed", status, problems: out, method, dt, times, series, delayed, transit, boundary, ...(transfers ? { transfers } : {}), ...(material ? {material} : {}) };
}
