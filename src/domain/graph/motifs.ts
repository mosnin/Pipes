import { simpleAdjacency, type Digraph } from "./digraph";

export type MotifCounts = {
  /** a -> b, b -> c, a -> c: a decision reaches c directly and through b. */
  feedForward: number;
  /** a -> c, a -> d, b -> c, b -> d: two sources jointly drive two targets. */
  biFan: number;
  /** a -> b -> c -> a. */
  threeCycle: number;
  /** a -> b and b -> a. */
  mutual: number;
  /** Feed-forward loops each node takes part in, any role. */
  perNode: number[];
};

/**
 * Network motifs (Milo et al. 2002) counted exactly on the simple graph without
 * self loops. Feed-forward and three-cycle counts are O(sum of out-degree
 * squared); bi-fans enumerate source pairs, O(n^2 d). Fine for organization
 * sized graphs (hundreds of nodes), not for millions.
 *
 * Question: where does the organization double-check itself (feed-forward
 * loops), share control (bi-fans), or talk in circles (three-cycles)?
 */
export function motifs(g: Digraph): MotifCounts {
  const adj = simpleAdjacency(g).map((ws, v) => ws.filter((w) => w !== v));
  const n = adj.length;
  const has = adj.map((ws) => new Set(ws));
  const perNode = new Array<number>(n).fill(0);
  let feedForward = 0;
  let threeCycle = 0;
  let mutual = 0;
  for (let a = 0; a < n; a++) {
    for (const b of adj[a]) {
      if (b > a && has[b].has(a)) mutual++;
      for (const c of adj[b]) {
        if (c === a || c === b) continue;
        if (has[a].has(c)) { feedForward++; perNode[a]++; perNode[b]++; perNode[c]++; }
        if (has[c].has(a) && a < b && a < c) threeCycle++;
      }
    }
  }
  let biFan = 0;
  for (let a = 0; a < n; a++) {
    for (let b = a + 1; b < n; b++) {
      const common = adj[a].filter((c) => c !== b && has[b].has(c) && c !== a).length;
      biFan += (common * (common - 1)) / 2;
    }
  }
  return { feedForward, biFan, threeCycle, mutual, perNode };
}
