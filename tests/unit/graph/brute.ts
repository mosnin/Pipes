/** Brute-force references for the graph library's property tests. Small graphs only. */
import fc from "fast-check";
import { digraph, type Digraph, type Sign } from "@/domain/graph";

export const SEED = 20261208;
export const RUNS = { seed: SEED, numRuns: 150 };

/** A random digraph on up to `maxN` nodes; arcs may repeat and may be self loops. */
export function arbGraph(maxN = 7, maxM = 16, selfLoops = true): fc.Arbitrary<Digraph> {
  return fc.integer({ min: 1, max: maxN }).chain((n) =>
    fc
      .array(
        fc.record({
          from: fc.integer({ min: 0, max: n - 1 }),
          to: fc.integer({ min: 0, max: n - 1 }),
          weight: fc.integer({ min: 1, max: 9 }),
          sign: fc.constantFrom<Sign>(1, -1, 0),
          delay: fc.integer({ min: 0, max: 5 })
        }),
        { maxLength: maxM }
      )
      .map((arcs) => {
        const ids = Array.from({ length: n }, (_, i) => `n${i}`);
        const kept = arcs.filter((a) => selfLoops || a.from !== a.to);
        return digraph(ids, kept.map((a, i) => ({ id: `a${i}`, from: ids[a.from], to: ids[a.to], weight: a.weight, sign: a.sign, delay: a.delay })));
      })
  );
}

export function adjacency(g: Digraph): boolean[][] {
  const m = g.ids.map(() => g.ids.map(() => false));
  for (const a of g.arcs) m[a.from][a.to] = true;
  return m;
}

/** Transitive closure by Warshall: r[i][j] when j is reachable from i in one or more steps. */
export function closure(g: Digraph, removed: ReadonlySet<number> = new Set()): boolean[][] {
  const n = g.ids.length;
  const r = adjacency(g).map((row, i) => row.map((x, j) => x && !removed.has(i) && !removed.has(j)));
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (r[i][k] && r[k][j]) r[i][j] = true;
  return r;
}

export function isAcyclicArcs(n: number, arcs: Array<[number, number]>): boolean {
  const r = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  for (const [a, b] of arcs) r[a][b] = true;
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (r[i][k] && r[k][j]) r[i][j] = true;
  return r.every((row, i) => !row[i]);
}

/** Every elementary cycle by DFS from each start, keeping cycles whose minimum is the start. */
export function bruteCycles(g: Digraph): string[] {
  const adj = g.ids.map((_, v) => [...new Set(g.out[v].map((a) => g.arcs[a].to))]);
  const found = new Set<string>();
  const walk = (start: number, v: number, path: number[]): void => {
    for (const w of adj[v]) {
      if (w === start) found.add(path.join(","));
      else if (w > start && !path.includes(w)) walk(start, w, [...path, w]);
    }
  };
  g.ids.forEach((_, s) => walk(s, s, [s]));
  return [...found].sort();
}

export function components(n: number, edges: Array<[number, number]>, removed: ReadonlySet<number> = new Set()): number {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const [a, b] of edges) if (!removed.has(a) && !removed.has(b)) parent[find(a)] = find(b);
  return new Set(Array.from({ length: n }, (_, i) => i).filter((v) => !removed.has(v)).map(find)).size;
}
