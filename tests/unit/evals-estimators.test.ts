import { describe, expect, it, vi } from "vitest";
import { bootstrap, normalCdf, normalQuantile, pairedDifference, quantileConfidenceSequence, quantileInterval, seededUniform, wilson } from "@/domain/evals/estimators";
import { SEED, seededNormal } from "../support/evals-random";

vi.setConfig({ testTimeout: 300_000 });

/** Exact coverage of Wilson's interval at (n, p): the binomial mass of the counts whose interval holds p. */
function exactCoverage(n: number, p: number): number {
  let logC = 0;
  let total = 0;
  for (let k = 0; k <= n; k++) {
    if (k > 0) logC += Math.log((n - k + 1) / k);
    const w = wilson(k, n);
    if (w.lower <= p && p <= w.upper) total += Math.exp(logC + k * Math.log(p) + (n - k) * Math.log(1 - p));
  }
  return total;
}

describe("estimators", () => {
  it("the normal functions invert each other", () => {
    for (const p of [0.001, 0.025, 0.2, 0.5, 0.8, 0.975, 0.999]) expect(normalCdf(normalQuantile(p))).toBeCloseTo(p, 6);
    expect(normalQuantile(0.975)).toBeCloseTo(1.959964, 5);
  });

  it("Wilson: simulated coverage matches the exact coverage, which averages within 1.5 points of nominal for n ≥ 30", () => {
    const u = seededUniform(SEED);
    // Simulation, 10,000 samples per case, against the exact figure (three standard errors of slack).
    for (const [n, p] of [[30, 0.5], [100, 0.2], [400, 0.1]] as const) {
      let hit = 0;
      for (let s = 0; s < 10_000; s++) {
        let k = 0;
        for (let i = 0; i < n; i++) if (u() < p) k += 1;
        const w = wilson(k, n);
        if (w.lower <= p && p <= w.upper) hit += 1;
      }
      expect(Math.abs(hit / 10_000 - exactCoverage(n, p))).toBeLessThan(3 * Math.sqrt(0.05 * 0.95 / 10_000));
    }
    // Exact, over p from 0.05 to 0.95: the mean within 1.5 points, and the oscillation's worst case within 2.5.
    for (const n of [30, 60, 100, 400]) {
      const cs = Array.from({ length: 91 }, (_, j) => exactCoverage(n, 0.05 + j / 100));
      expect(Math.abs(cs.reduce((a, b) => a + b, 0) / cs.length - 0.95)).toBeLessThan(0.015);
      expect(Math.min(...cs)).toBeGreaterThan(0.925);
    }
    expect(wilson(0, 10).lower).toBe(0);
    expect(wilson(10, 10).upper).toBe(1);
    expect(() => wilson(11, 10)).toThrow();
  });

  it("clustered errors: the clustered interval covers near nominal where the naive one does not", () => {
    const z = seededNormal(SEED + 1);
    let clustered = 0;
    let naive = 0;
    const runs = 1000;
    for (let run = 0; run < runs; run++) {
      const d: number[] = [];
      const labels: string[] = [];
      for (let c = 0; c < 40; c++) {
        const shared = z();
        for (let i = 0; i < 10; i++) {
          d.push(0.1 + shared + z());
          labels.push(`c${c}`);
        }
      }
      const r = pairedDifference(d, { clusters: labels });
      if (r.lower <= 0.1 && 0.1 <= r.upper) clustered += 1;
      if (r.estimate - 1.959964 * r.naiveSe <= 0.1 && 0.1 <= r.estimate + 1.959964 * r.naiveSe) naive += 1;
      expect(r.clusters).toBe(40);
    }
    expect(clustered / runs).toBeGreaterThan(0.92);
    expect(naive / runs).toBeLessThan(0.75);
  });

  it("the paired difference without clusters is the mean with s_d/√n", () => {
    const r = pairedDifference([1, 2, 3, 4]);
    expect(r.estimate).toBe(2.5);
    expect(r.se).toBeCloseTo(Math.sqrt(5 / 3 / 4), 12);
    expect(r.clusters).toBeNull();
  });

  it("the quantile interval from order statistics covers at its level, for any distribution", () => {
    const z = seededNormal(SEED + 2);
    const truth = 1.2815515655446004; // the 0.9 quantile of N(0, 1)
    let hit = 0;
    for (let run = 0; run < 2000; run++) {
      const xs = Array.from({ length: 200 }, () => Math.exp(z()));
      const r = quantileInterval(xs, 0.9)!;
      if (r.lower <= Math.exp(truth) && Math.exp(truth) <= r.upper) hit += 1;
    }
    expect(hit / 2000).toBeGreaterThan(0.94);
    expect(quantileInterval([1, 2, 3], 0.5)).toBeNull();
  });

  it("the quantile confidence sequence holds at every look in at least 95% of runs", () => {
    const z = seededNormal(SEED + 3);
    let held = 0;
    for (let run = 0; run < 300; run++) {
      const xs: number[] = [];
      let ok = true;
      for (let i = 1; i <= 1000; i++) {
        xs.push(z());
        if (i % 50 === 0) {
          const r = quantileConfidenceSequence(xs, 0.5);
          if (r && (r.lower > 0 || r.upper < 0)) ok = false;
        }
      }
      if (ok) held += 1;
    }
    expect(held / 300).toBeGreaterThanOrEqual(0.95);
  });

  it("the bootstrap records its resamples and seed, and the same record gives the same interval", () => {
    const z = seededNormal(SEED + 4);
    const xs = Array.from({ length: 80 }, () => 3 + z());
    const mean = (s: readonly number[]) => s.reduce((a, b) => a + b, 0) / s.length;
    const a = bootstrap(xs, mean, { resamples: 2000, seed: 7 });
    expect(bootstrap(xs, mean, { resamples: 2000, seed: 7 })).toEqual(a);
    expect([a.resamples, a.seed]).toEqual([2000, 7]);
    expect(a.lower).toBeLessThan(a.estimate);
    expect(a.upper).toBeGreaterThan(a.estimate);
  });
});
