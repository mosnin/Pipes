import { simpleAdjacency, type Digraph } from "./digraph";

/**
 * Breadth-first reachability from a set of nodes, along arcs (`down`) or
 * against them (`up`), with the hop count to each node reached. O(n + m).
 * Question: if this node fails, or its policy changes, what does that touch,
 * and how many hand-offs away? (`down` is the blast radius; `up` is everything
 * it depends on.)
 */
export function reach(g: Digraph, from: readonly number[], direction: "down" | "up" = "down", maxHops = Number.POSITIVE_INFINITY): Map<number, number> {
  const adj = direction === "down" ? simpleAdjacency(g) : g.ids.map((_, v) => [...new Set(g.inn[v].map((a) => g.arcs[a].from))].sort((x, y) => x - y));
  const dist = new Map<number, number>();
  const queue: number[] = [];
  for (const s of from) if (!dist.has(s)) { dist.set(s, 0); queue.push(s); }
  for (let head = 0; head < queue.length; head++) {
    const v = queue[head];
    const d = dist.get(v)!;
    if (d >= maxHops) continue;
    for (const w of adj[v]) if (!dist.has(w)) { dist.set(w, d + 1); queue.push(w); }
  }
  return dist;
}
