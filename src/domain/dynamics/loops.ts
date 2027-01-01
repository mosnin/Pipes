import { stronglyConnected } from "./compile";
import { flatten } from "./flatten";
import { LIMITS, type Polarity, type SystemGraph } from "./types";

/**
 * Feedback loops. The causal graph is read off the model: every information
 * link as drawn, and every material link as the flow's effect on its stock (+
 * into it, - out of it). The stock's effect on its own flows travels on
 * information links, so a loop always passes through what really closes it.
 * Loops are the elementary cycles of that graph (Johnson's algorithm, capped
 * at LIMITS.loops), each labelled R or B by the parity of its negative links.
 */

export type CausalLink = { id: string; from: string; to: string; polarity: Polarity; delayed: boolean; material: boolean };

export type Loop = {
  id: string;
  /** R1, B2, and so on; a loop with an unknown link is U1. */
  label: string;
  polarity: "R" | "B" | "?";
  nodes: string[];
  links: string[];
  length: number;
  hasDelay: boolean;
};

export type LoopReport = { loops: Loop[]; links: CausalLink[]; truncated: boolean };

/** The causal graph of a (flattened) model. `inferred` fills in links drawn without a polarity. */
export function causalLinks(flat: SystemGraph, inferred: Record<string, Polarity> = {}): CausalLink[] {
  const kind = new Map(flat.nodes.map((n) => [n.id, n.kind]));
  const links: CausalLink[] = [];
  for (const e of flat.edges) {
    const from = kind.get(e.from);
    const to = kind.get(e.to);
    if (!from || !to || from === "cloud" || to === "cloud" || from === "system" || to === "system") continue;
    if (e.kind === "information") {
      const declared = e.polarity && e.polarity !== "?" ? e.polarity : undefined;
      links.push({ id: e.id, from: e.from, to: e.to, polarity: declared ?? inferred[e.id] ?? "?", delayed: Boolean(e.delay), material: false });
    } else if (from === "flow" && to === "stock") links.push({ id: e.id, from: e.from, to: e.to, polarity: "+", delayed: Boolean(e.delay), material: true });
    else if (from === "stock" && to === "flow") links.push({ id: e.id, from: e.to, to: e.from, polarity: "-", delayed: false, material: true });
  }
  return links;
}

/** The product of link polarities: odd negatives balance, even negatives reinforce. */
export function loopPolarity(polarities: Polarity[]): "R" | "B" | "?" {
  if (polarities.includes("?")) return "?";
  return polarities.filter((p) => p === "-").length % 2 === 1 ? "B" : "R";
}

/**
 * Johnson's algorithm for the elementary circuits of a directed graph, with a
 * cap on how many it returns and how long they may be.
 */
export function elementaryCycles(nodes: string[], next: (id: string) => string[], cap: number = LIMITS.loops, maxLength: number = LIMITS.loopLength): { cycles: string[][]; truncated: boolean } {
  // Strip acyclic regions once. This avoids recomputing a suffix SCC
  // decomposition for each feeder or sink in an otherwise sparse graph.
  const unique = [...new Set(nodes)];
  const all = new Set(unique);
  const neighbors = new Map(unique.map((id) => [id, [...new Set(next(id))].filter((k) => all.has(k)).sort()]));
  const outgoing = (id: string) => neighbors.get(id) ?? [];
  const cyclic = stronglyConnected(unique, outgoing).filter((c) => c.length > 1 || outgoing(c[0]).includes(c[0]));
  const order = cyclic.flat().sort();
  const position = new Map(order.map((n, i) => [n, i]));
  const cycles: string[][] = [];
  let truncated = false;
  // A layered graph may have exponentially many long return paths before
  // closing even one short circuit. Bound the exploration as well as output.
  let remaining = 250_000;
  let lengthLimited = false;
  for (let s = 0; s < order.length && !truncated; s++) {
    // The strong component holding s within the subgraph of nodes >= s.
    const allowed = (id: string) => (position.get(id) ?? -1) >= s;
    const sub = order.slice(s);
    const comps = stronglyConnected(sub, (v) => outgoing(v).filter(allowed));
    const comp = comps.find((c) => c.includes(order[s]));
    if (!comp || (comp.length === 1 && !outgoing(order[s]).includes(order[s]))) continue;
    const inComp = new Set(comp);
    const succ = (v: string) => outgoing(v).filter((w) => inComp.has(w));
    const start = order[s];
    const blocked = new Set<string>();
    const blockMap = new Map<string, Set<string>>();
    const path: string[] = [];
    const unblock = (u: string) => {
      const work = [u];
      while (work.length) {
        const x = work.pop()!;
        if (!blocked.delete(x)) continue;
        const b = blockMap.get(x);
        if (b) {
          for (const w of b) work.push(w);
          b.clear();
        }
      }
    };
    // Iterative circuit search.
    type Frame = { v: string; succ: string[]; i: number; found: boolean };
    const stack: Frame[] = [{ v: start, succ: succ(start), i: 0, found: false }];
    path.push(start);
    blocked.add(start);
    while (stack.length) {
      if (cycles.length >= cap || --remaining < 0) {
        truncated = true;
        break;
      }
      const f = stack[stack.length - 1];
      if (f.i < f.succ.length) {
        const w = f.succ[f.i++];
        if (w === start) {
          cycles.push([...path]);
          f.found = true;
        } else if (!blocked.has(w)) {
          if (path.length < maxLength) {
            path.push(w);
            blocked.add(w);
            stack.push({ v: w, succ: succ(w), i: 0, found: false });
          } else { f.found = true; lengthLimited = true; } // Leave skipped paths unblocked.
        }
        continue;
      }
      stack.pop();
      path.pop();
      if (f.found) unblock(f.v);
      else for (const w of f.succ) {
        const b = blockMap.get(w) ?? new Set<string>();
        b.add(f.v);
        blockMap.set(w, b);
      }
      if (stack.length && f.found) stack[stack.length - 1].found = true;
    }
  }
  return { cycles, truncated: truncated || lengthLimited };
}

export function findLoops(graph: SystemGraph, inferred: Record<string, Polarity> = {}, maxLength: number = LIMITS.loopLength): LoopReport {
  const { graph: flat } = flatten(graph);
  const links = causalLinks(flat, inferred);
  const out = new Map<string, CausalLink[]>();
  for (const l of links) out.set(l.from, [...(out.get(l.from) ?? []), l]);
  const nodes = [...new Set(links.flatMap((l) => [l.from, l.to]))];
  const { cycles, truncated } = elementaryCycles(nodes, (v) => (out.get(v) ?? []).map((l) => l.to), LIMITS.loops, maxLength);
  const loops: Omit<Loop, "id" | "label">[] = [];
  for (const cycle of cycles) {
    if (loops.length > LIMITS.loops) break;
    // Parallel links between the same pair (rare) make one loop per choice; take every combination.
    let choices: CausalLink[][] = [[]];
    for (let i = 0; i < cycle.length; i++) {
      const a = cycle[i];
      const b = cycle[(i + 1) % cycle.length];
      const options = (out.get(a) ?? []).filter((l) => l.to === b);
      const product: CausalLink[][] = [];
      take: for (const choice of choices) {
        for (const option of options) {
          product.push([...choice, option]);
          if (product.length + loops.length > LIMITS.loops) break take;
        }
      }
      choices = product;
    }
    for (const chosen of choices) {
      loops.push({ polarity: loopPolarity(chosen.map((l) => l.polarity)), nodes: cycle, links: chosen.map((l) => l.id), length: cycle.length, hasDelay: chosen.some((l) => l.delayed) });
    }
  }
  loops.sort((a, b) => a.length - b.length || a.nodes.join(">").localeCompare(b.nodes.join(">")) || a.links.join().localeCompare(b.links.join()));
  const counts = { R: 0, B: 0, "?": 0 };
  const ids = new Set<string>();
  const labelled = loops.slice(0, LIMITS.loops).map((l) => {
    counts[l.polarity]++;
    const label = `${l.polarity === "?" ? "U" : l.polarity}${counts[l.polarity]}`;
    const base = `loop_${l.links.join("_")}`.slice(0, 200);
    let id = base;
    for (let i = 2; ids.has(id); i++) id = base.slice(0, 194) + "__" + i;
    ids.add(id);
    return { ...l, id, label };
  });
  return { loops: labelled, links, truncated: truncated || loops.length > LIMITS.loops };
}
