import { induced, simpleAdjacency, type Digraph, type Sign } from "./digraph";
import { stronglyConnected } from "./components";

export type CycleOptions = { cap?: number; maxLength?: number };

export const CYCLE_LIMITS = { cap: 500, maxLength: 12 } as const;

/**
 * Johnson (1975): every elementary cycle exactly once, in O((n + m)(c + 1)).
 * Question: which feedback loops does the organization actually contain?
 *
 * Each cycle is returned starting at its smallest node index. `cap` bounds the
 * count and `maxLength` the length; when either cuts the search, `truncated` is
 * true, so a reader never mistakes a partial list for the whole. A length cut
 * keeps the node unblocked (as if a cycle had been found), which keeps the
 * search exact for every cycle within the length bound.
 */
export function elementaryCycles(g: Digraph, options: CycleOptions = {}): { cycles: number[][]; truncated: boolean } {
  const cap = options.cap ?? CYCLE_LIMITS.cap;
  const maxLength = options.maxLength ?? CYCLE_LIMITS.maxLength;
  const adj = simpleAdjacency(g);
  const n = adj.length;
  const cycles: number[][] = [];
  let truncated = false;
  let cut = false;
  const record = (cycle: number[]): void => {
    if (cycles.length >= cap) truncated = true;
    else cycles.push(cycle);
  };

  for (let s = 0; s < n && !truncated; s++) {
    // The strongly connected component containing s in the subgraph on nodes >= s.
    const sub = induced(g, Array.from({ length: n - s }, (_, i) => s + i));
    const scc = stronglyConnected(sub);
    const local = scc.of[0];
    const members = new Set(scc.components[local].map((v) => v + s));
    const selfLoop = adj[s].includes(s);
    if (members.size === 1 && !selfLoop) continue;
    if (selfLoop) record([s]);
    if (truncated) break;
    const blocked = new Array<boolean>(n).fill(false);
    const blockMap: Set<number>[] = Array.from({ length: n }, () => new Set());
    const path: number[] = [];

    const unblock = (u: number): void => {
      const work = [u];
      while (work.length) {
        const x = work.pop()!;
        if (!blocked[x]) continue;
        blocked[x] = false;
        for (const w of blockMap[x]) work.push(w);
        blockMap[x].clear();
      }
    };

    const circuit = (v: number): boolean => {
      let found = false;
      path.push(v);
      blocked[v] = true;
      if (path.length >= maxLength) {
        // Close a cycle if one is one step away, but extend no further.
        if (adj[v].includes(s) && path.length > 1) record([...path]);
        cut ||= adj[v].some((w) => w !== s && members.has(w) && !path.includes(w));
        found = true;
      } else {
        for (const w of adj[v]) {
          if (truncated) break;
          if (!members.has(w)) continue;
          if (w === s) {
            if (v !== s) record([...path]);
            found = true;
          } else if (!blocked[w] && circuit(w)) found = true;
        }
      }
      if (found) unblock(v);
      else for (const w of adj[v]) if (members.has(w)) blockMap[w].add(v);
      path.pop();
      return found;
    };
    circuit(s);
  }
  return { cycles, truncated: truncated || cut };
}

export type LoopPolarity = "R" | "B" | "?";

/**
 * A loop is reinforcing when the product of its link signs is positive and
 * balancing when negative (Sterman 2000, ch. 5). One unknown sign makes the
 * whole loop unknown rather than a guess.
 */
export function loopPolarity(signs: readonly Sign[]): LoopPolarity {
  if (signs.some((s) => s === 0)) return "?";
  return signs.filter((s) => s === -1).length % 2 === 0 ? "R" : "B";
}

export type Loop = {
  nodes: number[];
  /** The arc chosen for each hop: the first signed arc, else the heaviest. */
  arcs: number[];
  polarity: LoopPolarity;
  /** Sum of the hop delays, in days. */
  delay: number;
  /** The smallest hop weight: the most a loop can carry per period. */
  strength: number;
};

/** Cycles with the arc chosen for each hop, polarity, total delay and strength. */
export function feedbackLoops(g: Digraph, options: CycleOptions = {}): { loops: Loop[]; truncated: boolean } {
  const { cycles, truncated } = elementaryCycles(g, options);
  const loops = cycles.map((nodes) => {
    const arcs = nodes.map((v, i) => {
      const w = nodes[(i + 1) % nodes.length];
      const candidates = g.out[v].filter((a) => g.arcs[a].to === w);
      const signed = candidates.find((a) => g.arcs[a].sign !== 0);
      if (signed !== undefined) return signed;
      return candidates.reduce((best, a) => (g.arcs[a].weight > g.arcs[best].weight ? a : best), candidates[0]);
    });
    return {
      nodes,
      arcs,
      polarity: loopPolarity(arcs.map((a) => g.arcs[a].sign)),
      delay: arcs.reduce((t, a) => t + g.arcs[a].delay, 0),
      strength: Math.min(...arcs.map((a) => g.arcs[a].weight))
    };
  });
  return { loops, truncated };
}
