import type { Assembly } from "../assemble";
import { fail, join, unprefix, within, type Predicate } from "../format";
import type { Report, Side } from "./model";

// A parent can see more than forwarded events. For instance, it may check a
// grandchild's state directly before allowing a command. Each such predicate
// must have a definite, identical value throughout both closed observations.
// Ambiguous predicates require a manual review even if some choices agree.
export function checkReads(source: Assembly, report: Report) {
  const root = report.request.reference;
  const reads = new Map<string, { owner: string; path: string; state: string; use: string }>();
  function add(path: string, state: string, owner: string, use: string) {
    if (!within(path,root)) return;
    reads.set(path + ":" + state, { owner, path, state, use });
  }
  for (const { path, definition } of source.scopes.values()) {
    if (path === root || !within(root, path)) continue;
    const p = definition.protocol;
    if (!p) continue;
    const guard = (items: Predicate[] | undefined, use: string) => {
      for (const item of items ?? []) add(item.path ? join(path,item.path) : path,item.state,path,use);
    };
    for (const edge of p.transitions) guard(edge.when,edge.on);
    for (const sync of p.sync) guard(sync.when,sync.id);
    for (const block of p.blocks) guard(block.when,block.event);
    for (const rule of p.rules) {
      guard(rule.when,rule.id);
      guard(rule.after,rule.id);
    }
  }
  for (const test of source.book.scenarios ?? []) {
    for (const { machine, state } of test.couplings) add(machine,state,"",test.name);
  }
  let work = 0;
  const lookup = (side: Side, path: string, state: string) => {
    const region = side.graph.network.regions.find((s) => s.path === unprefix(path,root));
    if (!region || !region.byId.has(state)) return fail("Keep the observed state " + path + "." + state + ".");
    const test = region.byId.get(state)!;
    return (n: number) => side.graph.nodes[n].state[region.index] === test;
  };
  for (const { path, state, use, owner } of reads.values()) {
    const left = lookup(report.before,path,state);
    const right = lookup(report.after,path,state);
    for (const pair of report.result.pairs) {
      work += pair.before.states.length + pair.after.states.length;
      if (work > 1000000) fail("Too many cross-boundary state readings. Check a smaller installation.");
      const value = left(pair.before.states[0]);
      if (pair.before.states.some((i) => left(i) !== value) || pair.after.states.some((i) => right(i) !== value)) {
        fail("Check " + use + " at " + (owner || "the full system") + ". The state test " + path + "." + state +
          " can vary within one public observation.");
      }
    }
  }
  return reads.size;
}
