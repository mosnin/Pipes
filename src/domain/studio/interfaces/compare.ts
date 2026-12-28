import {
  Budget, Limit, LIMITS, Observer, signal, finalSignal,
  type Belief, type Limits, type Machine, type Port,
} from "./machine";

export type Relation = "service" | "peer";
export type Cause = "direction" | "refused" | "unexpected" | "missing" | "readiness";
export type Failure = { event: string; cause: Cause; pair: number };
export type Pair = {
  before: Belief; after: Belief; moves: Map<string, number>;
  parent?: { pair: number; event: string };
};
export type Product = {
  relation: Relation;
  pairs: Pair[];
  metrics: { inspected: number; arcs: number; memberships: number; work: number };
} & (
  | { status: "refines" }
  | { status: "differs"; failure: Failure }
  | { status: "incomplete"; reason: string }
);

function publicPorts(model: Machine) {
  return model.ports.filter((p) => p.role !== "private");
}
function mismatch(a: Port, b?: Port) {
  return b !== undefined && b.role !== "private" && b.role !== a.role;
}

function obligations(before: Belief, after: Belief, input: ReadonlySet<string>, relation: Relation) {
  const ids = [...new Set([...before.offers.keys(), ...after.offers.keys()])].sort();
  const accepted = new Set<string>();
  // With service ownership, input availability must hold immediately after
  // *every* private history. No behavior is promised after an input that the
  // reference can refuse. A peer may also rely on which outputs it can join.
  const fail = (event: string, cause: Cause) => ({ accepted, fault: { event, cause } });
  for (const id of ids) {
    const a = before.offers.get(id), b = after.offers.get(id);
    if (input.has(id) && a?.required && !b?.required) return fail(id, "refused");
  }
  for (const id of ids) {
    const a = before.offers.get(id), b = after.offers.get(id);
    if (relation === "peer") {
      if (!a) return fail(id, "unexpected");
      if (!b) return fail(id, "missing");
      if (!signal(id) && a.required !== b.required) return fail(id, "readiness");
    } else if (input.has(id)) {
      if (!a?.required) continue;
    } else {
      if (b && !a) return fail(id, "unexpected");
      if (!b) continue;
    }
    if (!finalSignal(id)) accepted.add(id);
  }
  return { accepted, fault: undefined };
}

/** Inclusion of public behaviors with explicit input refusals. Breadth-first
 * search on pairs of closed sets gives a shortest public distinguishing prefix.
 * No positive answer is possible with an unexplored edge or exceeded cap. */
export function compare(
  reference: Machine, proposed: Machine, relation: Relation = "service", limits: Limits = LIMITS
): Product {
  const budget = new Budget(limits);
  const metrics = { inspected: 0, arcs: 0, memberships: 0, work: 0 };
  const pairs: Pair[] = [];
  const common = { pairs, metrics, relation };
  const ids = new Map<string, number>();
  function intern(before: Belief, after: Belief, parent?: Pair["parent"]) {
    const size = before.states.length + after.states.length;
    budget.charge(size + before.offers.size + after.offers.size);
    const key = before.states.join(",") + "/" + after.states.join(",");
    const known = ids.get(key);
    if (known !== undefined) return known;
    if (ids.size >= limits.pairs) throw new Limit("observable pairs");
    if (metrics.memberships + size > limits.memberships) throw new Limit("state memberships");
    metrics.memberships += size;
    const index = pairs.length;
    ids.set(key, index);
    pairs.push({ before, after, moves: new Map(), parent });
    return index;
  }
  try {
    const a = new Observer(reference, budget), b = new Observer(proposed, budget);
    const inputs = new Set([...publicPorts(reference), ...publicPorts(proposed)]
      .filter((p) => p.role === "input").map((p) => p.id));
    intern(a.close([0]), b.close([0]));
    const conflict = publicPorts(reference).find((p) => mismatch(p, b.ports.get(p.id)));
    if (conflict) return { ...common, status:"differs", failure: { pair: 0, cause: "direction", event: conflict.id } };
    for (const [pair, node] of pairs.entries()) {
      const { accepted, fault } = obligations(node.before, node.after, inputs, relation);
      if (fault) return { ...common, status: "differs", failure: { pair, ...fault } };
      if (metrics.arcs + accepted.size > limits.arcs) throw new Limit("observable transitions");
      const left = a.successors(node.before, accepted), right = b.successors(node.after, accepted);
      for (const event of accepted) {
        const x = left.get(event), y = right.get(event);
        if (!x || !y) throw new Error("An interface obligation has no target.");
        const next = intern(a.close(x), b.close(y), { pair, event });
        node.moves.set(event, next);
        metrics.arcs++;
      }
      metrics.inspected++;
    }
    return { ...common, status: "refines" };
  } catch (e) {
    if (e instanceof Limit) return { ...common, status: "incomplete", reason: e.message };
    throw e;
  } finally {
    metrics.work = budget.used;
  }
}

export function pathTo(check: Product, index: number) {
  const path = [index], events: string[] = [];
  if (!check.pairs[index]) throw new Error("Unknown comparison position.");
  let edge = check.pairs[index].parent;
  while (edge) {
    path.push(edge.pair);
    events.push(edge.event);
    edge = check.pairs[edge.pair].parent;
  }
  return { path: path.reverse(), events: events.reverse() };
}

/** Produce concrete traces for both sides. A witness for absence must always
 * be accompanied by the full closed-set offer count, not just one replay. */
export function witness(left: Machine, right: Machine, check: Product) {
  if (check.status !== "differs") return;
  const { pair, cause, event } = check.failure;
  const { path, events } = pathTo(check, pair);
  function side(model: Machine, field: "before" | "after") {
    const graph = new Observer(model, new Budget());
    const layers = path.map((p) => check.pairs[p][field]);
    const last = layers.at(-1)!;
    const offer = last.offers.get(event);
    const enabled = cause === "refused" || cause === "readiness" ? !!offer?.required : !!offer;
    const state = cause === "direction" ? 0 : last.states.find((state) => graph.offers(state, event) === enabled);
    if (state === undefined) throw new Error("No consistent concrete example for this observation.");
    return {
      ...graph.explain(layers, events, state, enabled && cause !== "direction" ? event : undefined),
      enabled: cause === "direction" ? null : enabled,
      supported: offer?.possible ?? 0,
      total: last.states.length
    };
  }
  return { path, events, before: side(left, "before"), after: side(right, "after") };
}
export type Witness = NonNullable<ReturnType<typeof witness>>;
