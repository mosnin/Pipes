import type { Overview } from "./overview";

import type { Exposure } from "@/domain/studio/ledger";
import type { StudyInfo } from "@/domain/studio/release";

export type WorkKind = "assembly" | "experiment" | "workflow" | "system" | "project" | "run" | "evaluation" | "benchmark" | "loop";
export type WorkObject = { key: string; kind: WorkKind; ref: string; title: string; href: string; state?: string; evidence?: Exposure; study?:StudyInfo };
export type WorkLink = { from: string; to: string; relation: "uses" | "derived from" | "launches" | "evaluates" | "executes" | "pursues" | "child of" | "compares" | "tests" | "selects" | "reviews" };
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
    if (v.placement) links.push({ from, to: "assembly:" + v.placement.source, relation: "reviews" });
    if (v.turns) links.push({from,to:"assembly:"+v.turns.source,relation:"uses"},{from,to:"experiment:"+v.turns.study,relation:"uses"});
    if (v.measuring) links.push({from,to:"assembly:"+v.measuring.source,relation:"uses"});
    if (v.measuring?.study) links.push({from,to:"experiment:"+v.measuring.study,relation:"uses"});
    if (v.reviewing) links.push({ from, to: "experiment:" + v.reviewing.id, relation: "reviews" });
    const decision = v.cutoff ?? v.threshold ?? v.voting;
    if (decision) links.push({ from: "benchmark:" + decision.benchmark, to: from, relation: "selects" });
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
    if (suite.retestOf) links.push({ from, to:"benchmark:" + suite.retestOf, relation:"reviews" });
    links.push({ from, to: "system:" + suite.version, relation: "evaluates" });
    if (suite.baseline) links.push({ from, to: "system:" + suite.baseline, relation: "compares" });
  }
  for (const l of data.loops) {
    const from = add("loop", l.id, l.name, "/loops/" + encodeURIComponent(l.id), l.state);
    links.push({ from, to: "workflow:" + l.systemId, relation: "pursues" });
  }
  const namesByRelease=new Map(data.studio?.assemblies.map(m=>[m.id,m.name])??[]);
  for (const v of data.studio?.assemblies??[]) {
    const from=add("assembly",v.id,v.name,"/studio?id="+v.id,"saved");
    if(v.evidence) nodes[nodes.length-1].evidence=v.evidence;
    for(const source of new Set([v.parent,v.merge?.left,v.merge?.right]))
      if(source&&source!==v.id)links.push({from,to:"assembly:"+source,relation:"derived from"});
  }
  for (const s of data.studio?.experiments??[]) {
    const from=add("experiment",s.id,(namesByRelease.get(s.release)??"Simulation")+(s.exercise?" · "+s.exercise:""),
      "/studio?study="+s.id,s.confirmed?"confirmed":s.safe?"unconfirmed":"unresolved");
    nodes[nodes.length-1].study=s;
    links.push({from,to:"assembly:"+s.release,relation:"evaluates"});
    if(s.choice && s.choice!==s.release) links.push({from,to:"assembly:"+s.choice,relation:"selects"});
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
