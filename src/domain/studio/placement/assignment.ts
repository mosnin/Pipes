/**
 * Rectangular minimum cost assignment. Each row takes a distinct column.
 * A missing entry is a forbidden pair. Potentials stay integral. The returned
 * dual witness is checked separately from the augmenting path algorithm.
 */
export type Prices = (number | null)[][];
export type Assignment = { column: number[]; rows: number[]; columns: number[]; value: number };

export function minimum(prices: Prices): Assignment | undefined {
  const m = prices.length, n = prices[0]?.length ?? 0;
  if (m > n) return;
  // Row and column zero form a sentinel. Unreachable distances stay infinite.
  const u = Array(m + 1).fill(0), v = Array(n + 1).fill(0);
  const owner: number[] = Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    const distance: number[] = Array(n + 1).fill(Infinity);
    const back: number[] = Array(n + 1).fill(0);
    const used = new Uint8Array(n + 1);
    let j = 0;
    owner[0] = i;
    do {
      used[j] = 1;
      const r = owner[j];
      let next = 0, d = Infinity;
      for (let k = 1; k <= n; k++) if (!used[k]) {
        const p = prices[r - 1][k - 1];
        if (p !== null) {
          const alt = p - u[r] - v[k];
          if (alt < distance[k]) { distance[k] = alt; back[k] = j; }
        }
        if (distance[k] < d) { d = distance[k]; next = k; }
      }
      if (!Number.isFinite(d)) return;
      for (let k = 0; k <= n; k++) {
        if (used[k]) { u[owner[k]] += d; v[k] -= d; }
        else distance[k] -= d;
      }
      j = next;
    } while (owner[j]);
    do {
      const prev = back[j];
      owner[j] = owner[prev];
      j = prev;
    } while (j);
  }
  const column = Array(m).fill(-1);
  for (let j = 1; j <= n; j++) if (owner[j]) column[owner[j] - 1] = j - 1;
  return { column, rows: u.slice(1), columns: v.slice(1), value: -v[0] || 0 };
}

const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);

/** Any feasible assignment costs at least sum(rows)+sum(columns). Each row
 * contributes once and unused columns have non-positive potentials. */
export function proves(prices: Prices, { column, rows, columns, value }: Assignment) {
  if (prices.length !== rows.length || rows.length !== column.length || new Set(column).size !== rows.length ||
    !Number.isSafeInteger(value) || !rows.every(Number.isSafeInteger) ||
    !columns.every((v) => Number.isSafeInteger(v) && v <= 0) || sum(rows) + sum(columns) !== value) return false;
  let cost = 0;
  for (const [i, edges] of prices.entries()) {
    const j = column[i];
    if (edges.length !== columns.length || !Number.isInteger(j) || j < 0 || j >= columns.length) return false;
    const price = edges[j];
    if (price === null) return false;
    cost += price;
    for (const [k, entry] of edges.entries()) {
      if (entry !== null && (!Number.isSafeInteger(entry) || rows[i] + columns[k] > entry)) return false;
    }
  }
  return cost === value;
}
