import { canonicalJson } from "@/domain/runs/version";
import { instanceOf } from "./hierarchy";
import { pathsOf, type Path } from "./paths";
import { inputsFor, invalid, type Task } from "./plan";
import type { Version } from "./records";

type Assembly = Pick<Version, "hierarchy" | "plan" | "pins">;

// Compiler IDs (part1_t2) depend on topological order. An instance path and
// local ID survive unrelated reordering at any number of enclosing levels.
export function addresses(v: Assembly) {
  const map = new Map<string, string>();
  for (const t of v.plan.tasks) {
    const local = instanceOf(v.hierarchy, t.id);
    map.set(t.id, local ? local.path + "." + local.task : t.id);
  }
  if (new Set(map.values()).size !== v.plan.tasks.length) invalid("The system has ambiguous task addresses.");
  return map;
}

const actor = (t: Task, v: Assembly) => ({ kind: t.kind, effect: t.effect, role: t.role, skills: [...t.skills].sort(),
  ...(t.toolkit?{toolkit:t.toolkit}:{}),
  ...(t.workflowId ? { workflow: t.workflowId, pin: v.pins[t.workflowId] } : {}) });
function contract(t: Task, names: Map<string, string>) {
  const key = (id: string) => names.get(id);
  const rule = t.rule && { ...t.rule, source: t.rule.source && key(t.rule.source) };
  return canonicalJson([t.title, t.instructions, t.doneWhen, t.measurement, ...(t.turn?[t.turn]:[]), t.routes, t.voteLimit, rule,
    t.when && [key(t.when.task), t.when.route], t.merge?.map(key).sort(),
    t.guard && { ...t.guard, source: t.guard.source && key(t.guard.source) },
    t.duties?.map(d => [key(d.group), d.side])]);
}
type Actor = ReturnType<typeof actor>;
type Access = { from: string; to: string; direct: boolean; count: number; witness: number; mask: number };
type Change = "added" | "removed" | "recipient" | "source" | "direct" | "indirect" | "conditions";
type Example = Path["decisions"];
export type Exposure = {
  change: Change; from: string; to: string; direct: boolean; paths: number;
  example: Example;
  participant?: { party: "from" | "to"; before: Actor; after: Actor };
  opens?: Example;
  closes?: Example;
};

/**
 * May-flow analysis across one selected system boundary. Start from each
 * complete feasible path independently, then take the union. Never combine
 * opposite branches into an apparent path. Waits are precedence only.
 * This covers explicit task results. A worker may summarize, discard or pass
 * them on. The project input is separately visible to all participants.
 */
export function reach(v: Assembly, path: string) {
  const names = addresses(v);
  const frame = v.hierarchy?.frames.find((f) => f.path === path);
  if (!frame) invalid("Select a component of this release.");
  const inside = (id: string) => Object.hasOwn(frame.members, id);
  const paths = pathsOf(v.plan);
  const edges = new Map<string, Access>();
  const contacts = new Map<string, { actor: string; performer: Actor; contract: string }>();
  const dependencies = new Map<string, string[]>(), routes = new Map<string, string>();
  for (const t of v.plan.tasks) {
    // Field rules read only their declared source (or the common input).
    dependencies.set(t.id, t.rule ? t.rule.source ? [t.rule.source] : [] : inputsFor(t));
    const name = names.get(t.id)!;
    const performer = actor(t, v);
    contacts.set(name, { actor: canonicalJson(performer), performer, contract: contract(t, names) });
    if (t.routes) routes.set(name, canonicalJson([...t.routes].sort()));
  }
  paths.forEach(({ skipped }, witness) => {
    const inactive = new Set(skipped);
    const via = new Map<string, Set<string>>();
    for (const t of v.plan.tasks) {
      if (inactive.has(t.id)) continue;
      const direct = dependencies.get(t.id)!;
      const inherited = new Set<string>();
      for (const input of direct) {
        if (inactive.has(input)) continue;
        inherited.add(input);
        for (const k of via.get(input)!) inherited.add(k);
      }
      // The final reviewer is a direct reader dependency of the guard.
      // On success the merge copies only the selected answer. The review
      // cannot propagate any further through that merge.
      if (t.guard && t.merge) {
        const selected = t.merge[0];
        via.set(t.id, new Set([selected, ...via.get(selected)!]));
      } else via.set(t.id, inherited);
      for (const source of inherited) {
        if (inside(source) === inside(t.id)) continue;
        const from = names.get(source)!, to = names.get(t.id)!;
        const key = from + ">" + to;
        const existing = edges.get(key);
        if (existing) { existing.count++; existing.mask |= 1 << witness; }
        else edges.set(key, { from, to, count: 1, direct: direct.includes(source), witness, mask: 1 << witness });
      }
    }
  });
  return { names, paths, edges, contacts, routes };
}

type Side = ReturnType<typeof reach>;
/** Two complete assignments can co-occur if they agree on every shared
 * decision with the same alternatives. Decisions missing on the other side
 * are free. This compares conditions conservatively, never probabilities.
 * Each plan has at most 32 reachable paths, including bit 31. */
function matchingPaths(a: Side, b: Side) {
  const common = new Set([...a.routes].filter(([name, labels]) => b.routes.get(name) === labels).map(([name]) => name));
  const assignments = b.paths.map(({ decisions }) => new Map(decisions.map((d) => [b.names.get(d.task)!, d.route])));
  return a.paths.map(({ decisions }) => assignments.reduce((mask, other, i) => {
    for (const d of decisions) {
      const name = a.names.get(d.task)!;
      if (common.has(name) && other.has(name) && other.get(name) !== d.route) return mask;
    }
    return mask | (1 << i);
  }, 0));
}

const example = (side: Side, index: number) => side.paths[index].decisions.map((d) =>
  ({ task: side.names.get(d.task)!, route: d.route }));

function differentCase(side: Side, matches: number[], row: Access, other: Access) {
  const index = matches.findIndex((mask, i) => (row.mask & (1 << i)) !== 0 && (mask & ~other.mask) !== 0);
  return index >= 0 ? example(side, index) : undefined;
}

export function compareReach(before: Assembly, after: Assembly, path: string) {
  const a = reach(before, path), b = reach(after, path);
  const oldToNew = matchingPaths(a, b), newToOld = matchingPaths(b, a);
  const changes: Exposure[] = [];
  const actorChanged = (name: string) => a.contacts.get(name)?.actor !== b.contacts.get(name)?.actor;
  for (const [key, row] of b.edges) {
    const prior = a.edges.get(key);
    const opens = prior && differentCase(b, newToOld, row, prior);
    const closes = prior && differentCase(a, oldToNew, prior, row);
    const party = prior && (actorChanged(row.to) ? "to" : actorChanged(row.from) ? "from" : undefined);
    const change = !prior ? "added" : prior.direct !== row.direct ? (row.direct ? "direct" : "indirect") :
      party ? (party === "to" ? "recipient" : "source") : opens || closes ? "conditions" : undefined;
    if (!change) continue;
    changes.push({ change, from: row.from, to: row.to, direct: row.direct, paths: row.count, example: example(b, row.witness),
      ...(party ? { participant: { party, before: a.contacts.get(row[party])!.performer, after: b.contacts.get(row[party])!.performer } } : {}),
      ...(opens ? { opens } : {}), ...(closes ? { closes } : {}) });
  }
  for (const [key, row] of a.edges) if (!b.edges.has(key)) changes.push({ change: "removed", from: row.from,
    to: row.to, direct: row.direct, paths: row.count, example: example(a, row.witness) });
  const count = (k: Change) => changes.filter((row) => row.change === k).length;
  const direct = (side: typeof a) => Array.from(side.edges.values()).filter((row) => row.direct).length;
  const modified = Array.from(b.contacts.keys()).filter((key) => a.contacts.has(key) &&
    (actorChanged(key) || a.contacts.get(key)!.contract !== b.contacts.get(key)!.contract));
  const total = { added: count("added"), removed: count("removed"), recipient: count("recipient"),
    source: count("source"), direct: count("direct"), indirect: count("indirect"),
    opens: changes.filter((row) => row.opens).length, closes: changes.filter((row) => row.closes).length };
  return {
    before: { pairs: a.edges.size, direct: direct(a), paths: a.paths.length, participants: a.contacts.size },
    after: { pairs: b.edges.size, direct: direct(b), paths: b.paths.length, participants: b.contacts.size },
    total, modified, changes
  };
}
