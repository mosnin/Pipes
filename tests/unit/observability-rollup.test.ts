import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { aggregate } from "@/domain/observability/aggregate";
import { operations } from "@/domain/observability/operations";
import { dayOf, planSweep, rollupDays, viewOf, type DayRollup } from "@/domain/observability/rollup";
import type { BusEvent, Observation } from "@/domain/observability/trace";
import { randomObservations, shuffled } from "../support/observability-arbitraries";
import { rng, seeds, type Rng } from "../support/systemgraph-arbitraries";

vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 100 });

const DAY = 86_400_000;
const BASE = Date.UTC(2026, 11, 1);
const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/** Random traces spread over a week (some run past midnight), and bus events with causes among themselves. */
function world(r: Rng): { obs: Observation[]; events: BusEvent[] } {
  const obs: Observation[] = [];
  for (let k = r.int(1, 4); k > 0; k--) {
    // Each batch of traces moves to a random day and hour; 23:59:58 makes some traces cross midnight.
    const ms = r.int(0, 6) * DAY + r.pick([0, 3_600_000, DAY - 2000]);
    for (const o of randomObservations(r, 3, 8)) obs.push({ ...o, id: `${o.id}_${k}`, traceId: `${o.traceId}_${k}`, ...(o.parentObservationId ? { parentObservationId: `${o.parentObservationId}_${k}` } : {}), startTime: shift(o.startTime, ms), endTime: shift(o.endTime, ms) });
  }
  const events: BusEvent[] = [];
  for (let i = r.int(0, 12); i > 0; i--) {
    const cause = events.length && r.chance(0.7) ? r.pick(events).id : r.chance(0.2) ? `ev_missing_${i}` : undefined;
    events.push({ id: `ev_${i}`, type: "x", source: r.pick(["podium", "operate"]), time: new Date(BASE + r.int(0, 7 * DAY)).toISOString(), ...(cause ? { causationid: cause } : {}), binding: r.chance(0.5) ? { nodeId: r.pick(["nd_a", "nd_b"]) } : {} });
  }
  return { obs, events };
}

/** The store's state: what was rolled, stored as JSON, and the raw rows left. */
type Store = { rollups: DayRollup[]; obs: Observation[]; events: BusEvent[] };

function sweep(s: Store, cutoff: string, crash = false): Store {
  const plan = planSweep(s.rollups, s.obs, s.events, cutoff);
  const rollups = [...s.rollups, ...(JSON.parse(JSON.stringify(plan.rollups)) as DayRollup[])];
  if (crash) return { ...s, rollups };
  const gone = new Set(plan.deleteObservations.map((o) => o.id));
  const goneEvents = new Set(plan.deleteEvents.map((e) => e.id));
  return { rollups, obs: s.obs.filter((o) => !gone.has(o.id)), events: s.events.filter((e) => !goneEvents.has(e.id)) };
}

const counts = (v: { traces: number; observations: number; nodes: unknown; edges: unknown }) => ({ traces: v.traces, observations: v.observations, nodes: v.nodes, edges: v.edges });

describe("daily rollups", () => {
  it("the view over raw rows counts exactly what the observed graph counts", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const { obs, events } = world(rng(s));
        expect(counts(viewOf([], obs, events))).toEqual(counts(aggregate(obs, events)));
      })
    );
  });

  it("a view over raw rows equals the view over rollups plus the remainder, through repeated and interrupted sweeps", () => {
    fc.assert(
      fc.property(seeds, fc.array(fc.integer({ min: 0, max: 9 }), { minLength: 1, maxLength: 5 }), fc.integer({ min: -1, max: 8 }), fc.integer({ min: 0, max: 4 }), (s, cuts, from, width) => {
        const r = rng(s);
        const { obs, events } = world(r);
        const window = from < 0 ? {} : { from: new Date(BASE + from * DAY + 5000).toISOString(), to: new Date(BASE + (from + width + 1) * DAY).toISOString() };
        const whole = viewOf([], obs, events, window);
        let store: Store = { rollups: [], obs: shuffled(r, obs), events: shuffled(r, events) };
        // Cutoffs only move forward, as the clock does; each one is the start of a UTC day.
        for (const c of [...cuts].sort((a, b) => a - b)) {
          const at = new Date(BASE + c * DAY).toISOString();
          if (r.chance(0.3)) {
            // Interrupted after the rollups were written: the view must not count those days twice.
            store = sweep(store, at, true);
            expect(viewOf(store.rollups, store.obs, store.events, window)).toEqual(whole);
          }
          store = sweep(store, at);
          expect(viewOf(store.rollups, store.obs, store.events, window)).toEqual(whole);
          // Sweeping again at the same cutoff rolls nothing and deletes nothing.
          const again = planSweep(store.rollups, store.obs, store.events, at);
          expect([again.rollups.length, again.deleteObservations.length, again.deleteEvents.length]).toEqual([0, 0, 0]);
          expect(store.obs.every((o) => !store.rollups.some((d) => d.traces.includes(o.traceId)))).toBe(true);
          expect(new Set(store.rollups.map((d) => d.day)).size).toBe(store.rollups.length);
        }
      })
    );
  });

  it("figures agree with the exact operations on a day of closed traces", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        // One day, nothing crossing midnight: the day's figures are S5's over that day.
        const obs = randomObservations(rng(s), 4, 10);
        const v = viewOf(rollupDays(obs), [], [], {});
        const ops = operations(obs, { start: new Date(BASE).toISOString(), end: new Date(BASE + DAY).toISOString() });
        expect(v.days).toEqual({ first: "2026-12-01", last: "2026-12-01" });
        expect(v.bottleneck).toBe(ops.bottleneck);
        for (const n of ops.nodes) {
          const f = v.figures.find((x) => x.key === n.key)!;
          expect(f.visits).toBe(n.visits);
          expect(f.service).toBeCloseTo(n.service, 9);
          expect(f.rho).toBeCloseTo(n.rho, 12);
          for (const [a, b] of [[f.ca, n.ca], [f.cs, n.cs]] as const) {
            expect(a === null).toBe(b === null);
            if (a !== null && b !== null) expect(a).toBeCloseTo(b, 9);
          }
        }
      })
    );
  });

  it("rolls a trace into the day it started, even when it ends the next day", () => {
    const o = (id: string, start: string, end: string, parent?: string): Observation => ({ id, traceId: "t", ...(parent ? { parentObservationId: parent } : {}), type: "span", name: id, startTime: start, endTime: end, level: "DEFAULT", binding: {}, source: "pipes" });
    const days = rollupDays([o("root", "2026-12-01T23:59:00.000Z", "2026-12-02T00:10:00.000Z"), o("late", "2026-12-02T00:05:00.000Z", "2026-12-02T00:06:00.000Z", "root")]);
    expect(days.map((d) => [d.day, d.traces, d.observations])).toEqual([["2026-12-01", ["t"], 2]]);
    expect(dayOf("2026-12-01T23:59:59.999Z")).toBe("2026-12-01");
  });
});
