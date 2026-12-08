import type { Digraph } from "./digraph";

/**
 * Articulation points and bridges of the underlying undirected multigraph
 * (Hopcroft and Tarjan 1973), iterative DFS with low-links, O(n + m). Parallel
 * arcs and opposite arcs between the same pair count as separate edges, so a
 * two-way relationship is never a bridge.
 *
 * Question: which single agent, system or relationship, if it went away, would
 * split the organization into parts that no longer reach each other?
 */
export function cutPoints(g: Digraph): { points: number[]; bridges: Array<[number, number]> } {
  const n = g.ids.length;
  const adj: Array<Array<{ to: number; edge: number }>> = Array.from({ length: n }, () => []);
  g.arcs.forEach((a, i) => {
    if (a.from === a.to) return;
    adj[a.from].push({ to: a.to, edge: i });
    adj[a.to].push({ to: a.from, edge: i });
  });
  const disc = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const points = new Set<number>();
  const bridges: Array<[number, number]> = [];
  let time = 0;
  for (let root = 0; root < n; root++) {
    if (disc[root] !== -1) continue;
    disc[root] = low[root] = time++;
    let rootChildren = 0;
    const stack: Array<{ v: number; parentEdge: number; i: number }> = [{ v: root, parentEdge: -1, i: 0 }];
    while (stack.length) {
      const frame = stack[stack.length - 1];
      const { v } = frame;
      if (frame.i < adj[v].length) {
        const { to, edge } = adj[v][frame.i++];
        if (edge === frame.parentEdge) continue;
        if (disc[to] === -1) {
          disc[to] = low[to] = time++;
          if (v === root) rootChildren++;
          stack.push({ v: to, parentEdge: edge, i: 0 });
        } else low[v] = Math.min(low[v], disc[to]);
        continue;
      }
      stack.pop();
      if (stack.length === 0) continue;
      const parent = stack[stack.length - 1].v;
      low[parent] = Math.min(low[parent], low[v]);
      if (low[v] > disc[parent]) bridges.push(parent < v ? [parent, v] : [v, parent]);
      if (parent !== root && low[v] >= disc[parent]) points.add(parent);
    }
    if (rootChildren > 1) points.add(root);
  }
  bridges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { points: [...points].sort((a, b) => a - b), bridges };
}
