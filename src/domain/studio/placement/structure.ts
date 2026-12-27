import { stronglyConnected } from "@/domain/dynamics/compile";
import { minimum, proves, type Assignment, type Prices } from "./assignment";

export type Arc = readonly [number, number];
export type Structure = {
  n: number; outgoing: number[][]; incoming: number[][];
  groups: number[][]; roots: number[][];
};
const order = (a: number, b: number) => a - b;
const indices = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Orient the pattern in the direction of influence for control. For sensing
 * solve the dual problem, reversing every edge including delayed edges. */
export function structure(n: number, arcs: Arc[], dual = false): Structure {
  const ids = indices(n);
  const outgoing = ids.map(() => [] as number[]), incoming = ids.map(() => [] as number[]);
  for (const arc of arcs) {
    const i = arc[dual ? 1 : 0], j = arc[dual ? 0 : 1];
    outgoing[i].push(j);
    incoming[j].push(i);
  }
  for (const set of [...outgoing, ...incoming]) set.sort(order);
  const groups = stronglyConnected(ids.map(String), (i) => outgoing[Number(i)].map(String))
    .map((group) => group.map(Number).sort(order)).sort((a, b) => a[0] - b[0]);
  const roots = groups.filter((g) => g.every((v) => incoming[v].every((p) => g.includes(p))));
  return { n, outgoing, incoming, roots, groups };
}

/** Give every installed channel its own state. Match the remaining states
 * to distinct predecessors. A failed alternating forest is a Hall witness. */
export function coverage(graph: Structure, installed: number[]) {
  const { n, incoming, outgoing } = graph;
  const available = new Set(installed);
  const owner: number[] = Array(n).fill(-1);
  const parent: number[] = indices(n).map((i) => available.has(i) ? -1 : -2);
  const enter = (i: number, seen: Uint8Array): boolean => {
    for (const k of incoming[i]) if (!seen[k]) {
      seen[k] = 1;
      if (owner[k] < 0 || enter(owner[k], seen)) {
        owner[k] = i;
        parent[i] = k;
        return true;
      }
    }
    return false;
  };
  const unmatched = [];
  for (let v = 0; v < n; v++) {
    if (!available.has(v) && !enter(v, new Uint8Array(n))) unmatched.push(v);
  }
  const affected = new Set(unmatched), neighbors = new Set<number>();
  for (const v of affected) for (const k of incoming[v]) {
    neighbors.add(k);
    if (owner[k] >= 0) affected.add(owner[k]);
  }
  const missing = graph.roots.filter((g) => !g.some((i) => available.has(i)));
  const reached = new Set(available);
  for (const v of reached) for (const next of outgoing[v]) reached.add(next);
  const unseen = indices(n).filter((v) => !reached.has(v));
  return { full: !unmatched.length && !unseen.length, matched: n - unmatched.length,
    parent, missing, unseen,
    ...(unmatched.length ? { shortage: { targets: [...affected].sort(order), choices: [...neighbors].sort(order) } } : {}) };
}

export type Offer = { price: number; status: "available" | "installed" | "blocked" };
export type Layout = { selected: number[]; additions: number[]; price: number };

export function layout(offers: Offer[], selected: number[]): Layout {
  const additions = selected.filter((i) => offers[i].status !== "installed");
  return { selected, additions, price: additions.reduce((total, i) => total + offers[i].price, 0) };
}

export type Certificate = { base: number; factor: number; proof: Assignment; prepaid: number[] };

/**
 * A minimum-cost assignment with one prepaid channel per uncovered source
 * component. The extra column can be used only once and discounts the first
 * chosen site by the price of the cheapest eligible site there. If no site
 * has to carry matching load, add that cheapest site after assignment.
 * Multiplying prices by n+1 makes smaller additions the exact tie breaker.
 */
export function allocation(graph: Structure, offers: Offer[]) {
  const { n, roots, incoming } = graph;
  const factor = n + 1;
  const pinned = new Set(indices(n).filter((i) => offers[i].status === "installed"));
  const fees = offers.map((o) => o.status === "blocked" ? null : o.status === "installed" ? 0 : o.price * factor + 1);
  const uncovered = roots.filter((g) => !g.some((v) => pinned.has(v)));
  const prepaid: number[] = [];
  for (const g of uncovered) {
    const choice = g.filter((v) => fees[v] !== null).sort((a, b) => fees[a]! - fees[b]! || a - b)[0];
    if (choice === undefined) return;
    prepaid.push(choice);
  }
  const prices: Prices = indices(n).map((i) => {
    const row = Array<number | null>(2 * n + uncovered.length).fill(null);
    for (const source of incoming[i]) row[source] = 0;
    row[n + i] = fees[i];
    if (fees[i] !== null) uncovered.forEach((g, k) => {
      if (g.includes(i)) row[2 * n + k] = fees[i]! - fees[prepaid[k]]!;
    });
    return row;
  });
  return { prices, pinned, prepaid, factor, base: prepaid.reduce((s, i) => s + fees[i]!, 0) };
}

export function cheapest(graph: Structure, offers: Offer[]) {
  const problem = allocation(graph, offers);
  if (!problem) return;
  const { prices, pinned, prepaid, factor, base } = problem;
  const proof = minimum(prices);
  if (!proof) return;
  const selected = new Set(pinned);
  proof.column.forEach((j, i) => { if (j >= graph.n) selected.add(i); });
  prepaid.forEach((i, k) => { if (!proof.column.includes(2 * graph.n + k)) selected.add(i); });
  const plan = layout(offers, [...selected].sort(order));
  if (!proves(prices, proof) || !coverage(graph, plan.selected).full ||
      plan.price * factor + plan.additions.length !== base + proof.value)
    throw new Error("The placement failed independent verification.");
  return { plan, certificate: { base, factor, prepaid, proof } satisfies Certificate };
}
