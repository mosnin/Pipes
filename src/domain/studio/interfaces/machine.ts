import type { Exploration, Step } from "../states";

/** A protocol is projected after its local synchronizations have been compiled.
 * The parent can coordinate exported actions. All exogenous events are kept
 * visible even if their declaring component is below the selected boundary. */
export type Visibility = "boundary" | "expanded";
export type Port = { id: string; name: string; role: "input" | "reply" | "private" };
export type Machine = {
  ports: Port[];
  nodes: { terminal: boolean; out: Step[] }[];
  truncated?: string;
};
export function machine(g: Exploration, visibility: Visibility): Machine {
  const offered = new Set(g.network.exports.get("") ?? []);
  return {
    nodes: g.nodes,
    ports: g.network.actions.map(({ id, name, external }) => ({
      id, name,
      role: external ? "input" : visibility === "expanded" || offered.has(id) ? "reply" : "private",
    })),
    truncated: g.limit
  };
}

// These labels cannot collide with a protocol identifier. Waiting is an
// observation: the caller can probe again, this time knowing the component is
// quiet. Stopping, completion and an infinite private run end a trace.
export const signals = {
  "#done": "Complete",
  "#stuck": "Blocked",
  "#spin": "Private cycle",
  "#wait": "Waiting for input",
} as const;
export type Signal = keyof typeof signals;
export function signal(id: string): id is Signal {
  return Object.hasOwn(signals, id);
}
export function finalSignal(id: string) {
  return signal(id) && id !== "#wait";
}

export const LIMITS = {
  pairs: 12000,
  memberships: 180000,
  arcs: 150000,
  work: 5_000_000,
  // The two external graphs are bounded independently in states.ts.
};
export type Limits = typeof LIMITS;
export class Limit extends Error {}
export class Budget {
  used = 0;
  constructor(readonly limits: Limits = LIMITS) {}
  charge(n = 1) {
    this.used += n;
    if (this.used > this.limits.work) throw new Limit("transition inspections");
  }
}

export type Offer = {
  id: string;
  possible: number;
  // Universal availability is a fact about all compatible concrete states,
  // never a guess from one chosen path.
  required: boolean;
};
export type Belief = { states: number[]; offers: Map<string, Offer> };
const lexical = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

export class Observer {
  readonly ports = new Map<string, Port>();
  readonly hidden: boolean[];
  readonly observations: Signal[][];
  private readonly incoming: Step[][];
  constructor(readonly model: Machine, readonly budget: Budget) {
    if (model.truncated) throw new Limit("state exploration · " + model.truncated);
    if (!model.nodes.length) throw new Error("Choose an initial state.");
    for (const port of model.ports) {
      if (this.ports.has(port.id) || signal(port.id)) throw new Error("A protocol repeated an event.");
      this.ports.set(port.id, port);
    }
    this.hidden = model.ports.map((p) => p.role === "private");
    this.incoming = model.nodes.map(() => []);
    // Eliminate sinks of the private graph. The survivors can take private
    // steps forever, including a self-loop or an infinite branch with exits.
    const privateCount = new Int32Array(model.nodes.length);
    const sinks: number[] = [];
    this.observations = model.nodes.map((node, i) => {
      this.budget.charge(node.out.length + 1);
      let active = false;
      const distinct = new Set<number>();
      for (const step of node.out) {
        const event = model.ports[step.action];
        if (step.from !== i || !event || !this.incoming[step.to] || distinct.has(step.action)) {
          throw new Error("A concrete state needs one destination per enabled event.");
        }
        distinct.add(step.action);
        this.incoming[step.to].push(step);
        if (event.role !== "input") active = true;
        if (this.hidden[step.action]) privateCount[i]++;
      }
      if (!privateCount[i]) sinks.push(i);
      if (node.terminal && node.out.length) throw new Error("A completed system cannot still move.");
      return node.terminal ? ["#done"] : !node.out.length ? ["#stuck"] : !active ? ["#wait"] : [];
    });
    for (const sink of sinks) {
      for (const step of this.incoming[sink]) {
        if (this.hidden[step.action] && --privateCount[step.from] === 0) sinks.push(step.from);
      }
    }
    privateCount.forEach((n, i) => { if (n) this.observations[i].push("#spin"); });
  }

  /** Close over zero or more unobservable steps, without assuming fairness. */
  close(seed: Iterable<number>): Belief {
    const seen = new Set(seed);
    const counts = new Map<string, number>();
    const add = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1);
    for (const state of seen) {
      const node = this.model.nodes[state];
      this.budget.charge(1 + node.out.length);
      for (const step of node.out) {
        if (this.hidden[step.action]) seen.add(step.to);
        else add(this.model.ports[step.action].id);
      }
      for (const symbol of this.observations[state]) add(symbol);
    }
    if (!seen.size) throw new Error("No concrete path reaches this observation.");
    const offers = new Map<string, Offer>();
    for (const id of [...counts.keys()].sort(lexical)) {
      const possible = counts.get(id)!;
      offers.set(id, { id, possible, required: possible === seen.size });
    }
    return { states: [...seen].sort((a, b) => a - b), offers };
  }

  /** Group enabled destinations in one pass. Do not rescan the graph per port. */
  successors(b: Belief, ids: ReadonlySet<string>) {
    const next = new Map<string, Set<number>>();
    const add = (id: string, state: number) => {
      if (!ids.has(id)) return;
      let to = next.get(id);
      if (!to) next.set(id, to = new Set());
      to.add(state);
    };
    for (const state of b.states) {
      const out = this.model.nodes[state].out;
      this.budget.charge(1 + out.length);
      for (const step of out) if (!this.hidden[step.action]) add(this.model.ports[step.action].id, step.to);
      if (this.observations[state].includes("#wait")) add("#wait", state);
    }
    return next;
  }

  offers(state: number, id: string) {
    if (signal(id)) return this.observations[state].includes(id);
    return this.model.nodes[state].out.some((step) => this.model.ports[step.action].id === id && !this.hidden[step.action]);
  }

  /** Reconstruct a real path ending at the requested concrete state. A back
   * search stays inside each layer and never switches to an unrelated hidden
   * branch just because that branch has the same public prefix. */
  explain(layers: Belief[], history: string[], target: number, tail?: string) {
    const moves: Concrete[] = [];
    let current = target;
    const local = new Budget();
    const edge = (step: Step): Concrete => ({
      from: step.from, to: step.to, event: this.model.ports[step.action].id,
      private: this.hidden[step.action]
    });
    for (let k = history.length; k >= 0; k--) {
      const event = history[k - 1];
      const here = new Set(layers[k].states);
      const prev = new Set(layers[k - 1]?.states);
      const suffix = new Map<number, Step>();
      const reached = new Set([current]);
      let start: number | undefined, first: Concrete | undefined;
      search: for (const state of reached) {
        if (!k && !state) { start = state; break; }
        if (event === "#wait" && prev.has(state) && this.observations[state].includes(event)) {
          start = state;
          first = { from: state, to: state, event, private: false };
          break;
        }
        for (const step of this.incoming[state]) {
          local.charge();
          if (!this.hidden[step.action]) {
            if (event === this.model.ports[step.action].id && prev.has(step.from)) {
              start = state;
              first = edge(step);
              break search;
            }
          } else if (here.has(step.from) && !reached.has(step.from)) {
            reached.add(step.from);
            suffix.set(step.from, step);
          }
        }
      }
      if (start === undefined) throw new Error("Could not replay the selected path.");
      const chain: Concrete[] = [];
      for (let i = start; i !== current; ) {
        const next = suffix.get(i)!;
        chain.push(edge(next));
        i = next.to;
      }
      for (let i = chain.length - 1; i >= 0; i--) moves.push(chain[i]);
      if (first) moves.push(first);
      current = first?.from ?? start;
    }
    moves.reverse();
    if (tail === "#spin") {
      const index = new Map<number, number>();
      current = target;
      while (!index.has(current)) {
        index.set(current, moves.length);
        const next = this.model.nodes[current].out.find((e) =>
          this.hidden[e.action] && this.observations[e.to].includes("#spin"));
        if (!next) throw new Error("A private cycle could not be replayed.");
        moves.push(edge(next));
        current = next.to;
      }
      return { moves, target, cycleAt: index.get(current)! };
    }
    if (tail && !signal(tail)) {
      const next = this.model.nodes[target].out.find((s) => this.model.ports[s.action].id === tail);
      if (next) moves.push(edge(next));
    }
    return { moves, target };
  }
}
export type Concrete = { event: string; from: number; to: number; private: boolean };
