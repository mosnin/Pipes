import { compile, type Compiled } from "@/domain/dynamics/compile";
import { finiteDynamics } from "@/domain/dynamics/simulate";
import { control, type Assembly } from "../assemble";
import { unitOf } from "../evaluate";
import { fail } from "../format";
import type { Arc } from "./structure";

export const MAX_STATES = 48;
type Delay = ReturnType<typeof finiteDynamics>["delays"][number];

/** Trace references through algebraic variables. A stock terminates a trace.
 * Derivatives include actual material transfers in either direction. Delayed
 * signals enter the last lag coordinate. Each lag has its own dynamics. */
function pattern(c: Compiled, delays: Delay[], n: number) {
  const links = new Map(delays.map((d) => [d.edgeId, d]));
  const influences = new Map<string, Set<number>>();
  c.stocks.forEach((stock, i) => influences.set(stock, new Set([i])));
  const add = (set: Set<number>, name: string, edge?: string) => {
    const lag = edge && links.get(edge);
    if (lag) set.add(lag.offset + lag.stages - 1);
    else for (const i of influences.get(name) ?? []) set.add(i);
  };
  for (const key of c.order) {
    const set = new Set<number>();
    for (const [source, edge] of c.reads.get(key)!) add(set, source, edge);
    influences.set(key, set);
  }
  const reads = Array.from({ length: n }, () => new Set<number>());
  c.stocks.forEach((key, i) => {
    for (const source of c.outflows.get(key) ?? []) add(reads[i], source);
    for (const input of c.inflows.get(key) ?? []) add(reads[i], input.flow, input.edgeId);
  });
  for (const d of delays) {
    add(reads[d.offset], d.from);
    for (let i = d.offset; i < d.offset + d.stages; i++) {
      reads[i].add(i);
      if (i !== d.offset) reads[i].add(i - 1);
    }
  }
  return reads.flatMap((set, i) => [...set].sort((a, b) => a - b).map((j): Arc => [j, i]));
}

export type State = { path: string; label: string; hidden: boolean; value: number; scale: number; unit: string };

export function model(a: Assembly, tick: number, settings: Record<string, number>, scales: Record<string, number>) {
  control(a, settings);
  const { compiled: c, problems, blackBoxes } = compile(a.root.graph);
  if (!c) return fail(problems.find((r) => r.severity === "error")?.message ?? "Check the model equations.");
  if (blackBoxes.length) fail("Open the black boxes before analyzing state placement.");
  if (!c.stocks.length) fail("Add at least one stock to place a channel.");
  if (c.delays.some((d) => d.order === "pipeline"))
    fail("Pipeline delays need their full history. Use Shock response or a finite lag model.");
  const n = c.stocks.length + c.delays.reduce((s, d) => s + Number(d.order), 0);
  if (n > MAX_STATES) fail("Choose a smaller model with up to 48 states including lag stages.");
  if (tick < 0 || !Number.isInteger(tick) || tick > Math.round((c.graph.time.stop - c.graph.time.start) / c.graph.time.dt))
    fail("Choose a sample inside the model horizon.");
  for (const [key, scale] of Object.entries(scales)) {
    if (!c.stocks.includes(key) || !Number.isFinite(scale) || scale < 1e-12 || scale > 1e15) fail("Invalid stock scale at " + key + ".");
  }
  const { point, time, rates, delays } = finiteDynamics(c, { overrides: settings, sampledForcing: a.book.sampledForcing }, tick);
  const finite = (v: number) => {
    if (!Number.isFinite(v)) fail("Non-finite state or derivative. Check the operating point and scales.");
    return v;
  };
  const states: State[] = c.stocks.map((path, i) => ({
    path, label: a.variables.get(path)?.part.name ?? path, hidden: false, value: finite(point[i]),
    scale: scales[path] ?? Math.max(1, Math.abs(point[i])), unit: unitOf(a, path)
  }));
  for (const d of delays) for (let k = 0; k < d.stages; k++) {
    const value = finite(point[d.offset + k]);
    states.push({ path: "lag/" + d.edgeId + "/" + (k + 1), label: d.from + " → " + d.to + " · " + (k + 1) + "/" + d.stages,
      hidden: true, value, scale: Math.max(1, Math.abs(value)), unit: unitOf(a, d.kind === "material" ? d.to : d.from) });
  }
  const arcs = pattern(c, delays, n);
  const base = rates(point).map(finite);
  const fine = states.map(() => Array<number>(n).fill(0));
  const coarse = states.map(() => Array<number>(n).fill(0));
  const uncertain: Arc[] = [];
  // Freeze time and exogenous inputs throughout. Compare two step sizes
  // and opposite slopes so a switch is not reported as a smooth response.
  for (let j = 0; j < n; j++) {
    const sample = (h: number) => {
      const x = [...point];
      x[j] += h * states[j].scale;
      if (x[j] === point[j]) fail("Choose a larger scale for " + states[j].path + ".");
      return rates(x).map(finite);
    };
    const h = 1e-5, up = sample(h), down = sample(-h), a = sample(2 * h), b = sample(-2 * h);
    for (let i = 0; i < n; i++) {
      const scale = h * states[i].scale;
      const plus = finite((up[i] - base[i]) / scale), minus = finite((base[i] - down[i]) / scale);
      fine[i][j] = finite((up[i] - down[i]) / (2 * scale));
      coarse[i][j] = finite((a[i] - b[i]) / (4 * scale));
      if (Math.max(Math.abs(plus - minus), Math.abs(fine[i][j] - coarse[i][j])) >
          1e-7 + .01 * Math.max(Math.abs(plus), Math.abs(minus))) uncertain.push([j, i]);
    }
  }
  const drift = Math.hypot(...base.map((v, i) => v / states[i].scale));
  return { time, unit: a.book.time.unit, tick, states, arcs, fine, coarse, uncertain, drift: finite(drift) };
}

export type DynamicModel = ReturnType<typeof model>;
