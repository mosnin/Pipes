import type { Cause, Product, Relation } from "./compare";
import { pathTo } from "./compare";
import { type Machine, signal, finalSignal, LIMITS } from "./machine";

/** A positive proof is a finite closed relation. A negative proof is one
 * admitted word followed by a failed obligation. No implicit trust in a
 * submitted verdict, state count, witness, cost or transition index. */
export type Evidence =
  | { outcome: "refines"; relation: [number[], number[]][] }
  | { outcome: "differs"; history: string[]; event: string; cause: Cause };

export function extractProof(result: Product): Evidence | undefined {
  if (result.status === "incomplete") return;
  if (result.status === "differs") {
    const { event, cause, pair } = result.failure;
    return { outcome: "differs", event, cause, history: pathTo(result, pair).events };
  }
  return { outcome: "refines", relation: result.pairs.map((p) => [p.before.states, p.after.states]) };
}

type Ready = Map<string, { next: number[]; certain: boolean }>;
type Pair = [number[], number[]];
const signature = ([a, b]: Pair) => a.join(",") + "/" + b.join(",");

// Independent verifier over the compiled finite graphs. It does not call the
// search or read its transition table. In particular it detects private cycles
// by removing sources in the induced hidden graph (the search removes sinks).
export function verifyProof(base: Machine, next: Machine, mode: Relation, proof: Evidence): boolean {
  let budget = 8 * LIMITS.work;
  function charge(n: number) {
    budget -= n;
    if (budget < 0) throw new Error("Proof verification budget exceeded.");
  }
  function closure(m: Machine, seed: number[]) {
    const states = new Set(seed);
    for (const state of states) {
      const node = m.nodes[state];
      charge(1 + node.out.length);
      for (const edge of node.out) if (m.ports[edge.action].role === "private") states.add(edge.to);
    }
    return [...states].sort((i, j) => i - j);
  }
  function ready(m: Machine, states: number[]): Ready {
    const found = new Map<string, number[]>();
    const indegree = new Map<number, number>();
    for (const i of states) indegree.set(i, 0);
    function record(name: string, state: number) {
      const list = found.get(name);
      if (list) list.push(state);
      else found.set(name, [state]);
    }
    for (const state of states) {
      const { terminal, out } = m.nodes[state];
      charge(1 + out.length);
      if (terminal) record("#done", state);
      else if (!out.length) record("#stuck", state);
      else if (out.every((e) => m.ports[e.action].role === "input")) record("#wait", state);
      for (const e of out) {
        const port = m.ports[e.action];
        if (port.role === "private") indegree.set(e.to, indegree.get(e.to)! + 1);
        else record(port.id, e.to);
      }
    }
    const queue = states.filter((s) => !indegree.get(s));
    for (const state of queue) {
      for (const step of m.nodes[state].out) {
        if (m.ports[step.action].role !== "private") continue;
        const count = indegree.get(step.to)! - 1;
        indegree.set(step.to, count);
        if (!count) queue.push(step.to);
      }
    }
    if (queue.length < states.length) record("#spin", 0);
    return new Map([...found].map(([id, targets]) => [id, { next: targets, certain: targets.length === states.length }]));
  }

  if (base.truncated || next.truncated || (mode !== "service" && mode !== "peer")) return false;
  const roles = new Map<string, string>();
  const reversed = new Set<string>();
  for (const p of [...base.ports, ...next.ports]) if (p.role !== "private") {
    if (roles.has(p.id) && roles.get(p.id) !== p.role) reversed.add(p.id);
    roles.set(p.id, p.role);
  }
  if (reversed.size) return proof.outcome === "differs" && proof.history.length === 0 &&
    proof.cause === "direction" && reversed.has(proof.event);

  // Compute obligations per letter, independently of the traversal order.
  function judge(a: Ready, b: Ready, id: string): Cause | "both" | "ignore" {
    const x = a.get(id), y = b.get(id);
    if (!x && !y) return "ignore";
    if (roles.get(id) === "input") {
      if (x?.certain && !y?.certain) return "refused";
      if (mode === "service" && !x?.certain) return "ignore";
    }
    if (!x) return "unexpected";
    if (!y) return mode === "service" ? "ignore" : "missing";
    if (mode === "peer" && !signal(id) && y.certain !== x.certain) return "readiness";
    return "both";
  }
  function successor(a: Ready, b: Ready, id: string): Pair {
    const pair: Pair = [closure(base, a.get(id)!.next), closure(next, b.get(id)!.next)];
    charge(pair[0].length + pair[1].length);
    return pair;
  }
  const initial: Pair = [closure(base, [0]), closure(next, [0])];
  if (proof.outcome === "differs") {
    if (proof.history.length >= LIMITS.pairs || proof.cause === "direction") return false;
    let [s,t] = initial;
    for (const id of proof.history) {
      const a = ready(base, s), b = ready(next, t);
      if (finalSignal(id) || judge(a,b,id) !== "both") return false;
      [s,t] = successor(a,b,id);
    }
    const result = judge(ready(base,s), ready(next,t), proof.event);
    return result !== "ignore" && result !== "both" && result === proof.cause;
  }
  if (proof.outcome !== "refines" || proof.relation.length > LIMITS.pairs) return false;
  const relation = new Set<string>();
  let memberships = 0;
  for (const row of proof.relation) {
    if (row.length !== 2) return false;
    for (const side of row) {
      memberships += side.length;
      if (!side.length || memberships > LIMITS.memberships ||
        side.some((v,i) => !Number.isSafeInteger(v) || v < 0 || (i && v <= side[i-1]))) return false;
    }
    relation.add(signature(row));
  }
  if (relation.size !== proof.relation.length) return false;
  const known = new Set([signature(initial)]);
  const queue: Pair[] = [initial];
  let arcs = 0;
  for (const pair of queue) {
    if (!relation.delete(signature(pair))) return false;
    const a = ready(base,pair[0]), b = ready(next,pair[1]);
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const obligation = judge(a,b,id);
      if (obligation === "ignore") continue;
      if (obligation !== "both") return false;
      if (finalSignal(id)) continue;
      if (++arcs > LIMITS.arcs) return false;
      const into = successor(a,b,id), key = signature(into);
      if (!known.has(key)) {
        if (!relation.has(key)) return false;
        known.add(key);
        queue.push(into);
      }
    }
  }
  return relation.size === 0;
}
