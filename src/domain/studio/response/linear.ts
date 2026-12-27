import { fail } from "../format";

// Columns correspond to scaled initial stock changes. Each column contains
// one series per scaled output. Only small symmetric matrices are factored.
export type Responses = number[][][];
export const zeros = (n: number) => Array<number>(n).fill(0);
export function square(n: number) { return Array.from({length: n}, () => zeros(n)); }
export function magnitude(values: number[]) { return Math.hypot(...values); }

export function at(columns: Responses, tick: number) {
  return columns.map(signals => signals.map(series => series[tick]));
}

export function product(columns: number[][], vector: number[]) {
  const answer = zeros(columns[0].length);
  columns.forEach((column, i) => {
    for (let j = 0; j < column.length; j++) answer[j] += column[j] * vector[i];
  });
  return answer;
}

function dot(x: number[], y: number[]) {
  let result = 0;
  for (let j = 0; j < x.length; j++) result += x[j] * y[j];
  return result;
}

function gram(x: number[][]) {
  const g = square(x.length);
  for (let i = 0; i < x.length; i++) for (let j = 0; j <= i; j++) g[i][j] = g[j][i] = dot(x[i], x[j]);
  return g;
}

/** Cyclic Jacobi diagonalization of a symmetric positive semidefinite
 * matrix. Scaling first avoids assuming signals of order one. Break ties
 * deterministically, but never assert uniqueness of a repeated direction. */
export function modes(matrix: number[][]) {
  const n = matrix.length;
  const scale = Math.max(...matrix.map((row, i) => row[i]));
  if (!Number.isFinite(scale) || scale < 0) fail("Response overflow. Recheck units and scales.");
  const m = matrix.map(row => row.map(x => x / (scale || 1)));
  const basis = square(n);
  for (let i = 0; i < n; i++) basis[i][i] = 1;
  function rotate(row: number[], i: number, j: number, c: number, s: number) {
    const x = row[i], y = row[j];
    row[i] = c * x - s * y;
    row[j] = s * x + c * y;
  }
  for (let sweep = 0; sweep < 32; sweep++) {
    let changed = false;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = m[i][i], b = m[j][j], v = m[i][j];
      if (Math.abs(v) < 8 * Number.EPSILON) continue;
      changed = true;
      const r = (b - a) / (2 * v);
      const t = (r < 0 ? -1 : 1) / (Math.abs(r) + Math.hypot(1, r));
      const c = 1 / Math.hypot(1, t), s = c * t;
      m[i][i] = a - t * v;
      m[j][j] = b + t * v;
      m[i][j] = m[j][i] = 0;
      for (let k = 0; k < n; k++) {
        rotate(basis[k], i, j, c, s);
        if (k === i || k === j) continue;
        rotate(m[k], i, j, c, s);
        m[i][k] = m[k][i];
        m[j][k] = m[k][j];
      }
    }
    if (!changed) break;
    if (sweep === 31) fail("The response directions did not converge.");
  }
  return basis.map((_, i) => {
    const vector = basis.map(row => row[i]);
    const lead = vector.reduce((v, x) => Math.abs(x) > Math.abs(v) ? x : v, 0);
    if (lead < 0) for (let k = 0; k < n; k++) vector[k] *= -1;
    const eigenvalue = m[i][i];
    if (eigenvalue < -1e-10 || !Number.isFinite(eigenvalue)) fail("Unreliable response matrix.");
    const gain = Math.sqrt(Math.max(0, eigenvalue) * scale);
    if (!Number.isFinite(gain)) fail("Rescale the response before comparing signals.");
    return { gain, vector };
  }).sort((l, r) => r.gain - l.gain);
}

export function scan(columns: Responses) {
  const n = columns.length;
  const intervals = columns[0][0].length - 1;
  const mean = square(n);
  const envelope: number[] = [];
  const singles = zeros(n);
  let peak = 0;
  for (let k = 0; k <= intervals; k++) {
    const matrix = gram(at(columns, k));
    const weight = (k === 0 || k === intervals ? .5 : 1) / intervals;
    for (let i = 0; i < n; i++) {
      singles[i] = Math.max(singles[i], Math.sqrt(matrix[i][i]));
      for (let j = 0; j < n; j++) mean[i][j] += weight * matrix[i][j];
    }
    envelope.push(modes(matrix)[0].gain);
    if (envelope[k] > envelope[peak]) peak = k;
  }
  const order = modes(gram(at(columns, peak)));
  const peakGain = order[0].gain;
  const pattern = order[0].vector;
  const window = modes(mean);
  // Squaring a matrix squares its condition number. Resolve directions
  // only above a relative floor and a dimensionless absolute noise floor.
  const floor = Math.max(1e-10, window[0].gain * 1e-6);
  const rank = window.filter(m => m.gain > floor).length;
  const gap = n === 1 ? 1 : (peakGain - order[1].gain) / (peakGain || 1);
  const prediction = envelope.map((_, k) => product(at(columns, k), pattern));
  return { envelope, peak, peakGain, pattern, gap, singles, mean, window, rank, floor, prediction };
}
