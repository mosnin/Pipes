import { mixtureBoundary } from "./estimators";

/**
 * Decision rules that stay valid however often they are looked at (spec
 * section 6.4).
 *
 * Mixture SPRT for a mean difference (Johari, Pekelis and Walsh 2015): for
 * paired differences dᵢ with variance σ² and a normal mixing distribution of
 * scale τ² on the effect,
 *   Λ_n = √(σ² / (σ² + nτ²)) · exp(n² τ² d̄_n² / (2σ²(σ² + nτ²))),
 * and the always-valid p-value p_n = min(p_{n−1}, 1/Λ_n). Under the null Λ_n
 * is a nonnegative martingale, so P(ever p_n ≤ α) ≤ α (Ville's inequality).
 *
 * When σ² is not given it is estimated as it goes (a plug-in), and the test
 * does not look before `burnIn` units, where the estimate is too noisy to
 * trust; the variance used is never below the running estimate times a small
 * correction factor that shrinks as n grows. Law V3 checks the resulting rate
 * of ever rejecting under the null by simulation.
 */

export type SequentialState = { n: number; mean: number; sigma2: number; logLambda: number; p: number; reject: boolean };

export type MsprtOptions = { alpha: number; tau2: number; sigma2?: number; burnIn?: number };

export function createMsprt(options: MsprtOptions) {
  const { alpha, tau2 } = options;
  if (!(alpha > 0 && alpha < 1) || !(tau2 > 0)) throw new RangeError("alpha lies in (0, 1) and tau2 is positive.");
  const burnIn = options.burnIn ?? 20;
  let n = 0;
  let mean = 0;
  let m2 = 0;
  let p = 1;
  let state: SequentialState = { n: 0, mean: 0, sigma2: options.sigma2 ?? NaN, logLambda: 0, p: 1, reject: false };

  return {
    /** Adds one unit's difference; `side` limits rejection to effects of that sign (for one-sided tests). */
    push(d: number, side: 0 | 1 = 0): SequentialState {
      if (!Number.isFinite(d)) throw new RangeError("A difference is a finite number.");
      n += 1;
      const delta = d - mean;
      mean += delta / n;
      m2 += delta * (d - mean);
      // The plug-in: the unbiased running variance, inflated by (n + 1)/(n − 1) so the early units, whose estimate runs low, are not over-trusted.
      const sigma2 = options.sigma2 ?? (n > 1 ? (m2 / (n - 1)) * ((n + 1) / (n - 1)) : NaN);
      let logLambda = 0;
      if (n >= burnIn && sigma2 > 0) {
        const v = sigma2 + n * tau2;
        logLambda = 0.5 * Math.log(sigma2 / v) + (n * n * tau2 * mean * mean) / (2 * sigma2 * v);
        if (side === 0 || mean > 0) p = Math.min(p, Math.exp(-logLambda));
      }
      state = { n, mean, sigma2, logLambda, p, reject: p <= alpha };
      return state;
    },
    state: () => state
  };
}

/**
 * Non-inferiority for a guard metric: H₀: Δ ≤ −ε against Δ > −ε, one-sided.
 * The differences are shifted by ε and tested with the mixture SPRT, and only
 * evidence that the shifted mean is above zero counts.
 */
export function createNonInferiority(options: MsprtOptions & { epsilon: number }) {
  if (!(options.epsilon >= 0)) throw new RangeError("epsilon is zero or more.");
  const test = createMsprt(options);
  return { push: (d: number) => test.push(d + options.epsilon, 1), state: test.state };
}

/**
 * A running confidence sequence for a mean (Howard et al. 2021), from the
 * normal mixture boundary: P(∀n: μ ∈ C_n) ≥ 1 − α. Each new interval is
 * intersected with the last, which keeps the guarantee and never widens.
 */
export function createConfidenceSequence(options: { alpha: number; sigma2: number; rho?: number }) {
  let n = 0;
  let sum = 0;
  let lower = -Infinity;
  let upper = Infinity;
  return {
    push(x: number) {
      n += 1;
      sum += x;
      const r = mixtureBoundary(n, options.sigma2, options.alpha, options.rho) / n;
      lower = Math.max(lower, sum / n - r);
      upper = Math.min(upper, sum / n + r);
      return { n, mean: sum / n, lower, upper };
    }
  };
}

/** The canary's rollback rule (section 6.6, step 7): the sequence lies wholly below the incumbent's value. */
export const whollyBelow = (sequence: { upper: number }, incumbent: number) => sequence.upper < incumbent;
