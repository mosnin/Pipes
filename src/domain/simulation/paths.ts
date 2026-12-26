import { findStartNode } from "@/domain/runs/engine";
import type { SnapshotNode, SnapshotPipe } from "@/domain/runs/types";

export type Link = { id: string; fromNodeId?: string; toNodeId?: string; fromPortId?: string; toPortId?: string };
type Point = SnapshotNode & { portIds?: string[] };
export const traceLimit = 256;

export function graphOf(nodes: Point[], pipes: Link[], ports: { id: string; nodeId: string }[] = []) {
  const steps = nodes.filter(({ type }) => type !== "Annotation" && type !== "Reference");
  const byId = new Map(steps.map((node) => [node.id, node]));
  const owners = new Map(nodes.flatMap((node) => (node.portIds ?? []).map((id) => [id, node.id] as const)));
  for (const port of ports) owners.set(port.id, port.nodeId);
  const outgoing = new Map(steps.map((node) => [node.id, [] as SnapshotPipe[]]));
  const incoming = new Map(steps.map((node) => [node.id, [] as SnapshotPipe[]]));
  const edges: SnapshotPipe[] = [];
  const invalid: string[] = [];
  const broken = new Set<string>();
  const ids = new Set(nodes.map(({ id }) => id));
  for (const pipe of pipes) {
    const fromNodeId = pipe.fromNodeId ?? owners.get(pipe.fromPortId ?? "");
    const toNodeId = pipe.toNodeId ?? owners.get(pipe.toPortId ?? "");
    if (!fromNodeId || !toNodeId || !ids.has(fromNodeId) || !ids.has(toNodeId)) {
      invalid.push(pipe.id);
      if (fromNodeId && byId.has(fromNodeId)) broken.add(fromNodeId);
      continue;
    }
    if (!byId.has(fromNodeId) || !byId.has(toNodeId)) continue;
    const edge = { id: pipe.id, fromNodeId, toNodeId };
    edges.push(edge);
    outgoing.get(fromNodeId)!.push(edge);
    incoming.get(toNodeId)!.push(edge);
  }
  const entry = steps.length ? findStartNode({ nodes: steps, pipes: edges, routes: {}, steps: {} }) : null;
  return { steps, edges, entry, byId, outgoing, incoming, invalid, broken };
}
type Graph = ReturnType<typeof graphOf>;

/** The first edge that reaches each step. Reversing the graph gives one shortest way out. */
export function breadth(graph: Graph, seeds: string[], reverse = false, skipApprovals = false) {
  const queue = [...seeds];
  const seen = new Map<string, SnapshotPipe | null>(seeds.map((id) => [id, null]));
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    if (skipApprovals && graph.byId.get(node)?.type === "HumanApproval") continue;
    const next = (reverse ? graph.incoming : graph.outgoing).get(node)!;
    for (const edge of next) {
      const target = reverse ? edge.fromNodeId : edge.toNodeId;
      if (seen.has(target)) continue;
      queue.push(target);
      seen.set(target, edge);
    }
  }
  return seen;
}

/** Iterative strongly connected components. Large imports must not exhaust the JS call stack. */
export function loopGroups(graph: Graph, reachable: Set<string>, finish: Map<string, SnapshotPipe | null>) {
  const seen = new Set<string>();
  const order: string[] = [];
  for (const id of reachable) {
    if (seen.has(id)) continue;
    const stack = [{ id, index: 0 }];
    seen.add(id);
    while (stack.length) {
      const current = stack[stack.length - 1];
      const edges = graph.outgoing.get(current.id)!;
      if (current.index >= edges.length) { order.push(current.id); stack.pop(); continue; }
      const next = edges[current.index++].toNodeId;
      if (!seen.has(next)) { seen.add(next); stack.push({ id: next, index: 0 }); }
    }
  }
  const loops: { nodes: string[]; canExit: boolean }[] = [];
  seen.clear();
  for (const id of order.reverse()) {
    if (seen.has(id)) continue;
    const group = [id];
    seen.add(id);
    for (let i = 0; i < group.length; i++) {
      for (const edge of graph.incoming.get(group[i])!) {
        const source = edge.fromNodeId;
        if (seen.has(source) || !reachable.has(source)) continue;
        seen.add(source);
        group.push(source);
      }
    }
    if (group.length > 1 || graph.outgoing.get(id)!.some((e) => e.toNodeId === id)) loops.push({ nodes: group, canExit: finish.has(id) });
  }
  return loops;
}

export type Walk = { through: string; nodes: string[]; pipes: string[]; stop: "end" | "cycle" | "limit" | "broken" };

/** A structural example through an edge, without evaluating predicates or approving actions. */
function walk(graph: Graph, edge: SnapshotPipe, before: Map<string, SnapshotPipe | null>, after: Map<string, SnapshotPipe | null>): Walk | null {
  const path = [edge];
  let prefix = before.get(edge.fromNodeId);
  while (prefix && path.length < traceLimit) {
    path.push(prefix);
    prefix = before.get(prefix.fromNodeId);
  }
  if (prefix) return null;
  path.reverse();
  const nodes = [path[0].fromNodeId, ...path.map((e) => e.toNodeId)];
  const pipes = path.map((e) => e.id);
  const visited = new Set<string>();
  let at = edge.toNodeId;
  let stop: Walk["stop"] = "end";
  for (;;) {
    const next = after.get(at) ?? graph.outgoing.get(at)![0];
    if (!next) { if (graph.broken.has(at)) stop = "broken"; break; }
    if (visited.has(at)) { stop = "cycle"; break; }
    if (pipes.length >= traceLimit) { stop = "limit"; break; }
    visited.add(at);
    at = next.toNodeId;
    nodes.push(at);
    pipes.push(next.id);
  }
  return { through: edge.id, nodes, pipes, stop };
}

export type PathReview = ReturnType<typeof inspectPaths>;
/**
 * Reachability and exit checks cover the full finite graph. Only the examples are
 * bounded. Each follows one possible sequence of pipes, not all combinations.
 */
export function inspectPaths(nodes: Point[], pipes: Link[], focus?: string, limit = 16) {
  const graph = graphOf(nodes, pipes);
  const { steps, entry, outgoing, edges, invalid } = graph;
  const before = breadth(graph, entry ? [entry] : []);
  const reachable = new Set(before.keys());
  const ends = [...reachable].filter((id) => !outgoing.get(id)!.length && !graph.broken.has(id));
  const after = breadth(graph, ends, true);
  const unreviewed = breadth(graph, entry ? [entry] : [], false, true);
  const exposed = steps.filter((n) => ["Action", "ExternalApi"].includes(n.type) && unreviewed.has(n.id)).map((n) => n.id);
  const unreachable = steps.filter((node) => !reachable.has(node.id)).map((node) => node.id);
  const trapped = [...reachable].filter((id) => !after.has(id));
  const loops = loopGroups(graph, reachable, after);
  const candidates = edges.filter((e) => reachable.has(e.fromNodeId));
  const covered = new Set<string>();
  const examples: Walk[] = [];
  const requested = candidates.find((edge) => edge.id === focus);
  const bound = Math.max(1, Math.min(32, Math.floor(limit) || 1));
  // A bounded prefix and suffix per uncovered pipe avoids enumerating exponentially many paths.
  for (const edge of requested ? [requested, ...candidates] : candidates) {
    if (covered.has(edge.id)) continue;
    if (examples.length >= bound) break;
    const trace = walk(graph, edge, before, after);
    if (!trace) continue;
    examples.push(trace);
    trace.pipes.forEach((id) => covered.add(id));
  }
  const missing = candidates.filter((e) => !covered.has(e.id)).map((e) => e.id);
  return { entry, ends, steps: steps.length, reachable: reachable.size, pipes: edges.length, available: candidates.length,
    covered: covered.size, examples, missing, unreachable, invalid, trapped, loops, exposed };
}

/** Cap the machine view independently of the analysis. Never include names, work inputs or outputs. */
export function describePaths(review: PathReview, pipe?: string) {
  const short = (ids: string[]) => ({ count: ids.length, ids: ids.slice(0, 12) });
  const example = pipe && review.examples.find((r) => r.through === pipe);
  return {
    entry: review.entry, steps: review.steps, reachable: review.reachable, ends: short(review.ends),
    pipes: review.pipes, available: review.available, covered: review.covered, missing: short(review.missing),
    unreachable: short(review.unreachable), invalid: short(review.invalid), noExit: short(review.trapped),
    cycles: review.loops.length, actionWithoutApproval: short(review.exposed),
    ...(pipe ? { example: example || null } : { through: review.examples.map((e) => e.through) }),
    interpretation: "Structural paths only. Conditions, permissions, side effects and execution outcomes are untested."
  };
}
