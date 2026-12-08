/**
 * The one graph representation every algorithm in this folder reads: a
 * directed multigraph over dense integer indices. Node ids are kept in the
 * order given, so every algorithm that breaks ties by index is deterministic
 * for a given input order (docs/specs/org-graph-theory.md, section 1).
 *
 * Pure data, no I/O, no clock, no randomness: algorithms that need a random
 * order take a seed and use `rng` below.
 */

export type Sign = 1 | -1 | 0;

export type Arc = {
  id: string;
  from: number;
  to: number;
  /** Volume or strength; 1 when unknown. Must be finite and non-negative. */
  weight: number;
  /** Causal polarity for feedback analysis: +1, -1, or 0 when unknown. */
  sign: Sign;
  /** Delay in days; 0 when none. */
  delay: number;
  /** Capacity per period for max-flow; defaults to the weight. */
  capacity: number;
};

export type ArcInput = {
  id: string;
  from: string;
  to: string;
  weight?: number;
  sign?: Sign;
  delay?: number;
  capacity?: number;
};

export type Digraph = {
  ids: string[];
  index: ReadonlyMap<string, number>;
  arcs: Arc[];
  /** Arc indices leaving each node, in input order. */
  out: number[][];
  /** Arc indices entering each node, in input order. */
  inn: number[][];
};

function finite(v: number | undefined, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback;
}

/** Builds a digraph. Arcs naming an unknown node are dropped, never guessed. */
export function digraph(ids: readonly string[], arcs: readonly ArcInput[]): Digraph {
  const index = new Map<string, number>();
  const unique: string[] = [];
  for (const id of ids) if (!index.has(id)) { index.set(id, unique.length); unique.push(id); }
  const out: number[][] = unique.map(() => []);
  const inn: number[][] = unique.map(() => []);
  const list: Arc[] = [];
  for (const a of arcs) {
    const from = index.get(a.from);
    const to = index.get(a.to);
    if (from === undefined || to === undefined) continue;
    const weight = finite(a.weight, 1);
    const arc: Arc = { id: a.id, from, to, weight, sign: a.sign ?? 0, delay: finite(a.delay, 0), capacity: finite(a.capacity, weight) };
    out[from].push(list.length);
    inn[to].push(list.length);
    list.push(arc);
  }
  return { ids: unique, index, arcs: list, out, inn };
}

/** Distinct successors of `v`, ascending. */
export function successors(g: Digraph, v: number): number[] {
  return [...new Set(g.out[v].map((a) => g.arcs[a].to))].sort((x, y) => x - y);
}

/** Distinct predecessors of `v`, ascending. */
export function predecessors(g: Digraph, v: number): number[] {
  return [...new Set(g.inn[v].map((a) => g.arcs[a].from))].sort((x, y) => x - y);
}

/** Simple adjacency lists (no parallel arcs), self loops kept. */
export function simpleAdjacency(g: Digraph): number[][] {
  return g.ids.map((_, v) => successors(g, v));
}

/**
 * The underlying undirected simple graph without self loops, weights summed
 * over both directions and parallel arcs. Used by k-core, eigenvector,
 * articulation and community detection, which are defined on undirected graphs.
 */
export function undirected(g: Digraph): { adj: number[][]; weight: Map<number, number>[] } {
  const weight: Map<number, number>[] = g.ids.map(() => new Map());
  for (const a of g.arcs) {
    if (a.from === a.to) continue;
    weight[a.from].set(a.to, (weight[a.from].get(a.to) ?? 0) + a.weight);
    weight[a.to].set(a.from, (weight[a.to].get(a.from) ?? 0) + a.weight);
  }
  const adj = weight.map((m) => [...m.keys()].sort((x, y) => x - y));
  return { adj, weight };
}

/** The subgraph induced by `keep` (node indices), ids and arcs in original order. */
export function induced(g: Digraph, keep: Iterable<number>): Digraph {
  const set = new Set(keep);
  const ids = g.ids.filter((_, v) => set.has(v));
  const arcs = g.arcs
    .filter((a) => set.has(a.from) && set.has(a.to))
    .map((a) => ({ id: a.id, from: g.ids[a.from], to: g.ids[a.to], weight: a.weight, sign: a.sign, delay: a.delay, capacity: a.capacity }));
  return digraph(ids, arcs);
}

/** mulberry32: a small seeded generator, enough for tie-breaking and layout jitter. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded Fisher-Yates permutation of 0..n-1. */
export function permutation(n: number, seed: number): number[] {
  const r = rng(seed);
  const p = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}
