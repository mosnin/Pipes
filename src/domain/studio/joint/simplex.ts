import { fail } from "../format";
import { one, zero, type Q } from "../invariance/fraction";

// The first n rows of a problem are the explicit lower bounds -xᵢ ≤ -Lᵢ.
// All proof terms refer to the original, unshifted inequalities.
export type Halfspace = { a: Q[]; b: Q };
export type Term = { row: number; multiplier: Q };
export type Answer =
  | { status: "infeasible"; gap: Q; dual: Term[] }
  | { status: "optimal"; cost: Q; x: Q[]; dual: Term[] };
export const zeros = (n: number): Q[] => Array(n).fill(zero);
export function basis(n: number, i: number, value: Q = one) {
  const unit = zeros(n);
  unit[i] = value;
  return unit;
}
export function dot(a: Q[], x: Q[]) {
  let sum = zero;
  for (let i = 0; i < a.length; i++) if (a[i].n) sum = sum.plus(a[i].times(x[i]));
  return sum;
}
export function slack(row: Halfspace, x: Q[]) {
  return row.b.minus(dot(row.a, x));
}

// Independent verifier. For an optimum, the feasible point and a nonnegative
// combination of rows attain the same objective bound. For an empty region,
// the combination proves 0 ≤ -gap. No pivot, tolerance or float is trusted.
export function certified(rows: Halfspace[], c: Q[], answer: Answer): boolean {
  const n = c.length;
  if (!n || rows.some(r => r.a.length !== n) || answer.dual.length > n + 1) return false;
  const total = answer.status === "optimal" ? c.slice() : zeros(n);
  const seen = new Set<number>();
  let bound = zero;
  for (const { row, multiplier } of answer.dual) {
    if (!Number.isInteger(row) || !rows[row] || seen.has(row) || multiplier.n <= 0n) return false;
    seen.add(row);
    for (let j = 0; j < n; j++) total[j] = total[j].plus(rows[row].a[j].times(multiplier));
    bound = bound.minus(rows[row].b.times(multiplier));
  }
  if (total.some(q => q.n)) return false;
  if (answer.status === "infeasible") return bound.n > 0n && !bound.cmp(answer.gap);
  return answer.x.length === n && !bound.cmp(answer.cost) && !bound.cmp(dot(c, answer.x)) &&
    rows.every(row => slack(row, answer.x).n >= 0n);
}

export class Budget {
  operations = 0;
  pivots = 0;
  queries = 0;
  spend(amount: number) {
    this.operations += amount;
    if (this.operations > 5_000_000 || this.pivots > 4096 || this.queries > 256)
      fail("Joint analysis is incomplete. Reduce controls, conditions or the number of projection edges.");
  }
}

// Exact two-phase simplex with a compact dictionary. A row represents
// Bᵢ = rᵢ - Dᵢ N. The nonbasic columns have width n+1 even with many faces.
// A single artificial variable raises every upper bound for phase I.
// Bland's rule handles zero steps and cycling. Reuse a feasible basis across
// support queries, but verify every result against the original rows.
export function oracle(rows: Halfspace[], n: number, work = new Budget()) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 48 || rows.length <= n || rows.length > 4096 ||
    rows.some(r => r.a.length !== n)) fail("Use 1 to 48 controls and at most 4,096 inequalities.");
  const lower = rows.slice(0, n).map((r, i) => {
    if (r.a.some((v, j) => v.cmp(i === j ? one.neg() : zero))) fail("Missing a control lower bound.");
    return r.b.neg();
  });
  const constraints = rows.slice(n);
  const artificial = rows.length;
  const basic = constraints.map((_, i) => i + n);
  const free = [...lower.map((_, i) => i), artificial];
  work.spend(rows.length * (n + 1));
  const D = constraints.map(row => [...row.a, one.neg()]);
  const r = constraints.map(row => slack(row, lower));
  const pivot = (i: number, j: number) => {
    work.pivots++;
    work.spend(r.length + free.length);
    const k = D[i][j];
    r[i] = r[i].over(k);
    D[i] = D[i].map((v, t) => (t === j ? one : v).over(k));
    for (let s = 0; s < r.length; s++) {
      const f = D[s][j];
      if (s === i || !f.n) continue;
      work.spend(free.length + 1);
      r[s] = r[s].minus(f.times(r[i]));
      for (let t = 0; t < free.length; t++) {
        const product = f.times(D[i][t]);
        D[s][t] = t === j ? product.neg() : D[s][t].minus(product);
      }
    }
    [free[j], basic[i]] = [basic[i], free[j]];
  };
  const minimize = (weight: (id: number) => Q, phaseOne: boolean) => {
    for (;;) {
      work.spend(r.length + free.length);
      const reduced = free.map(weight);
      for (let i = 0; i < basic.length; i++) {
        const v = weight(basic[i]);
        if (!v.n) continue;
        work.spend(free.length);
        for (let j = 0; j < free.length; j++) reduced[j] = reduced[j].minus(D[i][j].times(v));
      }
      let enter = -1;
      for (let j = 0; j < free.length; j++) {
        if ((!phaseOne && free[j] === artificial) || reduced[j].n >= 0n) continue;
        if (enter < 0 || free[j] < free[enter]) enter = j;
      }
      if (enter < 0) {
        return reduced.flatMap((multiplier, j) => free[j] !== artificial && multiplier.n ?
          [{ row: free[j], multiplier }] : []).sort((a, b) => a.row - b.row);
      }
      let leave = -1, step = zero;
      for (let i = 0; i < basic.length; i++) {
        if (D[i][enter].n <= 0n) continue;
        const next = r[i].over(D[i][enter]);
        if (leave < 0 || next.cmp(step) < 0 || (!next.cmp(step) && basic[i] < basic[leave])) {
          leave = i;
          step = next;
        }
      }
      if (leave < 0) fail("Missing a finite control bound.");
      pivot(leave, enter);
    }
  };
  let impossible: Extract<Answer, { status: "infeasible" }> | undefined;
  const min = r.reduce((index, v, i) => v.cmp(r[index]) < 0 ? i : index, 0);
  if (r[min].n < 0n) {
    pivot(min, n);
    const dual = minimize(id => id === artificial ? one : zero, true);
    const i = basic.indexOf(artificial);
    if (i >= 0) {
      if (r[i].n > 0n) impossible = { status: "infeasible", gap: r[i], dual };
      else {
        const column = D[i].findIndex(q => !!q.n);
        if (column < 0) fail("Unable to remove the artificial control.");
        pivot(i, column);
      }
    }
  }
  return (c: Q[]): Answer => {
    if (c.length !== n) fail("Use one weight per control.");
    work.queries++;
    work.spend((rows.length + n + 1) * (n + 1));
    if (impossible) {
      if (!certified(rows, c, impossible)) fail("The conflict certificate did not verify.");
      return impossible;
    }
    const dual = minimize(id => id < n ? c[id] : zero, false);
    const x = lower.slice();
    for (let i = 0; i < basic.length; i++) {
      const id = basic[i];
      if (id < n) x[id] = x[id].plus(r[i]);
    }
    const result: Answer = { status: "optimal", cost: dot(c, x), x, dual };
    if (!certified(rows, c, result)) fail("The optimum certificate did not verify.");
    return result;
  };
}
