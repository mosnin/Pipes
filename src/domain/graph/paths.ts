import { topologicalOrder } from "./components";

/**
 * Longest path in a DAG by dynamic programming over a topological order,
 * O(n + m). Each node may carry its own duration; each arc a length (here, the
 * hand-off delay). Throws when given a cycle: on a graph with loops, run it on
 * the condensation, where every loop is one node.
 *
 * Question: which chain of hand-offs bounds how fast work can get through the
 * organization? Shortening anything off this chain does not speed it up
 * (Kelley and Walker 1959, the critical path method).
 */
export function criticalPath(
  n: number,
  arcs: ReadonlyArray<{ from: number; to: number; length: number }>,
  duration: readonly number[] = new Array(n).fill(0)
): { length: number; path: number[] } {
  const order = topologicalOrder(n, arcs);
  if (!order) throw new Error("criticalPath needs a DAG; condense the graph first");
  if (n === 0) return { length: 0, path: [] };
  const out: Array<Array<{ to: number; length: number }>> = Array.from({ length: n }, () => []);
  for (const a of arcs) out[a.from].push({ to: a.to, length: a.length });
  const best = duration.map((d) => d);
  const prev = new Array<number>(n).fill(-1);
  for (const v of order) {
    for (const { to, length } of out[v]) {
      const candidate = best[v] + length + duration[to];
      if (candidate > best[to] + 1e-12) { best[to] = candidate; prev[to] = v; }
    }
  }
  let end = 0;
  for (let v = 1; v < n; v++) if (best[v] > best[end] + 1e-12) end = v;
  const path: number[] = [];
  for (let v = end; v !== -1; v = prev[v]) path.push(v);
  return { length: best[end], path: path.reverse() };
}
