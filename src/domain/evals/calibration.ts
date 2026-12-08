/**
 * Calibration (spec section 6.3): expected calibration error over K bins of
 * equal mass (Guo et al. 2017), ECE = Σ_k (n_k/n) |acc_k − conf_k|, where a
 * bin's confidence is its mean forecast and its accuracy the share of its
 * outcomes that came true. Always reported with the bin count, because ECE
 * depends on it.
 */

export type CalibrationBin = { n: number; confidence: number; accuracy: number };
export type Calibration = { ece: number; bins: CalibrationBin[]; binCount: number };

export function expectedCalibrationError(forecasts: ReadonlyArray<{ p: number; y: number }>, binCount = 10): Calibration {
  if (!Number.isInteger(binCount) || binCount < 1) throw new RangeError("binCount is a whole number of at least 1.");
  const n = forecasts.length;
  if (!n) throw new RangeError("No forecasts to calibrate.");
  for (const f of forecasts) if (!(f.p >= 0 && f.p <= 1) || (f.y !== 0 && f.y !== 1)) throw new RangeError("Each forecast is a probability and an outcome of 0 or 1.");
  // Equal mass: sort by forecast (ties by outcome, so the order is fixed) and cut into K runs whose sizes differ by at most one.
  const sorted = [...forecasts].sort((a, b) => a.p - b.p || a.y - b.y);
  const k = Math.min(binCount, n);
  const bins: CalibrationBin[] = [];
  for (let j = 0; j < k; j++) {
    const part = sorted.slice(Math.floor((j * n) / k), Math.floor(((j + 1) * n) / k));
    bins.push({ n: part.length, confidence: part.reduce((a, f) => a + f.p, 0) / part.length, accuracy: part.reduce((a, f) => a + f.y, 0) / part.length });
  }
  return { ece: bins.reduce((a, b) => a + (b.n / n) * Math.abs(b.accuracy - b.confidence), 0), bins, binCount: k };
}
