/**
 * Proper scores for probabilistic outputs (spec section 6.3). Lower is better.
 *
 * Law V2 (propriety): for every true probability q and report p, the expected
 * score under y ∼ Bernoulli(q) is smallest at p = q, and only there. A
 * forecaster gains nothing by reporting anything but what it believes.
 */

const check = (p: number, y: number) => {
  if (!(p >= 0 && p <= 1)) throw new RangeError("A probability lies in [0, 1].");
  if (y !== 0 && y !== 1) throw new RangeError("An outcome is 0 or 1.");
};

/** Brier: (p − y)². */
export function brier(p: number, y: number): number {
  check(p, y);
  return (p - y) ** 2;
}

/** Log score: −[y ln p + (1 − y) ln(1 − p)]; infinite for certainty that turns out wrong. */
export function logScore(p: number, y: number): number {
  check(p, y);
  return -(y === 1 ? Math.log(p) : Math.log(1 - p));
}

export type Score = (p: number, y: number) => number;

/** The expected score of report p when the outcome is 1 with probability q. */
export function expectedScore(score: Score, p: number, q: number): number {
  return q * score(p, 1) + (1 - q) * score(p, 0);
}

/** The mean score over forecasts. */
export function meanScore(score: Score, forecasts: ReadonlyArray<{ p: number; y: number }>): number {
  if (!forecasts.length) throw new RangeError("No forecasts to score.");
  return forecasts.reduce((a, f) => a + score(f.p, f.y), 0) / forecasts.length;
}
