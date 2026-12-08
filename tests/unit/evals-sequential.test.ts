import { describe, expect, it, vi } from "vitest";
import { normalCdf, seededUniform } from "@/domain/evals/estimators";
import { createLord, gamma } from "@/domain/evals/multiplicity";
import { createConfidenceSequence, createMsprt, createNonInferiority, whollyBelow } from "@/domain/evals/sequential";
import { SEED, seededNormal } from "../support/evals-random";

vi.setConfig({ testTimeout: 300_000 });

const ALPHA = 0.05;
const TAU2 = 0.04;

describe("sequential tests", () => {
  it("V3 anytime validity: under a true null, 2,000 runs of 5,000 steps checked after every step reject at most α + 0.01 of the time", () => {
    const z = seededNormal(SEED);
    let rejected = 0;
    for (let run = 0; run < 2000; run++) {
      const test = createMsprt({ alpha: ALPHA, tau2: TAU2 });
      for (let step = 0; step < 5000; step++) {
        if (test.push(z()).reject) {
          rejected += 1;
          break;
        }
      }
    }
    expect(rejected / 2000).toBeLessThanOrEqual(ALPHA + 0.01);
  });

  it("V4 power: an effect of 0.2 standard deviations is found within 2,000 steps in at least 80% of runs", () => {
    const z = seededNormal(SEED + 1);
    let found = 0;
    for (let run = 0; run < 500; run++) {
      const test = createMsprt({ alpha: ALPHA, tau2: TAU2 });
      for (let step = 0; step < 2000; step++) {
        if (test.push(0.2 + z()).reject) {
          found += 1;
          break;
        }
      }
    }
    expect(found / 500).toBeGreaterThanOrEqual(0.8);
  });

  it("non-inferiority rejects for a variant no worse than the margin, never on the wrong side", () => {
    const z = seededNormal(SEED + 2);
    const fine = createNonInferiority({ alpha: ALPHA, tau2: TAU2, epsilon: 0.1 });
    const worse = createNonInferiority({ alpha: ALPHA, tau2: TAU2, epsilon: 0.1 });
    let a = fine.state();
    let b = worse.state();
    for (let i = 0; i < 3000; i++) {
      a = fine.push(z());
      b = worse.push(-0.4 + z());
    }
    expect(a.reject).toBe(true);
    expect(b.reject).toBe(false);
  });

  it("a confidence sequence holds the mean at every step in at least 95% of runs, and only narrows", () => {
    const z = seededNormal(SEED + 3);
    let covered = 0;
    let narrowed = true;
    for (let run = 0; run < 500; run++) {
      const cs = createConfidenceSequence({ alpha: ALPHA, sigma2: 1 });
      let ok = true;
      let width = Infinity;
      for (let i = 0; i < 1000; i++) {
        const c = cs.push(0.3 + z());
        if (c.upper - c.lower > width) narrowed = false;
        width = c.upper - c.lower;
        if (c.lower > 0.3 || c.upper < 0.3) ok = false;
      }
      if (ok) covered += 1;
    }
    expect(narrowed).toBe(true);
    expect(covered / 500).toBeGreaterThanOrEqual(0.95);
    expect(whollyBelow({ upper: 0.2 }, 0.3)).toBe(true);
  });

  it("V5 LORD: with 20% true effects, the false discovery proportion averaged over 500 streams is at most the target plus 0.02", () => {
    const u = seededUniform(SEED + 4);
    const z = seededNormal(SEED + 5);
    let fdp = 0;
    let discoveries = 0;
    for (let stream = 0; stream < 500; stream++) {
      const lord = createLord({ alpha: ALPHA });
      let falses = 0;
      let rejections = 0;
      for (let t = 0; t < 1000; t++) {
        const effect = u() < 0.2;
        const p = 1 - normalCdf((effect ? 3 : 0) + z());
        if (lord.test(p).reject) {
          rejections += 1;
          if (!effect) falses += 1;
        }
      }
      discoveries += rejections;
      fdp += rejections ? falses / rejections : 0;
    }
    expect(fdp / 500).toBeLessThanOrEqual(ALPHA + 0.02);
    // Not vacuous: the procedure does find the true effects.
    expect(discoveries / 500).toBeGreaterThan(20);
    let sum = 0;
    for (let j = 1; j <= 1_000_000; j++) sum += gamma(j);
    expect(sum).toBeLessThanOrEqual(1);
  });
});
