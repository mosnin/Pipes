/**
 * Reorthogonalized block Krylov reachability test. For sensing take Aᵀ.
 * Use one coordinate per independent dedicated input, or per measurement
 * in the dual. Keep columns normalized to avoid forming large powers of A.
 */
const norm = (v: number[]) => Math.hypot(...v);

function remove(q: number[], basis: number[][]) {
  for (let repeat = 0; repeat < 2; repeat++) for (const col of basis) {
    let p = 0;
    for (let i = 0; i < q.length; i++) p += col[i] * q[i];
    for (let i = 0; i < q.length; i++) q[i] -= p * col[i];
  }
  return norm(q);
}

export function operator(matrix: number[][], dual: boolean) {
  const scale = norm(matrix.map(norm)) || 1;
  if (!Number.isFinite(scale)) throw new Error("Rescale the states before testing numerical rank.");
  return matrix.map((row, i) => row.map((v, j) => (dual ? matrix[j][i] : v) / scale));
}

function product(matrix: number[][], x: number[]) {
  const out: number[] = [];
  for (const row of matrix) {
    let value = 0;
    for (let i = 0; i < x.length; i++) value += row[i] * x[i];
    out.push(value);
  }
  return out;
}

export function span(matrix: number[][], channels: number[], floor: number, explain = false) {
  const n = matrix.length;
  const unit = (i: number) => { const v = Array<number>(n).fill(0); v[i] = 1; return v; };
  const basis = channels.map(unit);
  const residuals: number[] = [];
  // The basis grows during this traversal. Once no new direction survives,
  // the span is approximately invariant under the chosen operator.
  for (const q of basis) {
    if (basis.length === n) break;
    const next = product(matrix, q);
    const size = remove(next, basis);
    if (size > floor) {
      residuals.push(size);
      basis.push(next.map((v) => v / size));
    }
  }
  const rank = basis.length;
  const gain = residuals.length ? Math.min(...residuals) : null;
  if (rank === n || !explain) return { rank, gain };
  // Pick a stable real vector in the orthogonal complement. It gives a
  // perturbation invisible to the sensors or a direction unreachable by
  // the inputs in this frozen linear approximation.
  let witness: number[] = [], largest = 0;
  for (let i = 0; i < n; i++) {
    const v = unit(i);
    const size = remove(v, basis);
    if (size > largest) {
      largest = size;
      witness = v.map((x) => x / size);
    }
  }
  const residual = norm(basis.map((q) => remove(product(matrix, q), basis)));
  return { rank, gain, witness, residual };
}

export function numerical(fine: number[][], coarse: number[][], selected: number[], floor: number) {
  const first = span(fine, selected, floor, true);
  const second = span(coarse, selected, floor * 10, true);
  const lower = first.rank <= second.rank ? first : second;
  return { full: lower.rank === fine.length, rank: lower.rank, fine: first.rank, coarse: second.rank,
    stable: first.rank === second.rank, gain: lower.gain,
    ...(lower.witness ? { witness: lower.witness, residual: lower.residual } : {}) };
}
