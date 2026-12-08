import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { expectedCalibrationError } from "@/domain/evals/calibration";
import { brier, expectedScore, logScore } from "@/domain/evals/scoring";
import { seededUniform } from "@/domain/evals/estimators";
import { SEED } from "../support/evals-random";

fc.configureGlobal({ seed: 20261208, numRuns: 500 });

const prob = fc.double({ min: 0.001, max: 0.999, noNaN: true });

describe("proper scores", () => {
  it("V2 propriety: reporting the true probability minimises the expected score, for Brier and log", () => {
    fc.assert(
      fc.property(prob, prob, (p, q) => {
        for (const score of [brier, logScore]) {
          const honest = expectedScore(score, q, q);
          const reported = expectedScore(score, p, q);
          if (reported < honest - 1e-12) return false;
          // Strict away from p = q.
          if (Math.abs(p - q) > 1e-3 && !(reported > honest)) return false;
        }
        return true;
      })
    );
  });

  it("scores the edges as they should", () => {
    expect([brier(1, 1), brier(0, 1), brier(0.5, 0)]).toEqual([0, 1, 0.25]);
    expect(logScore(0, 1)).toBe(Infinity);
    expect(() => brier(1.2, 1)).toThrow();
  });
});

describe("calibration", () => {
  it("is near zero for calibrated forecasts, large for overconfident ones, and reports its bins", () => {
    const u = seededUniform(SEED);
    const calibrated = Array.from({ length: 20_000 }, () => {
      const p = u();
      return { p, y: u() < p ? 1 : 0 };
    });
    const overconfident = calibrated.map((f) => ({ p: f.p > 0.5 ? 0.99 : 0.01, y: f.y }));
    const a = expectedCalibrationError(calibrated, 10);
    expect(a.ece).toBeLessThan(0.02);
    expect(a.binCount).toBe(10);
    expect(a.bins.every((b) => b.n === 2000)).toBe(true);
    expect(expectedCalibrationError(overconfident, 10).ece).toBeGreaterThan(0.2);
    expect(expectedCalibrationError([{ p: 0.3, y: 1 }], 10).binCount).toBe(1);
  });
});
