import type { Overview } from "./overview";

export type WorkKind = "workflow" | "system" | "project" | "run" | "evaluation" | "benchmark" | "loop";
export type WorkObject = { key: string; kind: WorkKind; ref: string; title: string; href: string; state?: string };
export type WorkLink = { from: string; to: string; relation: "uses" | "derived from" | "launches" | "evaluates" | "executes" | "pursues" | "child of" | "compares" | "tests" };
export type WorkGraph = { nodes: WorkObject[]; links: WorkLink[] };

/** A projection of records the caller can already see. References outside this window are omitted. */
export function workGraph(data: Overview): WorkGraph {
  const nodes: WorkObject[] = [];
  const links: WorkLink[] = [];
  const add = (kind: WorkKind, ref: string, title: string, href: string, state?: string) => {
    const key = kind + ":" + ref;
    nodes.push({ key, kind, ref, title, href, state });
    return key;
  };
  const names = new Map(data.versions.map((v) => [v.id, v.name]));
  for (const v of data.versions) {
    const from = add("system", v.id, v.name, "/systems?version=" + v.id, v.state);
    if (v.parent) links.push({ from, to: "system:" + v.parent, relation: "derived from" });
    for (const source of v.sources ?? []) links.push({ from, to: "system:" + source, relation: "uses" });
    for (const id of Object.keys(v.pins)) links.push({ from, to: "workflow:" + id, relation: "uses" });
  }
  for (const p of data.projects) {
    const to = add("project", p.id, p.name, "/projects/" + p.id, p.state);
    links.push({ from: "system:" + p.version, to, relation: "launches" });
    if (p.trial) links.push({ from: "benchmark:" + p.trial.benchmark, to, relation: "tests" });
  }
  for (const w of data.workflows.slice(0, data.window)) add("workflow", w.id, w.name, "/systems/" + encodeURIComponent(w.id));
  for (const r of data.runs) {
    const from = add("run", r.id, r.systemName, "/runs/" + encodeURIComponent(r.id), r.status);
    links.push({ from, to: "workflow:" + r.systemId, relation: "executes" });
    if (r.projectId) links.push({ from, to: "project:" + r.projectId, relation: "child of" });
  }
  for (const e of data.reports) {
    const from = add("evaluation", e.id, names.get(e.version) ?? "Simulation", "/evaluations?report=" + e.id, e.verdict);
    links.push({ from, to: "system:" + e.version, relation: "evaluates" });
  }
  for (const suite of data.benchmarks ?? []) {
    const from = add("benchmark", suite.id, suite.name, "/evaluations?benchmark=" + suite.id);
    links.push({ from, to: "system:" + suite.version, relation: "evaluates" });
    if (suite.baseline) links.push({ from, to: "system:" + suite.baseline, relation: "compares" });
  }
  for (const l of data.loops) {
    const from = add("loop", l.id, l.name, "/loops/" + encodeURIComponent(l.id), l.state);
    links.push({ from, to: "workflow:" + l.systemId, relation: "pursues" });
  }
  const visible = new Set(nodes.map((n) => n.key));
  return { nodes, links: links.filter((edge) => visible.has(edge.from) && visible.has(edge.to)) };
}

/** Bounded traversal for agents. Limit before serializing, including highly connected systems. */
export function neighborhood(graph: WorkGraph, focus: string, depth: 1 | 2 = 1, limit = 20) {
  const byKey = new Map(graph.nodes.map((n) => [n.key, n]));
  if (!byKey.has(focus)) return null;
  const found = new Set([focus]);
  let more = false;
  let frontier = new Set([focus]);
  for (let step = 0; step < depth; step++) {
    const next = new Set<string>();
    for (const link of graph.links) {
      const id = frontier.has(link.from) ? link.to : frontier.has(link.to) ? link.from : null;
      if (!id || found.has(id) || !byKey.has(id)) continue;
      if (found.size >= limit) { more = true; continue; }
      found.add(id);
      next.add(id);
    }
    frontier = next;
  }
  const edges = graph.links.filter((l) => found.has(l.from) && found.has(l.to));
  return { nodes: [...found].map((key) => byKey.get(key)!), links: edges.slice(0, limit * 3), more: more || edges.length > limit * 3 };
}
