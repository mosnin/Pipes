import { aggregate, keyOf, type EdgeStats, type NodeStats, type ObservedGraph } from "./aggregate";
import { kingmanWait, utilisation } from "./operations";
import type { BusEvent, Observation } from "./trace";

/**
 * Daily rollups (ADR 0006, consequences): the counts and the S5 figures of
 * each node, kept per UTC day after the raw rows are swept.
 *
 * Unit of rollup. A trace is rolled whole, into the day its first
 * observation started; a bus event into the day it happened. The sweep's
 * cutoff is the start of a UTC day, so a day is either entirely rolled or
 * entirely raw, and ingest refuses anything that would land in a rolled day.
 *
 * What a day holds. Its traces' node stats and trace edges (exactly what
 * `aggregate` gives for those traces), the bus edges of the events of that
 * day, the key of every event (so a later effect can still find its cause),
 * and per node the sums the S5 figures are made of: visits, the sum and the
 * sum of squares of durations, and the same three for the gaps between
 * consecutive arrivals at the node within the day. Every sum is over whole
 * milliseconds; sums of squares are BigInt (stored as decimal strings), so
 * every sum is exact and adding days is associative.
 *
 * No overlap. A view reads rollups plus the raw rows that are in no rollup:
 * raw rows of a rolled trace, a rolled event or a rolled day are left out
 * (they can only exist between a rollup's write and the deletion that follows
 * it). So rolling a day and re-rolling it change nothing, and a view over raw
 * rows equals the view over rollups plus the raw remainder.
 *
 * Interarrival gaps are taken within a day, never across two: that is the
 * figure a daily rollup can keep exactly, and the raw view uses the same rule.
 */

const DAY_MS = 86_400_000;

/** The UTC day (YYYY-MM-DD) an instant falls in. */
export const dayOf = (t: string | number) => new Date(typeof t === "number" ? t : Date.parse(t)).toISOString().slice(0, 10);

/** The start of the UTC day an instant falls in. */
export const dayStart = (t: string | number) => `${dayOf(t)}T00:00:00.000Z`;

export type FigureSums = { visits: number; durSum: number; durSq: string; gapCount: number; gapSum: number; gapSq: string };

export type DayRollup = {
  day: string;
  /** Trace ids rolled into this day, sorted. */
  traces: string[];
  observations: number;
  nodes: NodeStats[];
  /** Trace edges of this day's traces and bus edges whose effect happened this day. */
  edges: EdgeStats[];
  figures: Record<string, FigureSums>;
  /** Bus event id to its node key, for every event of this day. */
  events: Record<string, string>;
};

export const busKeyOf = (e: BusEvent) => (e.binding.nodeId ? `node:${e.binding.nodeId}` : `source:${e.source}`);

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const edgeOrder = (a: EdgeStats, b: EdgeStats) => byText(a.evidence, b.evidence) || byText(a.from, b.from) || byText(a.to, b.to);

/** The start of each trace: its earliest observation. */
export function traceStarts(observations: readonly Observation[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const o of observations) {
    const s = out.get(o.traceId);
    if (s === undefined || o.startTime < s) out.set(o.traceId, o.startTime);
  }
  return out;
}

function figuresOf(observations: readonly Observation[]): Record<string, FigureSums> {
  const arrivals = new Map<string, Array<[number, number]>>();
  for (const o of observations) {
    const key = keyOf(o);
    if (key.startsWith("trace:")) continue;
    const a = Date.parse(o.startTime);
    arrivals.set(key, [...(arrivals.get(key) ?? []), [a, Date.parse(o.endTime) - a]]);
  }
  const out: Record<string, FigureSums> = {};
  for (const key of [...arrivals.keys()].sort(byText)) {
    const list = arrivals.get(key)!.sort((x, y) => x[0] - y[0]);
    let durSum = 0;
    let durSq = BigInt(0);
    let gapSum = 0;
    let gapSq = BigInt(0);
    list.forEach(([a, d], i) => {
      durSum += d;
      durSq += BigInt(d) * BigInt(d);
      if (i > 0) {
        const g = a - list[i - 1][0];
        gapSum += g;
        gapSq += BigInt(g) * BigInt(g);
      }
    });
    out[key] = { visits: list.length, durSum, durSq: durSq.toString(), gapCount: list.length - 1, gapSum, gapSq: gapSq.toString() };
  }
  return out;
}

/**
 * Rolls observations and bus events into days. `causes` maps event ids to
 * node keys for causes that are not among `events` (events rolled earlier);
 * an event whose cause is found nowhere draws no edge, as in `aggregate`.
 */
export function rollupDays(observations: readonly Observation[], events: readonly BusEvent[] = [], causes: Readonly<Record<string, string>> = {}): DayRollup[] {
  const starts = traceStarts(observations);
  const byDay = new Map<string, { obs: Observation[]; events: BusEvent[] }>();
  const slot = (day: string) => byDay.get(day) ?? byDay.set(day, { obs: [], events: [] }).get(day)!;
  for (const o of observations) slot(dayOf(starts.get(o.traceId)!)).obs.push(o);
  for (const e of events) slot(dayOf(e.time)).events.push(e);
  const keys: Record<string, string> = { ...causes };
  for (const e of events) keys[e.id] = busKeyOf(e);
  return [...byDay.keys()].sort(byText).map((day) => {
    const { obs, events: own } = byDay.get(day)!;
    const g = aggregate(obs);
    const bus = new Map<string, EdgeStats>();
    for (const e of own) {
      const cause = e.causationid !== undefined && e.causationid !== e.id ? keys[e.causationid] : undefined;
      if (cause === undefined) continue;
      const to = busKeyOf(e);
      const k = `${cause}\u0000${to}`;
      bus.set(k, { from: cause, to, evidence: "bus", count: (bus.get(k)?.count ?? 0) + 1 });
    }
    return {
      day,
      traces: [...new Set(obs.map((o) => o.traceId))].sort(byText),
      observations: obs.length,
      nodes: g.nodes,
      edges: [...g.edges, ...bus.values()].sort(edgeOrder),
      figures: figuresOf(obs),
      events: Object.fromEntries(own.map((e) => [e.id, busKeyOf(e)] as const).sort(([a], [b]) => byText(a, b)))
    };
  });
}

/** The raw rows no rollup covers: not of a rolled trace, event or day. */
export function remainder(rollups: readonly DayRollup[], observations: readonly Observation[], events: readonly BusEvent[] = []) {
  const days = new Set(rollups.map((r) => r.day));
  const traces = new Set(rollups.flatMap((r) => r.traces));
  const rolledEvents = new Set(rollups.flatMap((r) => Object.keys(r.events)));
  const starts = traceStarts(observations);
  return {
    observations: observations.filter((o) => !traces.has(o.traceId) && !days.has(dayOf(starts.get(o.traceId)!))),
    events: events.filter((e) => !rolledEvents.has(e.id) && !days.has(dayOf(e.time)))
  };
}

export type NodeFigures = {
  key: string;
  visits: number;
  /** Mean service time, ms. */
  service: number;
  visitRatio: number;
  rho: number;
  ca: number | null;
  cs: number | null;
  kingman: number | null;
};

export type ObservedView = ObservedGraph & {
  /** The days covered, first and last inclusive; null when nothing is. */
  days: { first: string; last: string } | null;
  figures: NodeFigures[];
  bottleneck: string | null;
  throughputBound: number;
};

/** Coefficient of variation from exact sums: population deviation over mean; null under two values or at a zero mean. */
function cvFromSums(n: number, sum: number, sq: bigint): number | null {
  if (n < 2 || sum === 0) return null;
  const N = BigInt(n);
  const S = BigInt(sum);
  const variance = Number(sq * N - S * S) / (n * n);
  return Math.sqrt(Math.max(0, variance)) / (sum / n);
}

/**
 * The view over days: counts summed, figures from the summed sums over the
 * days' span (whole days from `from`'s day to `to`'s, else from the first day
 * to the last). Raw rows are rolled the same way on the fly, so this is the
 * one definition both kinds of row are read through.
 */
export function viewOf(rollups: readonly DayRollup[], observations: readonly Observation[] = [], events: readonly BusEvent[] = [], window: { from?: string; to?: string } = {}): ObservedView {
  const known: Record<string, string> = {};
  for (const r of rollups) Object.assign(known, r.events);
  const rest = remainder(rollups, observations, events);
  const fromDay = window.from ? dayOf(window.from) : undefined;
  // `to` is exclusive: a day is in when it starts before `to`.
  const inside = (day: string) => (fromDay === undefined || day >= fromDay) && (window.to === undefined || Date.parse(`${day}T00:00:00.000Z`) < Date.parse(window.to));
  const days = [...rollups, ...rollupDays(rest.observations, rest.events, known)].filter((d) => inside(d.day)).sort((a, b) => byText(a.day, b.day));

  const nodes = new Map<string, NodeStats>();
  const edges = new Map<string, EdgeStats>();
  const sums = new Map<string, { visits: number; durSum: number; durSq: bigint; gapCount: number; gapSum: number; gapSq: bigint }>();
  let traces = 0;
  let count = 0;
  for (const d of days) {
    traces += d.traces.length;
    count += d.observations;
    for (const n of d.nodes) {
      const m = nodes.get(n.key) ?? { key: n.key, count: 0, errors: 0, durationMs: 0, costMicroUsd: 0, types: {} };
      m.count += n.count;
      m.errors += n.errors;
      m.durationMs += n.durationMs;
      m.costMicroUsd += n.costMicroUsd;
      for (const [t, c] of Object.entries(n.types)) m.types[t as keyof NodeStats["types"]] = (m.types[t as keyof NodeStats["types"]] ?? 0) + (c ?? 0);
      nodes.set(n.key, m);
    }
    for (const e of d.edges) {
      const k = `${e.evidence}\u0000${e.from}\u0000${e.to}`;
      edges.set(k, { ...e, count: (edges.get(k)?.count ?? 0) + e.count });
    }
    for (const [key, f] of Object.entries(d.figures)) {
      const s = sums.get(key) ?? { visits: 0, durSum: 0, durSq: BigInt(0), gapCount: 0, gapSum: 0, gapSq: BigInt(0) };
      s.visits += f.visits;
      s.durSum += f.durSum;
      s.durSq += BigInt(f.durSq);
      s.gapCount += f.gapCount;
      s.gapSum += f.gapSum;
      s.gapSq += BigInt(f.gapSq);
      sums.set(key, s);
    }
  }

  const span = days.length ? { first: fromDay ?? days[0].day, last: window.to ? dayOf(Date.parse(window.to) - 1) : days.at(-1)!.day } : null;
  const T = span ? Date.parse(`${span.last}T00:00:00.000Z`) - Date.parse(`${span.first}T00:00:00.000Z`) + DAY_MS : 0;
  const figures: NodeFigures[] = [...sums.keys()].sort(byText).map((key) => {
    const s = sums.get(key)!;
    const service = s.visits ? s.durSum / s.visits : 0;
    const rho = T > 0 ? s.durSum / T : 0;
    const ca = cvFromSums(s.gapCount, s.gapSum, s.gapSq);
    const cs = cvFromSums(s.visits, s.durSum, s.durSq);
    return { key, visits: s.visits, service, visitRatio: traces ? s.visits / traces : 0, rho, ca, cs, kingman: ca === null || cs === null ? null : kingmanWait({ rho, ca, cs, service }) };
  });
  const u = utilisation(
    figures.map((f) => ({ key: f.key, visitRatio: f.visitRatio, service: f.service })),
    T > 0 ? traces / T : 0
  );
  return {
    traces,
    observations: count,
    nodes: [...nodes.values()].map((n) => ({ ...n, types: Object.fromEntries(Object.entries(n.types).sort(([a], [b]) => byText(a, b))) })).sort((a, b) => byText(a.key, b.key)),
    edges: [...edges.values()].sort(edgeOrder),
    days: span,
    figures,
    bottleneck: traces ? u.bottleneck : null,
    throughputBound: u.throughputBound
  };
}

/**
 * One sweep, pure: which raw rows roll and which are deleted. Traces that
 * started before `cutoff` and events that happened before it are expired; the
 * ones not already in a rollup (and not in a rolled day) become new day
 * rollups. Every expired row is deleted, rolled now or before. Running it
 * again on its own output rolls nothing and deletes nothing.
 */
export function planSweep(rollups: readonly DayRollup[], observations: readonly Observation[], events: readonly BusEvent[], cutoff: string) {
  const starts = traceStarts(observations);
  const expiredObs = observations.filter((o) => starts.get(o.traceId)! < cutoff);
  const expiredEvents = events.filter((e) => e.time < cutoff);
  const known: Record<string, string> = {};
  for (const r of rollups) Object.assign(known, r.events);
  for (const e of events) known[e.id] = busKeyOf(e);
  const fresh = remainder(rollups, expiredObs, expiredEvents);
  return { rollups: rollupDays(fresh.observations, fresh.events, known), deleteObservations: expiredObs, deleteEvents: expiredEvents };
}
