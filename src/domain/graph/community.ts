import { permutation, undirected, type Digraph } from "./digraph";

/**
 * Newman-Girvan modularity of a partition on the undirected weighted graph:
 * Q = sum over communities of (internal weight / 2m) - (total degree / 2m)^2.
 */
export function modularity(g: Digraph, community: readonly number[]): number {
  const { adj, weight } = undirected(g);
  let m2 = 0;
  const internal = new Map<number, number>();
  const total = new Map<number, number>();
  adj.forEach((ws, v) => ws.forEach((w) => {
    const a = weight[v].get(w)!;
    m2 += a;
    total.set(community[v], (total.get(community[v]) ?? 0) + a);
    if (community[v] === community[w]) internal.set(community[v], (internal.get(community[v]) ?? 0) + a);
  }));
  if (m2 === 0) return 0;
  let q = 0;
  for (const [c, tot] of total) q += (internal.get(c) ?? 0) / m2 - (tot / m2) ** 2;
  return q;
}

export type Communities = { of: number[]; count: number; modularity: number; levels: number };

/**
 * Louvain (Blondel, Guillaume, Lambiotte and Lefebvre 2008): move nodes to the
 * neighbouring community with the largest modularity gain until none helps,
 * collapse communities into nodes, repeat. Near O(m log n) in practice.
 *
 * Deterministic: the visit order is a permutation drawn from `seed`, a move
 * must strictly improve, and ties go to the lowest community id. Communities
 * are numbered by their first node in input order.
 *
 * Question: which groups actually work together, whatever the org chart says?
 */
export function louvain(g: Digraph, seed = 1): Communities {
  const base = undirected(g);
  let nbrs: Array<Map<number, number>> = base.weight.map((m) => new Map(m));
  let self: number[] = g.ids.map(() => 0);
  let membership = g.ids.map((_, v) => v);
  let levels = 0;
  const m2 = nbrs.reduce((t, m) => t + [...m.values()].reduce((s, w) => s + w, 0), 0);
  if (m2 === 0) return { of: membership, count: membership.length, modularity: 0, levels: 0 };

  for (let level = 0; level < 32; level++) {
    const n = nbrs.length;
    const k = nbrs.map((m, i) => self[i] + [...m.values()].reduce((s, w) => s + w, 0));
    const comm = Array.from({ length: n }, (_, i) => i);
    const tot = [...k];
    const order = permutation(n, seed + level);
    let movedAny = false;
    for (let pass = 0; pass < 100; pass++) {
      let moved = false;
      for (const i of order) {
        const c = comm[i];
        const links = new Map<number, number>();
        for (const [j, w] of nbrs[i]) links.set(comm[j], (links.get(comm[j]) ?? 0) + w);
        tot[c] -= k[i];
        let best = c;
        let bestGain = (links.get(c) ?? 0) - (tot[c] * k[i]) / m2;
        for (const d of [...links.keys()].sort((a, b) => a - b)) {
          const gain = links.get(d)! - (tot[d] * k[i]) / m2;
          if (gain > bestGain + 1e-12) { best = d; bestGain = gain; }
        }
        tot[best] += k[i];
        if (best !== c) { comm[i] = best; moved = true; movedAny = true; }
      }
      if (!moved) break;
    }
    if (!movedAny) break;
    levels++;
    const relabel = new Map<number, number>();
    comm.forEach((c) => { if (!relabel.has(c)) relabel.set(c, relabel.size); });
    const size = relabel.size;
    const nextNbrs: Array<Map<number, number>> = Array.from({ length: size }, () => new Map());
    const nextSelf = new Array<number>(size).fill(0);
    for (let i = 0; i < n; i++) {
      const ci = relabel.get(comm[i])!;
      nextSelf[ci] += self[i];
      for (const [j, w] of nbrs[i]) {
        const cj = relabel.get(comm[j])!;
        if (ci === cj) nextSelf[ci] += w;
        else nextNbrs[ci].set(cj, (nextNbrs[ci].get(cj) ?? 0) + w);
      }
    }
    membership = membership.map((c) => relabel.get(comm[c])!);
    nbrs = nextNbrs;
    self = nextSelf;
    if (size === n) break;
  }
  const first = new Map<number, number>();
  const of = membership.map((c) => { if (!first.has(c)) first.set(c, first.size); return first.get(c)!; });
  return { of, count: first.size, modularity: modularity(g, of), levels };
}
