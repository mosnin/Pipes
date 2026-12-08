import { simpleAdjacency, undirected, type Digraph } from "./digraph";

export type Scc = {
  /** Components in topological order of the condensation (sources first). */
  components: number[][];
  /** The component index of every node. */
  of: number[];
};

/**
 * Tarjan (1972), iterative so a long chain cannot overflow the stack. O(n + m).
 * Question: which parts of the organization feed back into themselves? Every
 * component with more than one node, or with a self loop, holds a loop.
 */
export function stronglyConnected(g: Digraph): Scc {
  const adj = simpleAdjacency(g);
  const n = adj.length;
  const index = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const stack: number[] = [];
  const emitted: number[][] = [];
  let counter = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue;
    const work: Array<[number, number]> = [[root, 0]];
    index[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = true;
    while (work.length) {
      const top = work[work.length - 1];
      const [v, i] = top;
      if (i < adj[v].length) {
        top[1] = i + 1;
        const w = adj[v][i];
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low[parent] = Math.min(low[parent], low[v]);
      }
      if (low[v] === index[v]) {
        const comp: number[] = [];
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = false;
          comp.push(w);
        } while (w !== v);
        emitted.push(comp.sort((a, b) => a - b));
      }
    }
  }
  // Tarjan emits components in reverse topological order.
  const components = emitted.reverse();
  const of = new Array<number>(n).fill(0);
  components.forEach((c, k) => c.forEach((v) => (of[v] = k)));
  return { components, of };
}

/** True when a component holds a loop: more than one node, or a self loop. */
export function isCyclic(g: Digraph, comp: number[]): boolean {
  if (comp.length > 1) return true;
  const v = comp[0];
  return g.out[v].some((a) => g.arcs[a].to === v);
}

export type CondensedArc = { from: number; to: number; weight: number; delay: number; arcs: number[] };

/**
 * The condensation: one node per strongly connected component, one arc per
 * pair of components with any arc between them (weights summed, delay the
 * longest). Always a DAG, and the components are already in topological order.
 */
export function condensation(g: Digraph, scc: Scc = stronglyConnected(g)): { size: number; arcs: CondensedArc[] } {
  const byPair = new Map<string, CondensedArc>();
  g.arcs.forEach((a, i) => {
    const from = scc.of[a.from];
    const to = scc.of[a.to];
    if (from === to) return;
    const key = `${from}:${to}`;
    const entry = byPair.get(key) ?? { from, to, weight: 0, delay: 0, arcs: [] };
    entry.weight += a.weight;
    entry.delay = Math.max(entry.delay, a.delay);
    entry.arcs.push(i);
    byPair.set(key, entry);
  });
  const arcs = [...byPair.values()].sort((x, y) => x.from - y.from || x.to - y.to);
  return { size: scc.components.length, arcs };
}

/** Kahn's topological order with ties broken by index; null when there is a cycle. */
export function topologicalOrder(n: number, arcs: ReadonlyArray<{ from: number; to: number }>): number[] | null {
  const indeg = new Array<number>(n).fill(0);
  const out: number[][] = Array.from({ length: n }, () => []);
  for (const a of arcs) { out[a.from].push(a.to); indeg[a.to]++; }
  const ready: number[] = [];
  for (let v = 0; v < n; v++) if (indeg[v] === 0) ready.push(v);
  const order: number[] = [];
  while (ready.length) {
    ready.sort((a, b) => a - b);
    const v = ready.shift()!;
    order.push(v);
    for (const w of out[v]) if (--indeg[w] === 0) ready.push(w);
  }
  return order.length === n ? order : null;
}

/** Weakly connected components (direction ignored), each ascending, ordered by smallest member. */
export function weaklyConnected(g: Digraph, removed: ReadonlySet<number> = new Set()): number[][] {
  const { adj } = undirected(g);
  const seen = new Array<boolean>(adj.length).fill(false);
  const result: number[][] = [];
  for (let s = 0; s < adj.length; s++) {
    if (seen[s] || removed.has(s)) continue;
    const comp: number[] = [];
    const queue = [s];
    seen[s] = true;
    while (queue.length) {
      const v = queue.pop()!;
      comp.push(v);
      for (const w of adj[v]) if (!seen[w] && !removed.has(w)) { seen[w] = true; queue.push(w); }
    }
    result.push(comp.sort((a, b) => a - b));
  }
  return result;
}
