/**
 * Online false discovery control across a stream of promotion tests (spec
 * section 6.4): LORD++ (Javanmard and Montanari 2018, in the form of Ramdas et
 * al. 2017). Each test t gets a level
 *   α_t = γ_t W₀ + (α − W₀) γ_{t−τ₁} + α Σ_{j≥2} γ_{t−τ_j},
 * where τ_j is the time of the j-th discovery and γ is a fixed nonincreasing
 * sequence summing to one, so the budget grows with past discoveries. With
 * independent p-values the false discovery rate stays at most α at every time.
 */

const GAMMA_SCALE = 0.07720838;

/** γ_j = 0.0772 · ln(max(j, 2)) / (j · e^{√ln j}), the sequence Javanmard and Montanari propose; it sums to about one. */
export function gamma(j: number): number {
  if (!Number.isInteger(j) || j < 1) return 0;
  return (GAMMA_SCALE * Math.log(Math.max(j, 2))) / (j * Math.exp(Math.sqrt(Math.log(j))));
}

export type LordDecision = { t: number; alpha: number; p: number; reject: boolean };

export function createLord(options: { alpha: number; w0?: number }) {
  const { alpha } = options;
  const w0 = options.w0 ?? alpha / 2;
  if (!(alpha > 0 && alpha < 1) || !(w0 >= 0 && w0 <= alpha)) throw new RangeError("alpha lies in (0, 1) and 0 ≤ w0 ≤ alpha.");
  const discoveries: number[] = [];
  let t = 0;
  return {
    /** The next test: its level, from the discoveries so far, and whether p rejects at it. */
    test(p: number): LordDecision {
      if (!(p >= 0 && p <= 1)) throw new RangeError("A p-value lies in [0, 1].");
      t += 1;
      let level = gamma(t) * w0;
      discoveries.forEach((tau, j) => {
        level += (j === 0 ? alpha - w0 : alpha) * gamma(t - tau);
      });
      const reject = p <= level;
      if (reject) discoveries.push(t);
      return { t, alpha: level, p, reject };
    },
    discoveries: () => [...discoveries]
  };
}
