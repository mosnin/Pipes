import { BOUNDS, fail } from "../format";
import type { Line } from "./flow";

export type Event = { name: string; cost: number; wires: number[] };
export type Charge = { weight: number; path: number[] };
export type Scenario = { size: number; starts: number[]; ends: number[]; edges: Line[]; events: Event[] };
type Search = { decision: Int8Array; paid: number; floor: number };
export type Outcome = {
  status: "optimal" | "bounded" | "already" | "immune";
  proof: "packing" | "search" | "range" | "survivor" | "empty";
  lower: number | null; upper: number | null;
  selected: number[]; removed: number[]; survivor: number[]; charges: Charge[];
  probes: number; budget: number; branches: number;
};

// An event removes the union of its wires. A wire may have multiple causes,
// or be unaffected by any of them. Never join their endpoints into a common
// "event vertex" as this can introduce paths that do not exist in the system.
function network({size, starts, ends, edges, events}: Scenario) {
  const valid = (n: number) => Number.isInteger(n) && n >= 0 && n < size;
  if (!Number.isInteger(size) || size < 2 || size > BOUNDS.parts + 1 ||
    !starts.length || !ends.length || !starts.every(valid) || !ends.every(valid) ||
    starts.length > size || ends.length > size || events.length > BOUNDS.links ||
    edges.length > BOUNDS.links) fail("Check the size and endpoints of the cause study.");
  const goal = new Uint8Array(size);
  for (const x of ends) goal[x] = 1;
  if (starts.some(x => goal[x]) || new Set(starts).size !== starts.length) fail("Choose separate ends.");
  const adj = Array.from({length:size}, (): Line[] => []);
  const wires = new Map<number, Line>(), owners: number[][] = [];
  for (const edge of edges) {
    const k = edge.rank;
    if (wires.has(k) || !Number.isInteger(k) || k < 0 || k >= BOUNDS.links ||
      !valid(edge.from) || !valid(edge.to)) fail("Choose active wires with distinct ranks.");
    wires.set(k, edge);
    owners[k] = [];
    adj[edge.from].push(edge);
  }
  let refs = 0;
  events.forEach((event, i) => {
    if (!Number.isInteger(event.cost) || event.cost < 1 || event.cost > 1_000_000 ||
      (refs += event.wires.length) > 4 * BOUNDS.links) fail("Check the weights and number of event assignments.");
    for (const k of event.wires) {
      if (!wires.has(k) || owners[k].at(-1) === i) fail("Assign each active wire once per cause.");
      owners[k].push(i);
    }
  });
  // One breadth-first search, including membership scans, is a probe.
  // Reuse buffers, so retries don't retain the previous reachability tree.
  const prev = new Int32Array(size), queue = new Int32Array(size);
  const breadth = size + edges.length + refs + events.length;
  function path(blocked: Uint8Array) {
    prev.fill(-1);
    queue.set(starts);
    for (const x of starts) prev[x] = -2;
    let tail = starts.length;
    for (let j = 0; j < tail; ++j) {
      next: for (const edge of adj[queue[j]]) {
        let v = edge.to;
        if (prev[v] !== -1) continue;
        for (const i of owners[edge.rank]) if (blocked[i]) continue next;
        prev[v] = edge.rank;
        if (!goal[v]) { queue[tail++] = v; continue; }
        const ranks: number[] = [];
        while (prev[v] >= 0) {
          ranks.push(prev[v]);
          v = wires.get(prev[v])!.from;
        }
        return ranks.reverse();
      }
    }
    return null;
  }
  return {wires, owners, path, breadth};
}

export function eventWires(events: Event[], chosen: number[]) {
  return [...new Set(chosen.flatMap(i => events[i].wires))].sort((a,b) => a-b);
}

// For each unresolved route, spend the smallest remaining price of any
// allowed event touching it. Once an event is saturated, remove ALL its
// wires. Count each event at most once per path. This gives a feasible
// weighted path packing even when two paths use the same wire.
export function minimizeCauses(s: Scenario, probes = 4096): Outcome {
  const {path, owners, breadth} = network(s);
  if (!Number.isInteger(probes) || probes < 2 || probes > 4096) fail("Choose 2 to 4,096 probes.");
  const budget = Math.min(probes, Math.floor(BOUNDS.studyWork / breadth));
  const {events} = s, n = events.length;
  const blocked = new Uint8Array(n);
  const charges: Charge[] = [];
  const empty = {budget, charges, selected:[], removed:[], survivor:[], branches:0};
  if (!path(blocked)) return {...empty, probes:1, status:"already", proof:"empty", lower:0, upper:0};
  const survivor = path(blocked.fill(1));
  if (survivor) return {...empty, probes:2, status:"immune", proof:"survivor", lower:null, upper:null, survivor};

  const ids = events.flatMap((e,i) => e.wires.length ? [i] : []);
  let best = ids, upper = ids.reduce((a,i) => a + events[i].cost,0);
  let used = 2, branches = 0, steps = 0;
  const stack: Search[] = [{decision:new Int8Array(n), paid:0, floor:1}];
  const slack = new Int32Array(n);
  function improve(cost: number) {
    if (cost <= upper) {
      const chosen = ids.filter(i => blocked[i]);
      if (cost < upper || chosen.length < best.length) { best = chosen; upper = cost; }
    }
  }
  // Disjoint branches require the chosen cause or forbid it. Each open
  // branch retains a valid lower bound even if a budget ends mid-search.
  search: while (stack.length && used < budget) {
    const node = stack.pop()!;
    const {decision, paid} = node;
    if (node.floor >= upper && branches) continue;
    for (const i of ids) {
      blocked[i] = +(decision[i] === 1);
      slack[i] = events[i].cost;
    }
    let price = paid, packed = paid;
    const added: number[] = [];
    for (;;) {
      if (used >= budget) { stack.push(node); break search; }
      ++used;
      const route = path(blocked);
      if (!route) break;
      const touches = new Set<number>();
      for (const k of route) for (const i of owners[k]) if (decision[i] !== -1) touches.add(i);
      if (!touches.size) continue search;
      let charge = Infinity;
      for (const i of touches) charge = Math.min(charge, slack[i]);
      if (!branches) {
        if (steps + route.length > 48_000) { stack.push(node); break search; }
        steps += route.length;
        charges.push({weight:charge, path:route});
      }
      packed += charge;
      node.floor = Math.max(node.floor, packed);
      if (node.floor >= upper) continue search;
      for (const i of touches) {
        slack[i] -= charge;
        if (slack[i] === 0) {
          blocked[i] = 1;
          price += events[i].cost;
          added.push(i);
        }
      }
    }
    improve(price);
    if (upper <= node.floor) continue;
    // Drop redundant expensive causes first. Each new incumbent has
    // already survived a complete, independent reachability test.
    added.sort((a,b) => events[b].cost - events[a].cost || events[a].wires.length - events[b].wires.length || b-a);
    for (const i of added) {
      if (used >= budget) { stack.push(node); break search; }
      blocked[i] = 0;
      ++used;
      if (path(blocked)) blocked[i] = 1;
      else {
        price -= events[i].cost;
        improve(price);
        if (upper <= node.floor) continue search;
      }
    }
    const pivot = added.find(i => blocked[i]);
    if (pivot === undefined) continue; // mandatory causes alone separate the graph
    ++branches;
    const include = decision.slice(), next = paid + events[pivot].cost;
    include[pivot] = 1;
    decision[pivot] = -1;
    stack.push(node);
    if (next < upper) stack.push({decision:include, paid:next, floor:Math.max(next,node.floor)});
  }
  const lower = stack.reduce((v,node) => Math.min(v,node.floor), upper);
  const dual = charges.reduce((sum,c) => sum+c.weight,0);
  return {budget, probes:used, branches, selected:best, removed:eventWires(events,best), survivor:[], charges,
    lower, upper, status:lower===upper?"optimal":"bounded",
    proof:lower!==upper?"range":dual===upper?"packing":"search"};
}

// Check the exhibited cut and weighted packing with a separate reachability
// scan. A successful check certifies these witnesses. An improved lower
// bound obtained by branching is reproducible by rerunning the search.
export function checkWitnesses(s: Scenario, out: Outcome) {
  const {events, edges, starts, ends} = s;
  const ranks = new Map(edges.map(e => [e.rank,e]));
  const end = new Set(ends), start = new Set(starts);
  const owners: number[][] = [];
  events.forEach((e,i) => { for (const k of e.wires) (owners[k] ??= []).push(i); });
  function touches(path: number[]) {
    let v = ranks.get(path[0])?.from;
    if (v === undefined || !start.has(v)) return;
    const labels = new Set<number>();
    for (const rank of path) {
      const wire = ranks.get(rank);
      if (!wire || wire.from !== v) return;
      for (const i of owners[rank] ?? []) labels.add(i);
      v = wire.to;
    }
    if (end.has(v)) return labels;
  }
  const {selected, removed, charges, lower, upper, survivor, status, proof} = out;
  if (status === "immune") return touches(survivor)?.size === 0 && proof === "survivor" &&
    !selected.length && !removed.length && !charges.length && lower === null && upper === null;
  if (lower === null || upper === null || lower < 0 || lower > upper || survivor.length ||
    !Number.isSafeInteger(lower) || !Number.isSafeInteger(upper)) return false;
  if (new Set(selected).size !== selected.length || selected.some(i => !Number.isInteger(i) || !events[i]?.wires.length) ||
      selected.reduce((n,i) => n + events[i].cost,0) !== upper) return false;
  const discarded = new Set(selected.flatMap(i => events[i].wires));
  if (discarded.size !== removed.length || removed.some((k,i) => !discarded.has(k) || (i > 0 && removed[i-1] >= k))) return false;
  const reachable = new Set(starts);
  const adj = Array.from({length:s.size}, (): number[] => []);
  for (const edge of edges) if (!discarded.has(edge.rank)) adj[edge.from].push(edge.to);
  for (const u of reachable) {
    if (end.has(u)) return false;
    for (const v of adj[u]) reachable.add(v);
  }
  const used = events.map(() => 0);
  let dual = 0;
  for (const {weight,path} of charges) {
    const labels = touches(path);
    if (!labels?.size || !Number.isSafeInteger(weight) || weight <= 0) return false;
    for (const i of labels) if ((used[i] += weight) > events[i].cost) return false;
    dual += weight;
  }
  if (dual > lower) return false;
  if (upper === 0) return status === "already" && proof === "empty";
  if (lower < upper) return status === "bounded" && proof === "range";
  return status === "optimal" && (proof === "packing" ? upper === dual : proof === "search");
}
