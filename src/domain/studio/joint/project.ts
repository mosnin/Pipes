import { fail } from "../format";
import { one, zero, type Q } from "../invariance/fraction";
import { zeros, type Term, type Answer } from "./simplex";

export type Vertex = { u: Q; v: Q; allocation: Q[] };
export type Support = { u: Q; v: Q; bound: Q; dual: Term[] };
type Query = (cost: Q[]) => Answer;
const turn = (a: Vertex, b: Vertex, c: Vertex) =>
  b.u.minus(a.u).times(c.v.minus(a.v)).minus(b.v.minus(a.v).times(c.u.minus(a.u)));
function chain(points: Vertex[]) {
  const out: Vertex[] = [];
  for (const p of points) {
    while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p).n <= 0n) out.pop();
    out.push(p);
  }
  return out;
}
function hull(points: Vertex[]) {
  if (points.length < 3) return points;
  const order = points.slice().sort((a, b) => a.u.cmp(b.u) || a.v.cmp(b.v));
  return [...chain(order).slice(0, -1), ...chain(order.reverse()).slice(0, -1)];
}

// Exact projection, not a slice at the current values. Each plotted vertex
// carries a feasible lift. Once every edge is a supporting line of the full
// polytope, no unplotted feasible point can lie outside this hull.
export function project(query: Query, size: number, i: number, j: number) {
  if (i === j || [i, j].some(k => !Number.isInteger(k) || k < 0 || k >= size))
    fail("Choose two different controls for the projection.");
  const found = new Map<string, Vertex>();
  const known = new Map<string, Support>();
  const support = (a: Q, b: Q) => {
    const factor = a.n ? a : b;
    const scale = factor.n < 0n ? factor.neg() : factor;
    const u = a.over(scale), v = b.over(scale);
    const key = u + "," + v;
    const cached = known.get(key);
    if (cached) return cached;
    if (known.size >= 192) fail("Projection incomplete after 192 directions. Choose a different pair or omit the plot.");
    const cost = zeros(size);
    cost[i] = u;
    cost[j] = v;
    const result = query(cost);
    if (result.status !== "optimal") fail("A projection requires a feasible allocation.");
    const vertex = { u: result.x[i], v: result.x[j], allocation: result.x };
    const id = vertex.u + "," + vertex.v;
    if (!found.has(id)) found.set(id, vertex);
    const row: Support = { u, v, bound: result.cost, dual: result.dual };
    known.set(key, row);
    return row;
  };
  const axial = [support(one, zero), support(one.neg(), zero), support(zero, one), support(zero, one.neg())];
  for (;;) {
    const ring = hull([...found.values()]);
    const faces: Support[] = [];
    let complete = true;
    if (ring.length > 1) for (let k = 0; k < ring.length; k++) {
      const p = ring[k], q = ring[(k + 1) % ring.length];
      // CCW hull. Minimize along the inward normal (both directions for a segment).
      const face = support(p.v.minus(q.v), q.u.minus(p.u));
      if (face.bound.cmp(p.u.times(face.u).plus(p.v.times(face.v))) < 0) complete = false;
      faces.push(face);
    }
    if (complete) return { axes: [i, j] as const, ring, faces, axial, queries: known.size };
  }
}
export type Polygon = ReturnType<typeof project>;
