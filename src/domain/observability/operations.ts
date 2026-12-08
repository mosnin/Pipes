import { keyOf } from "./aggregate";
import type { Observation } from "./trace";

/**
 * Operations from traces (spec section 10, roadmap S5): Little's law with its
 * window-edge bound, utilisation, the bottleneck and Kingman's waiting time,
 * per node of the observed graph. Times are epoch milliseconds.
 *
 * Little's law over a window [t0, t1] of length T:
 * - L, the mean number of items present, is (1/T) times the total time items
 *   spend inside the window (the integral of N(t)), computed exactly.
 * - λ is the number of arrivals inside the window over T.
 * - W is the mean time those arrivals spend in the system, counted up to t1
 *   for an item still present at t1.
 * Then T(L − λW) is exactly the time spent inside the window by items already
 * present at t0. So L = λW when no item crosses the left edge (in particular
 * on a closed window, where every item arrives and leaves inside it), and
 * otherwise 0 ≤ L − λW ≤ `bound`, the time items crossing either edge spend
 * inside the window, over T. A live L measured some other way (a sampled queue
 * length) that falls outside [λW, λW + bound] flags the node's data or its
 * stationarity.
 */

export type Item = { arrival: number; departure: number };

export type LittleReport = {
  /** Window length. */
  T: number;
  L: number;
  lambda: number;
  W: number;
  /** Arrivals inside the window. */
  arrivals: number;
  /** True when every item present arrives and leaves inside the window. */
  closed: boolean;
  /** Time inside the window of items crossing an edge, over T: L − λW lies in [0, bound]. */
  bound: number;
};

const overlap = (i: Item, t0: number, t1: number) => Math.max(0, Math.min(i.departure, t1) - Math.max(i.arrival, t0));

export function littlesLaw(items: readonly Item[], window: { start: number; end: number }): LittleReport {
  const { start: t0, end: t1 } = window;
  const T = t1 - t0;
  if (!(T > 0)) throw new RangeError("A window must have a positive length.");
  let area = 0;
  let edgeTime = 0;
  let arrivals = 0;
  let sojourn = 0;
  let closed = true;
  for (const i of items) {
    if (i.departure < i.arrival) throw new RangeError("An item cannot leave before it arrives.");
    const inside = overlap(i, t0, t1);
    const present = i.arrival < t1 && i.departure > t0;
    if (!present && !(i.arrival >= t0 && i.arrival < t1)) continue;
    area += inside;
    const crossesLeft = i.arrival < t0;
    const crossesRight = i.departure > t1;
    if (crossesLeft || crossesRight) {
      closed = false;
      edgeTime += inside;
    }
    if (!crossesLeft) {
      arrivals += 1;
      sojourn += Math.min(i.departure, t1) - i.arrival;
    }
  }
  const lambda = arrivals / T;
  const W = arrivals ? sojourn / arrivals : 0;
  return { T, L: area / T, lambda, W, arrivals, closed, bound: edgeTime / T };
}

/** Whether a separately measured L agrees with the law within its bound (and a relative tolerance). */
export function littleHolds(report: LittleReport, measuredL: number, tolerance = 1e-9): boolean {
  const lw = report.lambda * report.W;
  const slack = tolerance * Math.max(1, Math.abs(lw));
  return measuredL >= lw - slack && measuredL <= lw + report.bound + slack;
}

/** Coefficient of variation (population standard deviation over mean); null for fewer than two values or a zero mean. */
export function coefficientOfVariation(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  if (mean === 0) return null;
  const variance = xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length;
  return Math.sqrt(variance) / mean;
}

/**
 * Kingman's approximation for one server: W_q ≈ (ρ/(1 − ρ)) · ((c_a² + c_s²)/2) · s.
 * An approximation, exact for M/M/1 (c_a = c_s = 1). Infinite at ρ ≥ 1: the
 * queue grows without bound.
 */
export function kingmanWait(p: { rho: number; ca: number; cs: number; service: number }): number {
  if (p.rho >= 1) return Infinity;
  return (p.rho / (1 - p.rho)) * ((p.ca ** 2 + p.cs ** 2) / 2) * p.service;
}

/** The M/M/1 waiting time in queue, W_q = ρ s / (1 − ρ). */
export function mm1Wait(rho: number, service: number): number {
  return rho >= 1 ? Infinity : (rho * service) / (1 - rho);
}

export type Resource = { key: string; visitRatio: number; service: number; servers?: number };

/**
 * Utilisation ρ_j = λ v_j s_j / c_j at system arrival rate λ; the throughput
 * bound λ < min_j c_j / (v_j s_j); the bottleneck is the argmax of ρ (ties go
 * to the first key in order, so the answer never depends on input order).
 */
export function utilisation(resources: readonly Resource[], lambda: number) {
  const rows = [...resources]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((r) => ({ key: r.key, rho: (lambda * r.visitRatio * r.service) / (r.servers ?? 1), demand: (r.visitRatio * r.service) / (r.servers ?? 1) }));
  let bottleneck: string | null = null;
  let best = -Infinity;
  for (const r of rows) if (r.demand > 0 && r.rho > best) [best, bottleneck] = [r.rho, r.key];
  const maxDemand = Math.max(0, ...rows.map((r) => r.demand));
  return { rows: rows.map(({ key, rho }) => ({ key, rho })), bottleneck, throughputBound: maxDemand > 0 ? 1 / maxDemand : Infinity };
}

export type NodeOperations = {
  key: string;
  visits: number;
  /** Mean service time: mean observation duration, ms. */
  service: number;
  visitRatio: number;
  rho: number;
  little: LittleReport;
  ca: number | null;
  cs: number | null;
  /** Kingman's waiting time in queue, ms; null when either coefficient cannot be measured. */
  kingman: number | null;
};

export type Operations = { window: { start: string; end: string }; traces: number; lambda: number; nodes: NodeOperations[]; bottleneck: string | null; throughputBound: number };

/**
 * Per node of the observed graph over a window: each observation is an item
 * (arrival at its start, departure at its end) at the node it is keyed to.
 * The system's arrivals are its traces' roots that start in the window, so a
 * node's visit ratio is its visits per trace. Trace roots stand for whole
 * executions and are left out, as in the comparison. One server per node.
 */
export function operations(observations: readonly Observation[], window: { start: string; end: string }): Operations {
  const t0 = Date.parse(window.start);
  const t1 = Date.parse(window.end);
  const T = t1 - t0;
  if (!(T > 0)) throw new RangeError("A window must have a positive length.");
  const roots = observations.filter((o) => !o.parentObservationId);
  const startsInside = (o: Observation) => Date.parse(o.startTime) >= t0 && Date.parse(o.startTime) < t1;
  const traces = new Set(roots.filter(startsInside).map((o) => o.traceId)).size;
  const lambda = traces / T;
  const groups = new Map<string, Observation[]>();
  for (const o of observations) {
    const key = keyOf(o);
    if (key.startsWith("trace:")) continue;
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }
  const nodes: NodeOperations[] = [];
  for (const [key, list] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const items = list.map((o) => ({ arrival: Date.parse(o.startTime), departure: Date.parse(o.endTime) }));
    const inside = items.filter((i) => i.arrival >= t0 && i.arrival < t1);
    const durations = inside.map((i) => i.departure - i.arrival);
    const visits = inside.length;
    const service = visits ? durations.reduce((a, b) => a + b, 0) / visits : 0;
    const starts = inside.map((i) => i.arrival).sort((a, b) => a - b);
    const gaps = starts.slice(1).map((s, j) => s - starts[j]);
    const ca = coefficientOfVariation(gaps);
    const cs = coefficientOfVariation(durations);
    const rho = (visits / T) * service;
    nodes.push({ key, visits, service, visitRatio: traces ? visits / traces : 0, rho, little: littlesLaw(items, { start: t0, end: t1 }), ca, cs, kingman: ca === null || cs === null ? null : kingmanWait({ rho, ca, cs, service }) });
  }
  const u = utilisation(
    nodes.map((n) => ({ key: n.key, visitRatio: n.visitRatio, service: n.service })),
    lambda
  );
  return { window, traces, lambda, nodes, bottleneck: traces ? u.bottleneck : null, throughputBound: u.throughputBound };
}
