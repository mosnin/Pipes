import { analyzeModel, runModel } from "./analyze";
import { compile } from "./compile";
import { MODE_LABEL, MODE_TERM } from "./modes";
import type { SimulateOptions } from "./simulate";
import type { Problem, SystemGraph } from "./types";

/**
 * What the API, MCP tools and the run view hand back: analysis shaped for a
 * reader, with long series thinned to at most `points` samples. Pure.
 */

const named = (graph: SystemGraph) => {
  const { flat } = compile(graph);
  const names = new Map(flat.nodes.map((n) => [n.id, n.name]));
  return (id: string) => names.get(id) ?? id;
};

const split = (problems: Problem[]) => ({ errors: problems.filter((p) => p.severity === "error"), warnings: problems.filter((p) => p.severity === "warning") });

export function checkReport(graph: SystemGraph) {
  const a = analyzeModel(graph);
  const name = named(graph);
  return {
    ok: a.ok,
    ...split(a.problems),
    loops: a.loops.loops.map((l) => ({ id: l.id, label: l.label, polarity: l.polarity, nodes: l.nodes, names: l.nodes.map(name), links: l.links, hasDelay: l.hasDelay })),
    loopsTruncated: a.loops.truncated,
    boundary: a.boundary,
    agents: a.agents
  };
}

function thin(times: number[], points: number): number[] {
  if (times.length <= points) return times.map((_, i) => i);
  const step = (times.length - 1) / (points - 1);
  return Array.from({ length: points }, (_, i) => Math.round(i * step));
}

export function runReport(graph: SystemGraph, options: SimulateOptions = {}, points = 200) {
  const r = runModel(graph, options);
  const name = named(graph);
  const keep = thin(r.run.times, Math.max(10, Math.min(points, 2000)));
  const pick = (values: number[]) => keep.map((i) => +values[i].toPrecision(8));
  const loops = r.loops.loops.map((l) => ({ id: l.id, label: l.label, polarity: l.polarity, nodes: l.nodes, names: l.nodes.map(name), links: l.links, hasDelay: l.hasDelay }));
  return {
    ok: r.ok,
    status: r.run.status,
    ...split(r.problems),
    method: r.run.method,
    dt: r.run.dt,
    timeUnit: compile(graph).flat.time.unit,
    times: pick(r.run.times),
    series: Object.fromEntries(Object.entries(r.run.series).map(([id, v]) => [id, pick(v)])),
    modes: Object.fromEntries(Object.entries(r.modes).map(([id, mode]) => [id, { mode, label: MODE_LABEL[mode], term: MODE_TERM[mode] }])),
    loops,
    dominance: r.dominance,
    boundary: r.boundary,
    agents: r.agents
  };
}

export type RunReport = ReturnType<typeof runReport>;
export type CheckReport = ReturnType<typeof checkReport>;

/** A plain account of a model and, when it runs, its behaviour. Every claim is computed. */
export function explainModel(graph: SystemGraph, options: SimulateOptions = {}): { text: string; terms: string[] } {
  const r = runReport(graph, options);
  const { flat } = compile(graph);
  const count = (kind: string) => flat.nodes.filter((n) => n.kind === kind).length;
  const lines: string[] = [];
  const terms = new Set<string>(["stock", "flow", "feedback-loop"]);
  lines.push(`The model has ${count("stock")} stocks, ${count("flow")} flows, ${count("auxiliary")} auxiliaries, ${count("constant")} constants and ${count("agent")} agents.`);
  if (r.loops.length) {
    terms.add("reinforcing-loop").add("balancing-loop");
    lines.push(`It has ${r.loops.length} feedback loop${r.loops.length === 1 ? "" : "s"}:`);
    for (const l of r.loops.slice(0, 12)) lines.push(`- ${l.label} (${l.polarity === "R" ? "reinforcing" : l.polarity === "B" ? "balancing" : "polarity unknown"}${l.hasDelay ? ", with a delay" : ""}): ${l.names.join(" to ")}, back to ${l.names[0]}.`);
  } else lines.push("It has no feedback loops, so all of its behaviour is driven from outside it.");
  if (r.errors.length) {
    lines.push(`It does not run yet: ${r.errors.map((e) => e.message).join(" ")}`);
    return { text: lines.join("\n"), terms: [...terms] };
  }
  const stocks = flat.nodes.filter((n) => n.kind === "stock").slice(0, 8);
  for (const s of stocks) {
    const m = r.modes[s.id];
    const v = r.series[s.id];
    if (!m || !v) continue;
    terms.add(m.term);
    lines.push(`${s.name} goes from ${+v[0].toPrecision(4)} to ${+v[v.length - 1].toPrecision(4)} ${s.kind === "stock" && s.unit ? s.unit : ""}: ${m.label.toLowerCase()}.`);
  }
  if (r.dominance.phases.length) {
    terms.add("loop-dominance");
    if (r.dominance.phases.length > 1) terms.add("shift-in-dominance");
    lines.push(`Dominance: ${r.dominance.phases.map((p) => `${p.label} from ${p.start} to ${p.end} ${r.timeUnit}`).join(", then ")}.`);
  }
  for (const a of r.agents) lines.push(`${a.name} decides ${a.sets.map((s) => s.name).join(" and ")} from ${a.reads.length ? a.reads.map((x) => `${x.name}${x.delayed ? " (late)" : ""}`).join(", ") : "nothing"}, and sees nothing else.`);
  if (r.agents.length) terms.add("bounded-rationality");
  return { text: lines.map((l) => l.replace(/\s+/g, " ").replace(" :", ":").trim()).join("\n"), terms: [...terms] };
}
