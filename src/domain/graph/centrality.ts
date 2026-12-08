import { simpleAdjacency, undirected, type Digraph } from "./digraph";

/** In, out and total degree, counted over distinct neighbours, and weighted strength. */
export function degrees(g: Digraph): Array<{ in: number; out: number; total: number; strength: number }> {
  const adj = simpleAdjacency(g);
  const ins = g.ids.map(() => new Set<number>());
  adj.forEach((ws, v) => ws.forEach((w) => { if (w !== v) ins[w].add(v); }));
  return g.ids.map((_, v) => {
    const out = adj[v].filter((w) => w !== v).length;
    const strength = [...g.out[v], ...g.inn[v]].reduce((t, a) => t + g.arcs[a].weight, 0);
    const total = new Set([...adj[v].filter((w) => w !== v), ...ins[v]]).size;
    return { in: ins[v].size, out, total, strength };
  });
}

/**
 * Brandes (2001): betweenness in O(nm) for unweighted directed graphs, the
 * share of shortest paths between other pairs that pass through each node,
 * normalised by (n-1)(n-2) so values sit in [0, 1].
 * Question: which nodes does the organization's work actually route through?
 */
export function betweenness(g: Digraph, normalise = true): number[] {
  const adj = simpleAdjacency(g);
  const n = adj.length;
  const cb = new Array<number>(n).fill(0);
  for (let s = 0; s < n; s++) {
    const stack: number[] = [];
    const preds: number[][] = Array.from({ length: n }, () => []);
    const sigma = new Array<number>(n).fill(0);
    const dist = new Array<number>(n).fill(-1);
    sigma[s] = 1; dist[s] = 0;
    const queue = [s];
    for (let head = 0; head < queue.length; head++) {
      const v = queue[head];
      stack.push(v);
      for (const w of adj[v]) {
        if (w === v) continue;
        if (dist[w] < 0) { dist[w] = dist[v] + 1; queue.push(w); }
        if (dist[w] === dist[v] + 1) { sigma[w] += sigma[v]; preds[w].push(v); }
      }
    }
    const delta = new Array<number>(n).fill(0);
    while (stack.length) {
      const w = stack.pop()!;
      for (const v of preds[w]) delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w]);
      if (w !== s) cb[w] += delta[w];
    }
  }
  const scale = normalise && n > 2 ? 1 / ((n - 1) * (n - 2)) : 1;
  return cb.map((x) => x * scale);
}

/** Shortest-path hop counts from `s` (BFS), -1 where unreachable. */
export function hops(adj: readonly number[][], s: number): number[] {
  const dist = new Array<number>(adj.length).fill(-1);
  dist[s] = 0;
  const queue = [s];
  for (let head = 0; head < queue.length; head++) {
    const v = queue[head];
    for (const w of adj[v]) if (dist[w] < 0) { dist[w] = dist[v] + 1; queue.push(w); }
  }
  return dist;
}

/**
 * Harmonic closeness (Marchiori and Latora 2000; Boldi and Vigna 2014): the
 * mean of 1/d(v, u) over every other node u, along outgoing arcs. Unlike
 * classic closeness it stays defined when parts of the graph cannot reach each
 * other, which an organization's graph always has. O(nm).
 * Question: how quickly can this node's work reach everything else?
 */
export function harmonicCloseness(g: Digraph): number[] {
  const adj = simpleAdjacency(g);
  const n = adj.length;
  return adj.map((_, v) => {
    if (n < 2) return 0;
    const d = hops(adj, v);
    let sum = 0;
    d.forEach((x, u) => { if (u !== v && x > 0) sum += 1 / x; });
    return sum / (n - 1);
  });
}

/**
 * PageRank (Brin and Page 1998) by power iteration on arc weights, damping
 * 0.85, dangling mass spread evenly, until the L1 change is below `tol`.
 * Question: whose output does the rest of the organization end up relying on,
 * counting who relies on them in turn?
 */
export function pageRank(g: Digraph, damping = 0.85, tol = 1e-10, maxIter = 500): number[] {
  const n = g.ids.length;
  if (n === 0) return [];
  const outW = g.ids.map((_, v) => g.out[v].reduce((t, a) => t + g.arcs[a].weight, 0));
  let rank = new Array<number>(n).fill(1 / n);
  for (let iter = 0; iter < maxIter; iter++) {
    const next = new Array<number>(n).fill(0);
    let dangling = 0;
    for (let v = 0; v < n; v++) {
      if (outW[v] === 0) { dangling += rank[v]; continue; }
      for (const ai of g.out[v]) { const a = g.arcs[ai]; next[a.to] += (damping * rank[v] * a.weight) / outW[v]; }
    }
    const base = (1 - damping) / n + (damping * dangling) / n;
    let change = 0;
    for (let v = 0; v < n; v++) { next[v] += base; change += Math.abs(next[v] - rank[v]); }
    rank = next;
    if (change < tol) break;
  }
  return rank;
}

/**
 * Eigenvector centrality (Bonacich 1972) on the undirected weighted graph, by
 * power iteration on A + I (the shift keeps bipartite graphs from
 * oscillating, and has the same leading eigenvector), unit L2 norm.
 * Question: who is connected to the well connected?
 */
export function eigenvector(g: Digraph, tol = 1e-12, maxIter = 1000): number[] {
  const { adj, weight } = undirected(g);
  const n = adj.length;
  if (n === 0) return [];
  let x = new Array<number>(n).fill(1 / Math.sqrt(n));
  for (let iter = 0; iter < maxIter; iter++) {
    const y = x.map((xv, v) => xv + adj[v].reduce((t, w) => t + weight[v].get(w)! * x[w], 0));
    const norm = Math.sqrt(y.reduce((t, v) => t + v * v, 0)) || 1;
    const next = y.map((v) => v / norm);
    const change = next.reduce((t, v, i) => t + Math.abs(v - x[i]), 0);
    x = next;
    if (change < tol) break;
  }
  return x;
}

/**
 * Core numbers by Batagelj and Zaversnik (2003), O(n + m), on the undirected
 * simple graph: a node has core number k when it belongs to the largest
 * subgraph in which every node has at least k neighbours.
 * Question: which nodes form the dense centre the organization cannot run
 * without, and which hang on at the edge?
 */
export function coreNumbers(g: Digraph): number[] {
  const { adj } = undirected(g);
  const n = adj.length;
  const deg = adj.map((a) => a.length);
  const maxDeg = Math.max(0, ...deg);
  const bins = new Array<number>(maxDeg + 1).fill(0);
  deg.forEach((d) => bins[d]++);
  let start = 0;
  for (let d = 0; d <= maxDeg; d++) { const c = bins[d]; bins[d] = start; start += c; }
  const pos = new Array<number>(n);
  const vert = new Array<number>(n);
  // Stable: vertices of equal degree keep index order.
  for (let v = 0; v < n; v++) { pos[v] = bins[deg[v]]++; vert[pos[v]] = v; }
  for (let d = maxDeg; d > 0; d--) bins[d] = bins[d - 1];
  bins[0] = 0;
  for (let i = 0; i < n; i++) {
    const v = vert[i];
    for (const u of adj[v]) {
      if (deg[u] > deg[v]) {
        const du = deg[u];
        const pu = pos[u];
        const pw = bins[du];
        const w = vert[pw];
        if (u !== w) { pos[u] = pw; vert[pu] = w; pos[w] = pu; vert[pw] = u; }
        bins[du]++;
        deg[u]--;
      }
    }
  }
  return deg;
}
