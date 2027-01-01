import { editDefinition } from "./editing";
import { assemble, type Assembly } from "./assemble";
import { fail, type Predicate, type Protocol } from "./format";
import { advance, enabled, matches, participants, type Network, type Rule } from "./protocol";

// Bound memory by both the number of markings and the size of each vector.
// The graph is a reachable subset. A truncated search can report a concrete
// counterexample, but cannot certify absence or universal progress.
export const SEARCH = { nodes: 24000, vectors: 2000000, edges: 120000, work: 5000000, propertyWork: 12000000 };
export type Step = { from: number; to: number; action: number };
export type Marking = {
  state: Uint8Array; parent?: Step; depth: number; out: Step[]; incoming: Step[]; terminal: boolean; complete: boolean;
};
export type Graph = {
  network: Network; nodes: Marking[]; edges: Step[]; deadlocks: number[]; terminals: number[];
  limit?: string; scanned: number; unseen: { path: string; state: string }[];
};
export type Verdict = "pass" | "fail" | "unknown" | "inactive";
export type Finding = {
  rule: Rule; verdict: Verdict; count: number; witness?: number; continuation?: Step[]; repeats?: number; reason?: string;
};
export type Exploration = Graph & {
  findings: Finding[]; ok: boolean; complete: boolean;
};

const key = (v: Uint8Array) => String.fromCharCode(...v);
export function trace(graph: Graph, target: number) {
  const path: Step[] = [];
  let node = graph.nodes[target] ?? fail("Unknown state.");
  while (node.parent) {
    path.push(node.parent);
    node = graph.nodes[node.parent.from];
  }
  return path.reverse();
}
export function values(graph: Graph, state: number) {
  const v = graph.nodes[state]?.state ?? fail("Unknown state.");
  return Object.fromEntries(graph.network.regions.map((r) => [r.path, r.states[v[r.index]].id]));
}
export function transitions(graph: Graph, step: Step) {
  const event = graph.network.actions[step.action];
  return participants(event).map((region) => {
    const r = graph.network.regions[region];
    return { path: r.path, from: r.states[graph.nodes[step.from].state[region]].id, to: r.states[graph.nodes[step.to].state[region]].id };
  });
}

function graphOf(network: Network, maxStates: number): Graph {
  if (!Number.isSafeInteger(maxStates) || maxStates < 1 || maxStates > SEARCH.nodes) fail("Use 1 to " + SEARCH.nodes + " reachable states.");
  const { regions, initial, actions } = network;
  const max = Math.min(maxStates, Math.floor(SEARCH.vectors / regions.length));
  const nodes: Marking[] = [], edges: Step[] = [], index = new Map<string, number>();
  const deadlocks: number[] = [], terminals: number[] = [];
  const visits = regions.map(() => new Set<number>());
  function add(state: Uint8Array, parent?: Step) {
    const terminal = regions.every((r) => r.rotation || r.counter || r.states[state[r.index]].terminal);
    if (terminal) terminals.push(nodes.length);
    for (let i = 0; i < state.length; i++) visits[i].add(state[i]);
    index.set(key(state), nodes.length);
    nodes.push({ state, parent, terminal, depth: parent ? nodes[parent.from].depth + 1 : 0, complete: false, out: [], incoming: [] });
  }
  add(initial);
  let work = 0, scanned = 0, limit: string | undefined;
  const charges = actions.map((a) => 1 + a.when.length + a.moves.reduce((n, move) =>
    n + 1 + Math.max(0, ...[...move.edges.values()].map((e) => e.when.length)), 0) +
    a.blocks.reduce((n, rule) => n + rule.length + 1, 0));
  search: for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    for (const [j, action] of actions.entries()) {
      work += charges[j];
      if (work > SEARCH.work) { limit = "transition work"; break search; }
      if (!enabled(node.state, action)) continue;
      work += regions.length;
      work+=action.counters?.length ?? 0;
      if(action.rotations) for(const r of action.rotations) work+=r.cost;
      if(work>SEARCH.work) { limit="transition work"; break search; }
      const next = advance(node.state, action);
      const found = index.get(key(next));
      if (found === undefined && nodes.length >= max) { limit = "reachable states"; break search; }
      if (edges.length >= SEARCH.edges) { limit = "transitions"; break search; }
      const step = { from: i, to: found ?? nodes.length, action: j };
      if (found === undefined) add(next, step);
      nodes[step.to].incoming.push(step);
      node.out.push(step);
      edges.push(step);
    }
    if (!node.out.length && !node.terminal) deadlocks.push(i);
    node.complete = true;
    scanned++;
  }
  const unseen = regions.flatMap((r, i) => r.states.flatMap((s, j) => visits[i].has(j) ? [] : [{ path: r.path, state: s.id }]));
  return { network, nodes, edges, deadlocks, terminals, scanned, limit, unseen };
}

// Least fixed points for "there exists a continuation" (EF) and "every
// maximal continuation eventually" (AF). A non-goal sink never qualifies.
// No assumed fairness can quietly turn an indefinitely postponable event
// into a guarantee.
function reverse(graph: Graph, goal: number[], universal: boolean) {
  const queue = [...goal], reached = new Uint8Array(graph.nodes.length);
  const remaining = graph.nodes.map((n) => n.out.length);
  for (const i of goal) reached[i] = 1;
  for (const id of queue) for (const { from } of graph.nodes[id].incoming) {
    if (reached[from] || (universal && --remaining[from] !== 0)) continue;
    reached[from] = 1;
    queue.push(from);
  }
  return reached;
}

function check(graph: Graph, rule: Rule): Finding {
  const goal: number[] = [];
  graph.nodes.forEach(({ state }, i) => { if (matches(state, rule.when)) goal.push(i); });
  const base = { rule, count: goal.length };
  if (rule.kind === "forbid" || rule.kind === "reach") {
    const seen = goal.length > 0;
    return { ...base, verdict: !seen && graph.limit ? "unknown" : seen === (rule.kind === "reach") ? "pass" : "fail", witness: goal[0] };
  }
  if (graph.limit) return { ...base, verdict: "unknown", reason: graph.limit };
  const universal = rule.kind === "eventually" || rule.kind === "recur";
  const won = reverse(graph, goal, universal);
  let triggered = false;
  const first = graph.nodes.findIndex((node, i) => {
    // Without a trigger, an eventuality starts at the initial state.
    if (rule.kind === "eventually" && (rule.after ? !matches(node.state, rule.after) : i !== 0)) return false;
    triggered = true;
    return !won[i];
  });
  if (!triggered) return { ...base, verdict: "inactive", reason: "The triggering condition is unreachable." };
  if (first < 0) return { ...base, verdict: "pass" };
  if (!universal) return { ...base, verdict: "fail", witness: first };
  const continuation: Step[] = [], seen = new Set<number>();
  let point = first;
  while (!seen.has(point)) {
    seen.add(point);
    const edge = graph.nodes[point].out.find((e) => !won[e.to]);
    if (!edge) return { ...base, verdict: "fail", witness: first, continuation };
    continuation.push(edge);
    point = edge.to;
  }
  return { ...base, verdict: "fail", witness: first, continuation, repeats: point };
}

export function explore(a: Assembly, maxStates = SEARCH.nodes): Exploration {
  const network = a.network ?? fail("Define at least one state machine.");
  const graph = graphOf(network, maxStates);
  let work = 0;
  const findings: Finding[] = network.rules.map((rule) => {
    work += graph.nodes.length * (1 + rule.when.length + (rule.after?.length ?? 0));
    if (rule.kind === "recover" || rule.kind === "eventually" || rule.kind === "recur") work += graph.edges.length;
    if (work > SEARCH.propertyWork) return { rule, verdict: "unknown", count: 0, reason: "Property work limit" };
    return check(graph, rule);
  });
  const complete = !graph.limit && !findings.some((f) => f.verdict === "unknown");
  const ok = complete && !graph.deadlocks.length && findings.every((f) => f.verdict === "pass");
  return { ...graph, findings, ok, complete };
}

export function witness(graph: Graph, finding: Finding) {
  return finding.witness === undefined ? [] : [...trace(graph, finding.witness), ...(finding.continuation ?? [])];
}

export type Interlock = {
  feasible: boolean; winning: number; total: number; cut: number;
  blocks: Protocol["blocks"]; reason?: string;
};

/** Greatest safe, non-deadlocking subset for the explicit transition graph.
 * Environment actions must stay enabled. A controller may only remove
 * controllable moves. Reachability and eventuality still require a replay. */
export function interlock(graph: Exploration): Interlock {
  const { nodes, network } = graph;
  const deny = (reason: string, winning = 0): Interlock =>
    ({ feasible: false, winning, total: nodes.length, blocks: [], cut: 0, reason });
  if (!graph.complete) return deny("Finish the state search before deriving an interlock.");
  const bad = new Uint8Array(nodes.length), queue: number[] = [];
  const unsafe = network.rules.filter((r) => r.kind === "forbid");
  const live = nodes.map((s) => s.out.length);
  function reject(i: number) { if (!bad[i]) { bad[i] = 1; queue.push(i); } }
  for (const i of graph.deadlocks) reject(i);
  nodes.forEach((node, i) => { if (unsafe.some((rule) => matches(node.state, rule.when))) reject(i); });
  for (const point of queue) for (const step of nodes[point].incoming) {
    if (bad[step.from]) continue;
    if (network.actions[step.action].external || --live[step.from] === 0 && !nodes[step.from].terminal) reject(step.from);
  }
  const winning = nodes.length - queue.length;
  if (bad[0]) return deny("No safe, deadlock-free interlock from the initial state. Change the design or the environmental assumptions.", winning);
  return compileControls(graph, winning, step => !bad[step.to]);
}

/** Only suppress decisions from a state still reachable under the policy.
 * Remove a guard term only if every retained event stays available. */
export function compileControls(graph: Exploration, winning: number, keep: (step: Step) => boolean): Interlock {
  const { nodes, network } = graph;
  const deny = (reason: string, size: number): Interlock =>
    ({ feasible:false, winning:size, total:nodes.length, blocks:[], cut:0, reason });
  const allowed = new Map<number, number[]>(), cuts: Step[] = [];
  const kept = new Set([0]);
  for (const i of kept) for (const edge of nodes[i].out) {
    if (!keep(edge)) {
      if (network.actions[edge.action].external) return deny("A controller cannot suppress an external event.", winning);
      cuts.push(edge);
      continue;
    }
    kept.add(edge.to);
    const rows = allowed.get(edge.action) ?? [];
    rows.push(edge.from);
    allowed.set(edge.action, rows);
  }
  const blocks: Protocol["blocks"] = [];
  const compressed = new Map<number, number[][]>();
  let cost = 0;
  for (const { action, from } of cuts) {
    const vector = nodes[from].state;
    const prior = compressed.get(action) ?? [];
    cost += prior.length * vector.length;
    if (cost > SEARCH.propertyWork) return deny("Split the state space before compacting these controls.", winning);
    if (prior.some((row) => row.every((v, i) => v === -1 || v === vector[i]))) continue;
    const dims = network.regions.map((r) => r.index);
    const permitted = allowed.get(action) ?? [];
    // If this event must always be suppressed, predicate it on its own
    // machine. Picking the first unrelated region leads to redundant
    // copies of the same restriction and surprising coupling after reuse.
    if (!permitted.length) dims.splice(0, dims.length, network.actions[action].moves[0].region);
    for (let i = dims.length - 1; i >= 0 && dims.length > 1; i--) {
      const test = dims.filter((k) => k !== dims[i]);
      cost += test.length * (permitted.length + 1);
      if (cost > SEARCH.propertyWork) return deny("Split the state space before compacting these controls.", winning);
      if (!permitted.some((n) => test.every((p) => nodes[n].state[p] === vector[p]))) dims.splice(i, 1);
    }
    if (dims.length > 64 || blocks.length >= 256) return deny("Too many simultaneous conditions for one interlock.", winning);
    const when: Predicate[] = dims.map((d) => {
      const r = network.regions[d];
      return { path: r.path, state: r.states[vector[d]].id };
    });
    blocks.push({ event: network.actions[action].id, when });
    prior.push(Array.from(vector, (v, i) => dims.includes(i) ? v : -1));
    compressed.set(action, prior);
  }
  return { feasible: true, winning, total: nodes.length, cut: cuts.length, blocks };
}

/** The proposal is reviewable data. Re-assemble and recheck the entire
 * model before offering it as a draft. No deployed control is modified. */
export function propose(a: Assembly, graph: Exploration) {
  if (!a.network || graph.network !== a.network) fail("Verify the current version before editing.");
  const plan = interlock(graph);
  if (!plan.feasible || !plan.blocks.length) return { plan };
  const original = a.root.definition.protocol;
  const protocol = { ...original, blocks: [...(original?.blocks ?? []), ...plan.blocks] };
  const book = editDefinition(a, "", [{ op: "protocol", value: protocol }]);
  const next = explore(assemble(book));
  if (!next.complete || next.deadlocks.length || next.findings.some((f) => f.rule.kind === "forbid" && f.verdict === "fail"))
    fail("The proposed interlock could not be verified.");
  return { plan, book, next };
}
