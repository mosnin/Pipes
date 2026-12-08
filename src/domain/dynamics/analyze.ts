import { agentSummaries } from "./agents";
import { compile } from "./compile";
import { inferPolarities, loopDominance, type Dominance } from "./dominance";
import { findLoops, type LoopReport } from "./loops";
import { classifyBehaviour, type BehaviourMode } from "./modes";
import { simulate, type SimulateOptions, type SimulationResult } from "./simulate";
import type { Problem, SystemGraph } from "./types";

/**
 * Everything Pipes can say about a model, in one pure call: the problems, the
 * loops, the model boundary, the agents, and (when it runs) the run, each
 * variable's behaviour mode and which loop dominates when.
 */

export type BoundaryChart = {
  endogenous: string[];
  exogenous: string[];
  /** Sources and sinks: where the model assumes unlimited supply or room. */
  boundary: string[];
};

export function boundaryChart(graph: SystemGraph, loops: LoopReport): BoundaryChart {
  const { flat } = compile(graph);
  const onLoop = new Set(loops.loops.flatMap((l) => l.nodes));
  const endogenous: string[] = [];
  const exogenous: string[] = [];
  const boundary: string[] = [];
  for (const n of flat.nodes) {
    if (n.kind === "cloud") boundary.push(n.id);
    else if (n.kind === "system") continue;
    else (onLoop.has(n.id) ? endogenous : exogenous).push(n.id);
  }
  return { endogenous, exogenous, boundary };
}

export type Analysis = {
  ok: boolean;
  problems: Problem[];
  loops: LoopReport;
  boundary: BoundaryChart;
  agents: ReturnType<typeof agentSummaries>;
};

export type RunAnalysis = Analysis & {
  run: SimulationResult;
  modes: Record<string, BehaviourMode>;
  dominance: Dominance;
};

export function analyzeModel(graph: SystemGraph): Analysis {
  const { problems, compiled } = compile(graph);
  const loops = findLoops(graph);
  for (const l of loops.loops) if (l.polarity === "?") problems.push({ code: "loop_polarity_unknown", severity: "warning", message: `Loop ${l.label} has a link with no polarity; run the model to infer it, or mark the link + or -.` });
  return { ok: Boolean(compiled), problems, loops, boundary: boundaryChart(graph, loops), agents: agentSummaries(graph) };
}

export function runModel(graph: SystemGraph, options: SimulateOptions = {}): RunAnalysis {
  const run = simulate(graph, options);
  if (!run.ok && run.status === "refused") {
    const base = analyzeModel(graph);
    return { ...base, ok: false, run, modes: {}, dominance: { windows: [], phases: [] } };
  }
  const inferred = inferPolarities(graph, run);
  const loops = findLoops(graph, inferred);
  // A drawn polarity the run contradicts is worth saying.
  const problems = [...run.problems];
  const { flat } = compile(graph);
  const drawn = new Map(flat.edges.map((e) => [e.id, e]));
  const runInferred = inferPolarities({ ...graph, nodes: graph.nodes, edges: graph.edges.map((e) => ({ ...e, polarity: undefined })) }, run);
  for (const [id, p] of Object.entries(runInferred)) {
    const e = drawn.get(id);
    if (e?.polarity && e.polarity !== "?" && e.polarity !== p) problems.push({ code: "polarity_disagrees", severity: "warning", edgeId: id, message: `The link is marked ${e.polarity}, but in this run its effect was ${p}. Check the equation or the mark.` });
  }
  const modes: Record<string, BehaviourMode> = {};
  for (const [id, values] of Object.entries(run.series)) modes[id] = classifyBehaviour(values);
  return { ok: run.ok, problems, loops, boundary: boundaryChart(graph, loops), agents: agentSummaries(graph), run, modes, dominance: loopDominance(graph, run, loops.loops) };
}
