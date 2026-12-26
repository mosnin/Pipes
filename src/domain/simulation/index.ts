import type { Node, Pipe, Port, SimulationRun, System } from "@/domain/pipes_schema_v1/schema";
import { graphOf, traceLimit, type Walk } from "./paths";

type SimulationInput = Record<string, unknown>;
export type Trace = SimulationRun & { pipeIds: string[]; reason?: string };

/**
 * Structural route preview. Does not run tools, read workflow input values as code,
 * or make decisions on behalf of people. Every reported edge must have been traversed.
 */
export function traceRoute(id: string, graph: ReturnType<typeof graphOf>, input: SimulationInput, walk?: Walk): Trace {
  const startedAt = new Date().toISOString();
  const steps: SimulationRun["steps"] = [];
  const pipeIds: string[] = [];
  const loops = new Map<string, number>();
  const end = (status: Trace["status"], reason?: string): Trace => ({
    id: "sim_" + id, systemId: id, startedAt, endedAt: new Date().toISOString(),
    status, input, steps, pipeIds, ...(reason ? { reason } : {})
  });
  if (!graph.entry) return end("halted", "There is no starting step.");
  let current = graph.entry;
  for (let i = 0; i <= traceLimit; i++) {
    const step = graph.byId.get(current);
    if (!step) return end("error", "A pipe points to a missing step.");
    steps.push({ step: i + 1, nodeId: step.id, summary: step.type + " · " + step.title });
    const choices = graph.outgoing.get(current)!;
    if (!choices.length) {
      if (graph.broken.has(current)) return end("error", "A pipe points to a missing step.");
      if (walk && i < walk.pipes.length) return end("halted", "The selected route changed.");
      return end("success");
    }
    if (i === traceLimit) return end("halted", "Trace limit reached before an end step.");
    if (walk && i >= walk.pipes.length) {
      return end("halted", walk.stop === "cycle" ? "This branch enters a cycle with no exit." : "Trace ended before an end step.");
    }
    if (!walk && step.type === "Loop") {
      const count = (loops.get(current) ?? 0) + 1;
      loops.set(current, count);
      if (count > 2) return end("halted", "Loop preview limit reached. Check the exit route.");
    }
    const secondary = ["Decision", "Condition", "Router"].includes(step.type) && input.decision === "secondary";
    const edge = walk ? choices.find((edge) => edge.id === walk.pipes[i]) : choices[secondary ? 1 : 0];
    if (!edge) return end("halted", "The selected branch is missing.");
    pipeIds.push(edge.id);
    current = edge.toNodeId;
  }
  return end("halted", "Trace limit reached.");
}

export function simulateSystem(system: System, nodes: Node[], ports: Port[], pipes: Pipe[], input: SimulationInput, walk?: Walk) {
  return traceRoute(system.id, graphOf(nodes.filter((n) => n.systemId === system.id),
    pipes.filter((p) => p.systemId === system.id), ports), input, walk);
}
