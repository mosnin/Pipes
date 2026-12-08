import { induced, type Digraph } from "./digraph";
import { isCyclic, stronglyConnected } from "./components";

/**
 * Minimum feedback arc set is NP-hard (Karp 1972), so this is a heuristic and
 * says so. Eades, Lin and Smyth (1993): peel sinks to the back and sources to
 * the front; otherwise move forward the node whose weighted out-degree most
 * exceeds its in-degree. Arcs that point backwards in the final order form a
 * feedback arc set: removing them leaves a DAG by construction. The better of
 * the order and its reverse is kept, so the set never weighs more than half of
 * the non-self-loop arcs. O(n^2 + m) as written, ties broken by index.
 *
 * Question: where is the cheapest place to break a runaway loop?
 */
export function feedbackArcSet(g: Digraph): { order: number[]; arcs: number[]; weight: number; heuristic: true } {
  const n = g.ids.length;
  const alive = new Array<boolean>(n).fill(true);
  const outW = new Array<number>(n).fill(0);
  const inW = new Array<number>(n).fill(0);
  const outDeg = new Array<number>(n).fill(0);
  const inDeg = new Array<number>(n).fill(0);
  g.arcs.forEach((a) => {
    if (a.from === a.to) return;
    outW[a.from] += a.weight; inW[a.to] += a.weight;
    outDeg[a.from]++; inDeg[a.to]++;
  });
  const front: number[] = [];
  const back: number[] = [];
  const remove = (v: number): void => {
    alive[v] = false;
    for (const ai of g.out[v]) { const a = g.arcs[ai]; if (a.to !== v && alive[a.to]) { inW[a.to] -= a.weight; inDeg[a.to]--; } }
    for (const ai of g.inn[v]) { const a = g.arcs[ai]; if (a.from !== v && alive[a.from]) { outW[a.from] -= a.weight; outDeg[a.from]--; } }
  };
  let left = n;
  while (left > 0) {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (let v = 0; v < n; v++) if (alive[v] && outDeg[v] === 0) { back.push(v); remove(v); left--; progressed = true; }
      for (let v = 0; v < n; v++) if (alive[v] && inDeg[v] === 0) { front.push(v); remove(v); left--; progressed = true; }
    }
    if (left === 0) break;
    let best = -1;
    for (let v = 0; v < n; v++) if (alive[v] && (best === -1 || outW[v] - inW[v] > outW[best] - inW[best])) best = v;
    front.push(best); remove(best); left--;
  }
  const order = [...front, ...back.reverse()];
  const pick = (ord: number[]) => {
    const pos = new Array<number>(n);
    ord.forEach((v, i) => (pos[v] = i));
    const arcs = g.arcs.map((a, i) => ({ a, i })).filter(({ a }) => pos[a.from] >= pos[a.to]).map(({ i }) => i);
    return { order: ord, arcs, weight: arcs.reduce((t, i) => t + g.arcs[i].weight, 0) };
  };
  const forward = pick(order);
  const reverse = pick([...order].reverse());
  return { ...(reverse.weight < forward.weight ? reverse : forward), heuristic: true };
}

/**
 * Feedback vertex set, also NP-hard (Karp 1972), by the standard greedy
 * heuristic: inside each strongly connected component that still holds a loop,
 * remove the node with the largest in-degree times out-degree, and repeat.
 * Question: which few agents or systems, if paused, stop every loop?
 */
export function feedbackVertexSet(g: Digraph): { nodes: number[]; heuristic: true } {
  const removed = new Set<number>();
  const n = g.ids.length;
  for (;;) {
    const keep = Array.from({ length: n }, (_, v) => v).filter((v) => !removed.has(v));
    const sub = induced(g, keep);
    const scc = stronglyConnected(sub);
    const looping = scc.components.filter((c) => isCyclic(sub, c));
    if (looping.length === 0) break;
    for (const comp of looping) {
      const set = new Set(comp);
      let best = -1;
      let bestScore = -1;
      for (const v of comp) {
        const self = sub.out[v].some((a) => sub.arcs[a].to === v);
        const outs = new Set(sub.out[v].map((a) => sub.arcs[a].to).filter((w) => set.has(w))).size;
        const ins = new Set(sub.inn[v].map((a) => sub.arcs[a].from).filter((w) => set.has(w))).size;
        const score = self ? Number.POSITIVE_INFINITY : outs * ins;
        if (score > bestScore) { best = v; bestScore = score; }
      }
      removed.add(keep[best]);
    }
  }
  return { nodes: [...removed].sort((a, b) => a - b), heuristic: true };
}
