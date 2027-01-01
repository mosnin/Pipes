import { countAfter, observes, registerCounters, type Counter } from "./counter";
import { observe, bindRotations, registerRotations, type Rotation } from "./rotation";
import type { Scope } from "./assemble";
import { fail, join, type ModeRule, type Predicate, type Protocol } from "./format";

export type Region = {
  path: string; name: string; index: number; initial: number;
  rotation?:Rotation;
  counter?:Counter;
  states: Protocol["states"]; byId: Map<string, number>;
};
export type Test = { region: number; state: number; not: boolean };
export type Clause = Test[];
export type Rule = { derived?:boolean; path: string; id: string; name: string; kind: ModeRule["kind"]; when: Clause; after?: Clause };
type Arc = { to: number; when: Clause };
type Participant = { region: number; edges: Map<number, Arc> };
export type Action = {
  id: string; name: string; external: boolean;
  rotations?:Rotation[];
  // Exported names consumed at inner synchronization boundaries.
  members?:string[];
  counters?:Counter[];
  moves: Participant[]; when: Clause; blocks: Clause[]; origins: string[];
};
export type Network = {
  regions: Region[]; actions: Action[]; rules: Rule[]; initial: Uint8Array; possible: string;
  // The public alphabet is visible to the immediate parent for synchronization.
  exports: Map<string, string[]>;
};
const reserve = (name: string) => name || "root";

export function matches(state: Uint8Array, tests: Clause) {
  for (const item of tests) if ((state[item.region] === item.state) === item.not) return false;
  return true;
}

export function availability(state: Uint8Array, action: Action):"unavailable"|"blocked"|"enabled" {
  for (const move of action.moves) {
    const edge = move.edges.get(state[move.region]);
    if (!edge || !matches(state, edge.when)) return "unavailable";
  }
  if (!matches(state, action.when)) return "unavailable";
  return action.blocks.some((clause) => matches(state, clause)) ? "blocked" : "enabled";
}

export function enabled(state: Uint8Array, action: Action) {
  return availability(state,action) === "enabled";
}

export function advance(state: Uint8Array, action: Action) {
  const next = state.slice();
  for (const move of action.moves) next[move.region] = move.edges.get(state[move.region])!.to;
  if(action.rotations) for(const r of action.rotations) next[r.index]=observe(r,state[r.index],next,matches);
  if(action.counters) for(const c of action.counters) next[c.index]=countAfter(c,state[c.index]);
  return next;
}

export function participants(a:Action) {
  const indices=a.moves.map(m=>m.region);
  if(a.rotations) for(const r of a.rotations) indices.push(r.index);
  if(a.counters) for(const c of a.counters) indices.push(c.index);
  return indices;
}

/** Each occurrence gets its own finite state. A sync consumes whole exposed
 * actions, checks every participant against the same before-state and moves
 * them simultaneously. Other actions can interleave independently. */
export function compileProtocol(root: Scope, scopes: Map<string, Scope>): Network | undefined {
  const regions: Region[] = [], owners = new Map<string, Region>();
  const rules: Rule[] = [], exports = new Map<string, string[]>();
  let work = 0;
  function charge(n: number) {
    work += n;
    if (work > 50000) fail("The expanded state model is too large. Split the protocol at a system boundary.");
  }
  let possible = BigInt(1), present = false;
  for (const s of scopes.values()) {
    const p = s.definition.protocol;
    if (!p) continue;
    present = true;
    if (!p.states.length) {
      if (p.initial || p.transitions.length) fail(s.name + " needs local states for its transitions.");
      continue;
    }
    if (regions.length >= 256) fail("Check up to 256 state machines together.");
    const byId = new Map(p.states.map((state, i) => [state.id, i]));
    if (byId.size !== p.states.length) fail(s.name + " repeats a state identifier.");
    if (!p.initial || !byId.has(p.initial)) fail(s.name + " needs an initial state.");
    const region: Region = { name: s.name, path: s.path, index: regions.length, initial: byId.get(p.initial)!, states: p.states, byId };
    regions.push(region);
    owners.set(s.path, region);
    possible *= BigInt(p.states.length);
    charge(p.states.length + p.transitions.length);
  }
  if (!present) return;

  const rotations=registerRotations(scopes,regions,owners,charge);
  for(const r of rotations) possible*=BigInt(regions[r.index].states.length);

  const counters=registerCounters(scopes,regions,owners,charge);
  for(const c of counters.values()) possible*=BigInt(c.values);

  function tests(path: string, clause?: Predicate[], allowMemory=false) {
    charge(clause?.length ?? 0);
    return (clause ?? []).map((item) => {
      const key = item.path ? join(path, item.path) : path;
      const r = owners.get(key) ?? fail("There is no state machine at " + reserve(key) + ".");
      if(r.counter && !allowMemory) fail("An event counter can only condition a block on a controlled event.");
      if(r.rotation && !allowMemory) fail("Service memory can only condition a block on a controlled event.");
      const state = r.byId.get(item.state) ?? fail(reserve(key) + " has no state called " + item.state + ".");
      return { region: r.index, state, not: !!item.not };
    });
  }

  const exposed = new Map<string, Action>();
  function build(s: Scope): Map<string, Action> {
    const path = s.path, p = s.definition.protocol;
    const region = owners.get(path);
    const local = new Map<string, Action>();
    for (const edge of p?.transitions ?? []) {
      const from = region!.byId.get(edge.from), to = region!.byId.get(edge.to);
      if (from === undefined || to === undefined) fail(s.name + " has an unknown state on " + edge.on + ".");
      if (region!.states[from].terminal) fail(s.name + " · " + edge.from + " is terminal and cannot leave.");
      let action = local.get(edge.on);
      if (!action) {
        const id = join(path, edge.on);
        action = { id, name: edge.name ?? edge.on, external: !!edge.external, when: [], blocks: [], origins: [id],
          moves: [{ region: region!.index, edges: new Map() }] };
        local.set(edge.on, action);
      }
      if (action.external !== !!edge.external) fail(action.id + " must have one control policy.");
      const branches = action.moves[0].edges;
      if (branches.has(from)) fail(action.id + " has two destinations from " + edge.from + ". Use distinct events.");
      branches.set(from, { to, when: tests(path, edge.when) });
    }
    // Only the immediate child's exported alphabet can be synchronized.
    const inputs = new Map(local);
    for (const [key, child] of s.children) {
      for (const [name, action] of build(child)) inputs.set(join(key, name), action);
    }
    const used = new Set<string>();
    for (const sync of p?.sync ?? []) {
      if (local.has(sync.id)) fail(s.name + " repeats the event " + sync.id + ".");
      const moves: Participant[] = [], when = tests(path, sync.when), blocks: Clause[] = [], origins: string[] = [];
      const aliases:string[]=[];
      const participants = new Set<number>();
      let external = false;
      for (const member of sync.members) {
        const action = inputs.get(member) ?? fail(s.name + " cannot synchronize " + member + ". Forward a child event first.");
        if (used.has(member)) fail(s.name + " synchronizes " + member + " more than once.");
        used.add(member);
        for (const move of action.moves) {
          if (participants.has(move.region)) fail(sync.name + " moves a state machine twice.");
          participants.add(move.region);
          moves.push(move);
        }
        external ||= action.external;
        charge(action.moves.length + action.when.length + action.blocks.length);
        when.push(...action.when);
        blocks.push(...action.blocks);
        origins.push(...action.origins);
        aliases.push(action.id,...action.members ?? []);
        exposed.delete(action.id);
      }
      local.set(sync.id, { id: join(path, sync.id), name: sync.name, moves, when, blocks, external, origins,
        members:aliases });
    }
    for (const key of used) local.delete(key);
    for (const action of local.values()) exposed.set(action.id, action);
    const counter=counters.get(path);
    if(counter) for(const event of counter.events) {
      if(!exposed.has(event)) fail("No observable event at "+event+".");
    }
    for (const block of p?.blocks ?? []) {
      const id = join(path, block.event);
      const action = exposed.get(id) ?? fail("No available event at " + id + ".");
      if (action.external) fail("An interlock cannot disable the external event " + id + ".");
      action.blocks.push(tests(path, block.when, true));
    }
    if (p?.rules.length) {
      const seen = new Set<string>();
      for (const item of p.rules) {
        if (rules.length >= 256) fail("Check up to 256 expanded state properties at once.");
        if (seen.has(item.id)) fail(s.name + " repeats the rule " + item.id + ".");
        if (item.after && item.kind !== "eventually") fail("Only response rules accept an after condition.");
        seen.add(item.id);
        rules.push({ path, id: join(path, item.id), name: item.name, kind: item.kind, when: tests(path, item.when),
          ...(item.after ? { after: tests(path, item.after) } : {}) });
      }
    }
    exports.set(path, [...local.keys()]);
    return local;
  }
  build(root);
  const actions = [...exposed.values()];
  if (actions.length > 2048) fail("Check up to 2048 distinct expanded events at once.");
  if (!regions.length) return;
  const initial=Uint8Array.from(regions.map(r=>r.initial));
  // Bind on the final atomic alphabet. Two selected child events
  // merged by an ancestor advance their common counter only once.
  for(const c of counters.values()) for(const a of actions) if(observes(c,a)) {
    (a.counters??=[]).push(c);
    charge(1);
  }
  if(rotations.length) bindRotations(rotations,regions,rules,scopes,actions,initial,charge,matches);
  return { regions, actions, exports, rules, initial, possible: possible.toString() };
}
