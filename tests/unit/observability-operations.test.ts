import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { coefficientOfVariation, kingmanWait, littleHolds, littlesLaw, mm1Wait, operations, utilisation, type Item } from "@/domain/observability/operations";
import { normalizeObservation } from "@/domain/observability/trace";
import { shuffled } from "../support/observability-arbitraries";
import { rng, seeds, type Rng } from "../support/systemgraph-arbitraries";

vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 200 });

const close = (a: number, b: number, rel = 1e-9) => Math.abs(a - b) <= rel * Math.max(1, Math.abs(a), Math.abs(b));

/** Items with whole-number times; `inside` keeps every item within [t0, t1]. */
function items(r: Rng, t0: number, t1: number, inside: boolean): Item[] {
  return Array.from({ length: r.int(0, 40) }, () => {
    const lo = inside ? t0 : t0 - 50;
    const hi = inside ? t1 : t1 + 50;
    const a = r.int(lo, hi);
    return { arrival: a, departure: r.int(a, inside ? t1 : hi + 50) };
  });
}

/** ∫ N(t) dt over [t0, t1] by unit steps, which is exact for whole-number times. */
function bruteArea(xs: readonly Item[], t0: number, t1: number) {
  let area = 0;
  for (let t = t0; t < t1; t++) area += xs.filter((i) => i.arrival <= t && i.departure >= t + 1).length;
  return area;
}

describe("Little's law", () => {
  it("L = λW to 1e-9 on every closed window", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const t0 = r.int(0, 1000);
        const t1 = t0 + r.int(1, 400);
        const xs = items(r, t0, t1, true);
        const rep = littlesLaw(xs, { start: t0, end: t1 });
        return rep.closed && rep.bound === 0 && close(rep.L, rep.lambda * rep.W) && close(rep.L * rep.T, bruteArea(xs, t0, t1)) && littleHolds(rep, rep.L);
      })
    );
  });

  it("on open windows the discrepancy stays within its bound, and is exactly the left edge's time inside", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const t0 = r.int(0, 1000);
        const t1 = t0 + r.int(1, 400);
        const xs = items(r, t0, t1, false);
        const rep = littlesLaw(xs, { start: t0, end: t1 });
        const gap = rep.L - rep.lambda * rep.W;
        const left = xs.filter((i) => i.arrival < t0).reduce((a, i) => a + Math.max(0, Math.min(i.departure, t1) - t0), 0) / rep.T;
        return gap >= -1e-9 && gap <= rep.bound + 1e-9 && close(gap, left) && close(rep.L * rep.T, bruteArea(xs, t0, t1)) && littleHolds(rep, rep.L);
      })
    );
  });

  it("refuses an empty window and an item that leaves before it arrives", () => {
    expect(() => littlesLaw([], { start: 5, end: 5 })).toThrow(RangeError);
    expect(() => littlesLaw([{ arrival: 3, departure: 2 }], { start: 0, end: 5 })).toThrow(RangeError);
    const rep = littlesLaw([{ arrival: 1, departure: 3 }], { start: 0, end: 4 });
    expect(littleHolds(rep, 0.9)).toBe(false);
  });
});

describe("waiting and utilisation", () => {
  it("Kingman equals the M/M/1 formula when both coefficients of variation are 1", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.999, noNaN: true }), fc.double({ min: 0.001, max: 1e6, noNaN: true }), (rho, s) => close(kingmanWait({ rho, ca: 1, cs: 1, service: s }), mm1Wait(rho, s))),
      { numRuns: 500 }
    );
    expect(kingmanWait({ rho: 1, ca: 0.5, cs: 0.5, service: 1 })).toBe(Infinity);
    expect(kingmanWait({ rho: 0.5, ca: 0, cs: 0, service: 3 })).toBe(0);
    expect(coefficientOfVariation([2, 2, 2])).toBe(0);
    expect(coefficientOfVariation([1])).toBeNull();
  });

  it("the bottleneck is the argmax of utilisation, whatever order the network is listed in", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const network = Array.from({ length: r.int(1, 12) }, (_, i) => ({ key: `n${String(i).padStart(2, "0")}`, visitRatio: r.int(0, 8) / 2, service: r.int(1, 60), servers: r.int(1, 3) }));
        const lambda = r.int(1, 100) / 1000;
        const u = utilisation(shuffled(r, network), lambda);
        const rho = (n: (typeof network)[number]) => (lambda * n.visitRatio * n.service) / n.servers;
        const busy = network.filter((n) => n.visitRatio > 0);
        const best = busy.length ? Math.max(...busy.map(rho)) : null;
        const expected = best === null ? null : busy.find((n) => rho(n) === best)!.key;
        const demand = Math.max(0, ...network.map((n) => (n.visitRatio * n.service) / n.servers));
        return u.bottleneck === expected && (demand === 0 ? u.throughputBound === Infinity : close(u.throughputBound * demand, 1)) && JSON.stringify(u) === JSON.stringify(utilisation(network, lambda));
      })
    );
  });
});

describe("operations per node", () => {
  it("reads visits, service time, utilisation, the bottleneck and Kingman's wait from observations", () => {
    const at = (s: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, s)).toISOString();
    const obs = [0, 10, 20, 30].flatMap((t, k) => [
      normalizeObservation({ id: `r${k}`, traceId: `t${k}`, type: "agent", name: "run", startTime: at(t), endTime: at(t + 8) }),
      normalizeObservation({ id: `a${k}`, traceId: `t${k}`, parentObservationId: `r${k}`, name: "plan", startTime: at(t), endTime: at(t + 2), binding: { nodeId: "plan" } }),
      normalizeObservation({ id: `b${k}`, traceId: `t${k}`, parentObservationId: `r${k}`, name: "fetch", startTime: at(t + 2), endTime: at(t + 2 + (k % 2 ? 6 : 4)), binding: { nodeId: "fetch" } })
    ]);
    const ops = operations(obs, { start: at(0), end: at(40) });
    expect(ops.traces).toBe(4);
    expect(ops.nodes.map((n) => [n.key, n.visits, n.service, n.visitRatio])).toEqual([
      ["node:fetch", 4, 5000, 1],
      ["node:plan", 4, 2000, 1]
    ]);
    const fetch = ops.nodes[0];
    expect(fetch.rho).toBeCloseTo(0.5, 12);
    expect(ops.bottleneck).toBe("node:fetch");
    expect(ops.throughputBound).toBeCloseTo(1 / 5000, 15);
    expect(fetch.ca).toBe(0);
    expect(fetch.cs).toBeCloseTo(0.2, 12);
    expect(fetch.kingman).toBeCloseTo(1 * ((0 + 0.04) / 2) * 5000, 9);
    expect(fetch.little.closed).toBe(true);
    expect(fetch.little.L).toBeCloseTo(fetch.little.lambda * fetch.little.W, 12);
  });
});
