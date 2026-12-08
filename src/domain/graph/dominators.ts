import { simpleAdjacency, type Digraph } from "./digraph";

/**
 * Immediate dominators from `root` by Cooper, Harvey and Kennedy, "A Simple,
 * Fast Dominance Algorithm" (2001): iterate over reverse postorder until the
 * intersection of predecessors' dominators settles. Node d dominates v when
 * every path from the root to v passes through d.
 *
 * Question: whom must every piece of work pass through to reach this part of
 * the organization? A node with many dominated descendants is a gate: if it
 * stops, everything below it in the dominator tree stops with it.
 *
 * Returns idom per node: the root maps to itself, unreachable nodes to -1.
 */
export function dominators(g: Digraph, root: number): number[] {
  const adj = simpleAdjacency(g);
  const n = adj.length;
  const preds: number[][] = Array.from({ length: n }, () => []);
  adj.forEach((ws, v) => ws.forEach((w) => preds[w].push(v)));
  // Iterative DFS postorder from the root.
  const post: number[] = [];
  const seen = new Array<boolean>(n).fill(false);
  const stack: Array<[number, number]> = [[root, 0]];
  seen[root] = true;
  while (stack.length) {
    const top = stack[stack.length - 1];
    const [v, i] = top;
    if (i < adj[v].length) {
      top[1]++;
      const w = adj[v][i];
      if (!seen[w]) { seen[w] = true; stack.push([w, 0]); }
    } else { post.push(v); stack.pop(); }
  }
  const order = new Array<number>(n).fill(-1);
  post.forEach((v, i) => (order[v] = i));
  const rpo = [...post].reverse();
  const idom = new Array<number>(n).fill(-1);
  idom[root] = root;
  const intersect = (a: number, b: number): number => {
    while (a !== b) {
      while (order[a] < order[b]) a = idom[a];
      while (order[b] < order[a]) b = idom[b];
    }
    return a;
  };
  let changed = true;
  while (changed) {
    changed = false;
    for (const v of rpo) {
      if (v === root) continue;
      let next = -1;
      for (const p of preds[v]) {
        if (idom[p] === -1) continue;
        next = next === -1 ? p : intersect(p, next);
      }
      if (next !== -1 && idom[v] !== next) { idom[v] = next; changed = true; }
    }
  }
  return idom;
}

/** Children lists of the dominator tree; the root's own entry excludes itself. */
export function dominatorTree(idom: readonly number[]): number[][] {
  const children: number[][] = idom.map(() => []);
  idom.forEach((d, v) => { if (d !== -1 && d !== v) children[d].push(v); });
  return children;
}

/** How many nodes each node dominates, itself excluded. */
export function dominatedCount(idom: readonly number[]): number[] {
  const children = dominatorTree(idom);
  const size = idom.map(() => 0);
  const visit = (v: number): number => {
    let total = 0;
    const stack = [v];
    while (stack.length) {
      const x = stack.pop()!;
      for (const c of children[x]) { total++; stack.push(c); }
    }
    return total;
  };
  idom.forEach((d, v) => { if (d !== -1) size[v] = visit(v); });
  return size;
}
