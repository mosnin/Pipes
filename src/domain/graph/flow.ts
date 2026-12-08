import type { Digraph } from "./digraph";

export type MaxFlow = {
  value: number;
  /** Flow on every arc, by arc index. */
  flow: number[];
  /** Nodes on the source side of the minimum cut. */
  sourceSide: number[];
  /** Arcs crossing the minimum cut from the source side to the sink side. */
  cut: number[];
};

/**
 * Edmonds and Karp (1972): augment along shortest residual paths, O(n m^2).
 * The nodes still reachable in the residual graph give a minimum cut, whose
 * capacity equals the flow (Ford and Fulkerson 1956). Several sources or sinks
 * are joined through a virtual super source and super sink of unbounded
 * capacity.
 *
 * Question: how much work per period can move from one part of the
 * organization to another, and which few relationships cap it?
 */
export function maxFlow(g: Digraph, sources: readonly number[], sinks: readonly number[]): MaxFlow {
  const n = g.ids.length;
  const S = n;
  const T = n + 1;
  type E = { to: number; cap: number; rev: number; arc: number };
  const res: E[][] = Array.from({ length: n + 2 }, () => []);
  const add = (u: number, v: number, cap: number, arc: number): void => {
    res[u].push({ to: v, cap, rev: res[v].length, arc });
    res[v].push({ to: u, cap: 0, rev: res[u].length - 1, arc: -1 });
  };
  const sinkSet = new Set(sinks);
  const sourceSet = new Set(sources.filter((s) => !sinkSet.has(s)));
  const total = g.arcs.reduce((t, a) => t + a.capacity, 0) + 1;
  g.arcs.forEach((a, i) => { if (a.from !== a.to) add(a.from, a.to, a.capacity, i); });
  for (const s of sourceSet) add(S, s, total, -1);
  for (const t of sinkSet) add(t, T, total, -1);
  let value = 0;
  for (;;) {
    const prev: Array<[number, number] | null> = new Array(n + 2).fill(null);
    const queue = [S];
    const seen = new Array<boolean>(n + 2).fill(false);
    seen[S] = true;
    for (let head = 0; head < queue.length && !seen[T]; head++) {
      const u = queue[head];
      res[u].forEach((e, i) => {
        if (e.cap > 1e-12 && !seen[e.to]) { seen[e.to] = true; prev[e.to] = [u, i]; queue.push(e.to); }
      });
    }
    if (!seen[T]) break;
    let push = Number.POSITIVE_INFINITY;
    for (let v = T; v !== S; v = prev[v]![0]) { const [u, i] = prev[v]!; push = Math.min(push, res[u][i].cap); }
    for (let v = T; v !== S; v = prev[v]![0]) {
      const [u, i] = prev[v]!;
      const e = res[u][i];
      e.cap -= push;
      res[e.to][e.rev].cap += push;
    }
    value += push;
  }
  const reach = new Array<boolean>(n + 2).fill(false);
  const stack = [S];
  reach[S] = true;
  while (stack.length) {
    const u = stack.pop()!;
    for (const e of res[u]) if (e.cap > 1e-12 && !reach[e.to]) { reach[e.to] = true; stack.push(e.to); }
  }
  const flow = g.arcs.map(() => 0);
  for (let u = 0; u < n; u++) for (const e of res[u]) if (e.arc >= 0) flow[e.arc] = g.arcs[e.arc].capacity - e.cap;
  const sourceSide = Array.from({ length: n }, (_, v) => v).filter((v) => reach[v]);
  const cut = g.arcs.map((a, i) => ({ a, i })).filter(({ a }) => a.from !== a.to && reach[a.from] && !reach[a.to]).map(({ i }) => i);
  return { value, flow, sourceSide, cut };
}
