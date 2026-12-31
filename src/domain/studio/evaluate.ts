import { inferPolarities, loopDominance, type Dominance } from "@/domain/dynamics/dominance";
import { findLoops, type LoopReport } from "@/domain/dynamics/loops";
import { simulate, simulationSeries, type SimulationResult, type Impulse } from "@/domain/dynamics/simulate";
import { formatUnit, multiply, parseUnit } from "@/domain/dynamics/units";
import { control, type Assembly, type Goal } from "./assemble";
import { BOUNDS, fail, within, type Scenario } from "./format";
import { controller, scenario, type CoupledRun } from "./scenario";
import { inComponent, verifyTime, type TimingSummary } from "./temporal/summary";
import { withArrivals, type Arrival } from "./arrivals";
import { capacity, type Demand } from "./capacity";

export type Settings = Record<string, number>;
export type Reading = Goal & { value: number; at?: number; unit: string; pass?: boolean };
export type Result = {
  timing?: TimingSummary[];
  events?: CoupledRun; demands: Demand[]; run: SimulationResult; readings: Reading[]; passed: number; tested: number;
  negatives: { path: string; value: number; time: number }[];
};
export type Report = Result & { feedback: LoopReport; dominance?: Dominance };

export function prettyUnit(unit: string | undefined) {
  const known = new Map([
    ["m^2", "m²"], ["m^3", "m³"], ["m^3/hour", "m³/h"], ["1", ""], ["s", "s"], ["1/s", "s⁻¹"], ["1/s^2", "s⁻²"], ["rev/min", "rpm"],
    ["kg*m^2/s^3/a", "V"], ["kg*m^2/s^2/a", "N·m/A"], ["kg*m^2/s^3/a^2", "Ω"],
    ["kg*m^2/s^2/a^2", "H"], ["kg*m^2/s^2/k", "J/K"], ["kg*m^2/s^3/k", "W/K"],
    ["kg*m*m/s^2", "N·m"], ["kg*m^2/s^3", "W"], ["kg*m^2/s^2", "J"], ["kg*m^2", "kg·m²"],
    ["a", "A"], ["k", "K"], ["a/s", "A/s"], ["usd", "USD"], ["kwh", "kWh"], ["kwh/hour", "kW"]
  ]);
  return unit ? known.get(unit) ?? unit : "";
}
export function unitOf(a: Assembly, path: string) {
  const v = a.variables.get(path)?.part;
  return v && "unit" in v && v.unit ? v.unit : "";
}

export function measure(a: Assembly, run: SimulationResult, m: Goal): Reading {
  const times = run.times, values = run.series[m.variable], start = times[0];
  const lo = m.from !== undefined ? Math.ceil((m.from - start) / run.dt - 1e-8) : 0;
  const hi = m.until !== undefined ? Math.floor((m.until - start) / run.dt + 1e-8) : values.length - 1;
  let value = values[hi], at: number | undefined;
  let unit = unitOf(a, m.variable);
  switch (m.reading) {
    case "end": at = times[hi]; break;
    case "change": value -= values[lo]; break;
    case "minimum":
    case "maximum": {
      let ix = lo;
      for (let i = lo + 1; i <= hi; i++) if (m.reading === "minimum" ? values[i] < values[ix] : values[i] > values[ix]) ix = i;
      value = values[ix];
      at = times[ix];
      break;
    }
    case "mean":
    case "integral": {
      let total = 0;
      for (let i = lo; i < hi; i++) total += (values[i] + values[i + 1]) * run.dt / 2;
      if (m.reading === "integral") {
        value = total;
        unit = unit ? formatUnit(multiply(parseUnit(unit)!, parseUnit(a.book.time.unit)!)) : "";
      } else value = hi === lo ? values[hi] : total / (times[hi] - times[lo]);
      break;
    }
  }
  if (!Number.isFinite(value)) fail(m.name + " returned a non-finite reading. Check the model and window.");
  const pass = m.min === undefined && m.max === undefined ? undefined : (m.min === undefined || value >= m.min) && (m.max === undefined || value <= m.max);
  return { ...m, value, unit, ...(at !== undefined ? { at } : {}), ...(pass !== undefined ? { pass } : {}) };
}

export function evaluate(a: Assembly, overrides: Settings = {}, refine = false, account: boolean | "trace" = false, exercise?:string, impulse?: Impulse, arrivals?:Arrival[]): Result {
  return assess(simulate,a,overrides,refine,account,exercise,impulse,arrivals);
}

/** Screen many conditions against one installed design. A different
 * schedule changes controller input only. Rebuild the controller on each
 * run and compile the fixed dynamics only after checking the sample cap. */
export function designTrials(source:Assembly) {
  const a=structuredClone(source);
  let series:ReturnType<typeof simulationSeries>|undefined;
  const solve:typeof simulate=(graph,opts)=>(series??=simulationSeries(graph))(opts);
  return (overrides:Settings,refine:boolean,exercise?:string|Scenario)=>{
    if(!exercise||typeof exercise==="string") return assess(solve,a,overrides,refine,false,exercise);
    const variant={...a,book:{...a.book,scenarios:[exercise]}};
    return assess(solve,variant,overrides,refine,false,exercise.id);
  };
}

function assess(solve:typeof simulate,a:Assembly,overrides:Settings,refine:boolean,account:boolean|"trace",exercise?:string,impulse?:Impulse,arrivals?:Arrival[]):Result {
  control(a, overrides);
  if ((refine ? 2 : 1) * a.work > BOUNDS.samples)
    fail("Shorten the horizon or increase the step. The simulation exceeds the sample budget.");
  const demands = capacity(a, overrides);
  const graph = a.root.graph;
  const dt = graph.time.dt / (refine ? 2 : 1);
  const active = exercise ? controller(a,scenario(a,exercise),dt,overrides) : undefined;
  if(arrivals&&(Object.keys(overrides).length||impulse))fail("Use the open system as the initial condition for timed changes.");
  const sample=arrivals?withArrivals(a,arrivals,refine?2:1,active):active?.sample;
  const run = solve(graph, { overrides:active ? {...overrides,...active.initial} : overrides, impulse, account:!!account, traceTransfers:account==="trace", dt, sampledForcing:a.book.sampledForcing,sample,sensors:active?.sensors });
  const errors = run.problems.filter((p) => p.severity === "error");
  if (!run.ok) fail(errors.slice(0, 4).map((p) => p.message).join(" ") || "The model did not complete.");
  const negatives: Result["negatives"] = [];
  for (const { path, part } of a.variables.values()) {
    if (part.kind === "cloud") continue;
    const values = run.series[path];
    if (!values.every(Number.isFinite)) fail("A value at " + path + " is not finite. Check inputs or reduce the time step.");
    if (part.kind !== "stock" || !part.nonNegative) continue;
    const i = values.findIndex((v) => v < -1e-9);
    if (i >= 0) negatives.push({ path, value: values[i], time: run.times[i] });
  }
  const readings = a.goals.map((m) => measure(a, run, m));
  const tested = readings.filter((r) => r.pass !== undefined);
  const timing = verifyTime(a.timing,run);
  return { ...(active ? { events:active.finish() } : {}), demands, run, negatives, readings, ...(timing.length ? { timing } : {}),
    passed: tested.filter((r) => r.pass).length + timing.filter((s)=>s.status==="pass").length,
    tested: tested.length + timing.length };
}

export function analyze(a: Assembly, overrides: Settings = {}, exercise?:string): Report {
  const result = evaluate(a, overrides, false, true, exercise);
  const graph = a.root.graph;
  const feedback = findLoops(graph, inferPolarities(graph, result.run), 96);
  const work = feedback.loops.reduce((n, l) => n + l.length * result.run.times.length, 0);
  const dominance = work <= 750_000 ? loopDominance(graph, result.run, feedback.loops) : undefined;
  return { ...result, feedback, dominance };
}

export function health(result: Result, path = "") {
  const tests = result.readings.filter((r) => r.pass !== undefined && within(r.variable, path));
  const misses = tests.filter((r) => !r.pass);
  const negatives = result.negatives.filter((r) => within(r.path, path));
  const timing = inComponent(result.timing,path);
  return { tests, misses, negatives, timing, ok: misses.length === 0 && negatives.length === 0 && timing.every((s)=>s.status==="pass") };
}
