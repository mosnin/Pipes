/**
 * Estimators and their uncertainty (spec section 6.3, roadmap S6). Each turns
 * a set of unit scores into one number and an interval:
 * - a proportion with the Wilson interval;
 * - a paired difference between two versions on the same units, with a naive
 *   and a clustered standard error (units that share a cluster are not
 *   independent, and the naive interval is then too narrow);
 * - a quantile with a distribution-free interval from order statistics, and a
 *   confidence sequence for it when it is watched over time;
 * - a percentile bootstrap for anything else, recording its resamples and seed.
 *
 * Levels are two-sided confidence levels in (0, 1), for example 0.95.
 */

export type Interval = { estimate: number; lower: number; upper: number; level: number };

/** The standard normal distribution function, through erfc with fractional error below 1.2e-7 (Numerical Recipes' erfcc). */
export function normalCdf(x: number): number {
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  return 0.5 * erfc(-x / Math.SQRT2);
}

function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const v = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? v : 2 - v;
}

/** The standard normal quantile (Acklam's approximation, relative error below 1.2e-9). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) {
    if (p === 0) return -Infinity;
    if (p === 1) return Infinity;
    throw new RangeError("p must lie in [0, 1].");
  }
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= 1 - lo) {
    const q = p - 0.5;
    const r = q * q;
    return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

const zOf = (level: number) => {
  if (!(level > 0 && level < 1)) throw new RangeError("A level lies strictly between 0 and 1.");
  return normalQuantile(1 - (1 - level) / 2);
};

/** Wilson's interval for a proportion: (p̂ + z²/2n ± z √(p̂(1−p̂)/n + z²/4n²)) / (1 + z²/n). */
export function wilson(successes: number, n: number, level = 0.95): Interval {
  if (!Number.isInteger(n) || n < 1 || !Number.isInteger(successes) || successes < 0 || successes > n) throw new RangeError("Need whole numbers with 0 ≤ successes ≤ n and n ≥ 1.");
  const z = zOf(level);
  const p = successes / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { estimate: p, lower: Math.max(0, centre - half), upper: Math.min(1, centre + half), level };
}

export type PairedDifference = Interval & { n: number; se: number; naiveSe: number; clusters: number | null };

/**
 * The mean of dᵢ = m(v′, i) − m(v, i) with its interval. With `clusters` (one
 * label per unit) the standard error is clustered, following Miller (2024):
 * SE² = (1/n²) Σ_c (Σ_{i∈c} (dᵢ − d̄))². Without, it is s_d / √n.
 */
export function pairedDifference(d: readonly number[], options: { clusters?: readonly string[]; level?: number } = {}): PairedDifference {
  const n = d.length;
  if (n < 2) throw new RangeError("A paired difference needs at least two units.");
  if (options.clusters && options.clusters.length !== n) throw new RangeError("One cluster label per unit.");
  const level = options.level ?? 0.95;
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const naiveSe = Math.sqrt(d.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) / n);
  let se = naiveSe;
  let clusters: number | null = null;
  if (options.clusters) {
    const sums = new Map<string, number>();
    options.clusters.forEach((c, i) => sums.set(c, (sums.get(c) ?? 0) + (d[i] - mean)));
    clusters = sums.size;
    se = Math.sqrt([...sums.values()].reduce((a, s) => a + s * s, 0)) / n;
  }
  const z = zOf(level);
  return { estimate: mean, lower: mean - z * se, upper: mean + z * se, level, n, se, naiveSe, clusters };
}

function logChoose(n: number, k: number): number {
  return logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
}

/** Lanczos' log gamma, enough for binomial weights. */
function logGamma(x: number): number {
  const g = 7;
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const y = x - 1;
  let a = c[0];
  const t = y + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (y + i);
  return 0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(a);
}

/** P(Bin(n, q) ≤ k) for every k, as one array. */
function binomialCdf(n: number, q: number): number[] {
  const out: number[] = [];
  let acc = 0;
  for (let k = 0; k <= n; k++) {
    acc += Math.exp(logChoose(n, k) + k * Math.log(q) + (n - k) * Math.log(1 - q));
    out.push(Math.min(1, acc));
  }
  return out;
}

export type QuantileInterval = Interval & { q: number; lowerRank: number; upperRank: number };

/**
 * The q-quantile with a distribution-free interval [X_(l), X_(u)]: the
 * number of observations below the true quantile is Bin(n, q), so the ranks
 * are chosen to hold at least `level` of that distribution between them.
 * Null when n is too small for any pair of ranks to reach the level.
 */
export function quantileInterval(xs: readonly number[], q: number, level = 0.95): QuantileInterval | null {
  if (!(q > 0 && q < 1)) throw new RangeError("q lies strictly between 0 and 1.");
  const sorted = [...xs].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return null;
  const cdf = binomialCdf(n, q);
  const tail = (1 - level) / 2;
  // l: the largest rank with P(C ≤ l − 1) ≤ tail; u: the smallest with P(C ≥ u) ≤ tail. C counts observations below Q.
  let l = 0;
  while (l < n && cdf[l] <= tail) l += 1;
  let u = n;
  while (u > 1 && 1 - cdf[u - 2] <= tail) u -= 1;
  if (l < 1 || u > n || u <= l) return null;
  const estimate = sorted[Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1))];
  return { estimate, lower: sorted[l - 1], upper: sorted[u - 1], level, q, lowerRank: l, upperRank: u };
}

/**
 * The normal mixture boundary for a sum S_n of increments with variance proxy
 * σ² each: with V = nσ² and mixing precision ρ, P(∃n: |S_n| ≥ b_n) ≤ α for
 * b_n = √((V + ρ) ln((V + ρ)/(ρ α²))) (Robbins; Howard et al. 2021). A
 * confidence sequence holds at every n at once, however often it is read.
 */
export function mixtureBoundary(n: number, sigma2: number, alpha: number, rho = sigma2 * 100): number {
  const v = n * sigma2 + rho;
  return Math.sqrt(v * Math.log(v / (rho * alpha * alpha)));
}

/** A confidence sequence for a mean, given each unit's variance proxy (σ² = (b − a)²/4 bounds any variable in [a, b]). */
export function meanConfidenceSequence(xs: readonly number[], sigma2: number, level = 0.95, rho?: number): Interval {
  const n = xs.length;
  if (n < 1) throw new RangeError("A confidence sequence needs at least one unit.");
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const r = mixtureBoundary(n, sigma2, 1 - level, rho) / n;
  return { estimate: mean, lower: mean - r, upper: mean + r, level };
}

/**
 * A confidence sequence for the q-quantile (Howard and Ramdas 2022): the
 * count below the true quantile is a sum of Bernoulli(q) increments
 * (variance proxy 1/4), so the ranks nq ± b_n hold it at every n at once.
 */
export function quantileConfidenceSequence(xs: readonly number[], q: number, level = 0.95): QuantileInterval | null {
  if (!(q > 0 && q < 1)) throw new RangeError("q lies strictly between 0 and 1.");
  const sorted = [...xs].sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return null;
  const b = mixtureBoundary(n, 0.25, 1 - level, 25);
  const l = Math.floor(n * q - b);
  const u = Math.floor(n * q + b) + 1;
  if (l < 1 || u > n) return null;
  const estimate = sorted[Math.min(n - 1, Math.max(0, Math.ceil(q * n) - 1))];
  return { estimate, lower: sorted[l - 1], upper: sorted[u - 1], level, q, lowerRank: l, upperRank: u };
}

/** A seeded uniform generator on [0, 1) (mulberry32), so a resampling can be repeated exactly from its record. */
export function seededUniform(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type BootstrapInterval = Interval & { resamples: number; seed: number };

/** A percentile bootstrap interval for any statistic, with the resample count and seed it ran with. */
export function bootstrap(xs: readonly number[], statistic: (sample: readonly number[]) => number, options: { resamples?: number; seed: number; level?: number }): BootstrapInterval {
  const n = xs.length;
  if (n < 1) throw new RangeError("A bootstrap needs at least one unit.");
  const resamples = options.resamples ?? 2000;
  const level = options.level ?? 0.95;
  const u = seededUniform(options.seed);
  const stats: number[] = [];
  const sample = new Array<number>(n);
  for (let b = 0; b < resamples; b++) {
    for (let i = 0; i < n; i++) sample[i] = xs[Math.floor(u() * n)];
    stats.push(statistic(sample));
  }
  stats.sort((a, b) => a - b);
  const at = (p: number) => stats[Math.min(resamples - 1, Math.max(0, Math.floor(p * resamples)))];
  return { estimate: statistic(xs), lower: at((1 - level) / 2), upper: at(1 - (1 - level) / 2), level, resamples, seed: options.seed };
}
