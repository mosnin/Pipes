import type { Pipe, Port, ValidationIssue, ValidationReport } from "@/domain/pipes_schema_v1/schema";
import { breadth, graphOf, loopGroups } from "@/domain/simulation/paths";
import type { SnapshotNode } from "@/domain/runs/types";

export type ValidationSeverity = "info" | "warning" | "error";
type Step = SnapshotNode & { portIds: string[] };
type Scoped = Step & { systemId: string };
const start = new Set(["Input", "Trigger", "Schedule"]);
const end = new Set(["Output", "Monitor"]);
const note = new Set(["Annotation", "Reference"]);

/** Repository bundles store ordered port IDs. Imported documents with explicit contracts use validateSystem instead. */
export function portsForSteps(nodes: Step[]): Port[] {
  return nodes.flatMap((node) => node.portIds.map((id, i): Port => {
    const output = id.endsWith("_out") || (!id.endsWith("_in") && (i !== 0 || (node.portIds.length === 1 && start.has(node.type))));
    const key = output ? "out" : "in";
    return { id, nodeId: node.id, label: key, key, direction: output ? "output" : "input", required: false, dataType: "any" };
  }));
}

export function validateGraph(systemId: string, nodes: Step[], pipes: Pipe[]) {
  return validateSystem({ id: systemId }, nodes.map((n) => ({ ...n, systemId })), portsForSteps(nodes), pipes);
}

/** Validate the authored port contract. Reachability from the runtime's chosen entry is also available via inspectPaths. */
export function validateSystem(system: { id: string }, nodes: Scoped[], ports: Port[], pipes: Pipe[]): ValidationReport {
  const systemId = system.id;
  const issues: ValidationIssue[] = [];
  function add(severity: ValidationSeverity, code: string, message: string, subject: { nodeId?: string; pipeId?: string }) {
    issues.push({ id: [systemId, code, subject.nodeId ?? subject.pipeId].join("_"), systemId, severity, code, message, ...subject });
  }
  const all = nodes.filter((node) => node.systemId === systemId);
  const steps = all.filter((node) => !note.has(node.type));
  const byNode = new Map(all.map((n) => [n.id, [] as Port[]]));
  const byPort = new Map<string, Port>();
  for (const port of ports) {
    if (!byNode.has(port.nodeId)) continue;
    byNode.get(port.nodeId)!.push(port);
    byPort.set(port.id, port);
  }
  const linked = new Set<string>();
  const edges = [];
  for (const pipe of pipes) {
    if (pipe.systemId !== systemId) continue;
    const from = byPort.get(pipe.fromPortId);
    const to = byPort.get(pipe.toPortId);
    const item = { pipeId: pipe.id };
    if (!from || !to) {
      add("error", "missing_endpoint", "This pipe has a missing port.", item);
      continue;
    }
    linked.add(from.nodeId);
    linked.add(to.nodeId);
    edges.push({ id: pipe.id, fromNodeId: from.nodeId, toNodeId: to.nodeId });
    if (from.direction !== "output" || to.direction !== "input") {
      add("error", "incompatible_port_direction", "Pipe direction must connect output to input.", item);
    }
    if (from.dataType !== "any" && to.dataType !== "any" && from.dataType !== to.dataType) {
      add("error", "incompatible_port_types", `Pipe ${pipe.id} connects incompatible data types (${from.dataType} → ${to.dataType}).`, item);
    }
  }
  const graph = graphOf(all, edges);
  const roots = steps.filter((n) => start.has(n.type)).map((n) => n.id);
  const seen = breadth(graph, roots.length || !graph.entry ? roots : [graph.entry]);
  for (const node of steps) {
    const list = byNode.get(node.id)!;
    const item = { nodeId: node.id };
    if (!start.has(node.type) && !list.some((p) => p.direction === "input")) {
      add("warning", "missing_required_inputs", node.title + " has no input ports.", item);
    }
    if (!end.has(node.type) && !list.some((p) => p.direction === "output")) {
      add("warning", "missing_outputs", node.title + " has no output ports.", item);
    }
    if (!linked.has(node.id)) add("warning", "orphan_node", node.title + " is not connected.", item);
    if (!seen.has(node.id)) add("warning", "unreachable_node", node.title + " is unreachable from a starting step.", item);
    if (node.type === "Subsystem" && !list.some((p) => p.required)) {
      add("warning", "incomplete_subsystem_interface", node.title + " is missing required interface ports.", item);
    }
  }
  // Remove explicit Loop boundaries. Any remaining cycle can bypass the loop policy.
  const plain = steps.filter((node) => node.type !== "Loop");
  const unbounded = graphOf(plain, edges);
  for (const group of loopGroups(unbounded, new Set(unbounded.byId.keys()), new Map())) {
    add("error", "invalid_cycle", "Cycle detected outside loop node boundaries.", { nodeId: group.nodes[0] });
  }
  return {
    id: "report_" + systemId, systemId, generatedAt: new Date().toISOString(), issues,
    isValid: issues.every((item) => item.severity !== "error")
  };
}
