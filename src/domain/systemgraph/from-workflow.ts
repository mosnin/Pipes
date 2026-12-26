import { RequestIssue } from "@/domain/request-issue";
import type { PortType } from "./ports";
import type { SgSource, SgTap, SgNode } from "./recursion";
import type { SystemGraphContent } from "./version";

type Workflow = {
  system: { name: string };
  nodes: { id: string; title: string; portIds: string[] }[];
  pipes: { fromNodeId?: string; toNodeId?: string; fromPortId: string; toPortId: string }[];
};

const port = (name: string): PortType => ({ name, kind: "information", unit: {}, schema: { type: "event", eventType: "workflow.step" } });

/**
 * A structural starting point, independent of workflow execution. Keep each join
 * input separate. A leaf exports its result. A source (including an isolated
 * subsystem) has an explicit external input. Never guess an unknown endpoint.
 */
export function fromWorkflow(input: Workflow): SystemGraphContent {
  if (!input.nodes.length) throw new RequestIssue("Add a workflow node first.");
  const keys = new Map(input.nodes.map((n, i) => [n.id, "n" + (i + 1)]));
  const ports = new Map(input.nodes.flatMap((n) => n.portIds.map((p) => [p, n.id] as const)));
  const inputs: Record<string, Record<string, SgSource>> = {};
  const outputs: Record<string, SgTap> = {};
  const sources: PortType[] = [];
  const internal = new Set<string>();
  for (const edge of input.pipes) {
    const from = keys.get(edge.fromNodeId ?? ports.get(edge.fromPortId) ?? "");
    const to = keys.get(edge.toNodeId ?? ports.get(edge.toPortId) ?? "");
    if (!from || !to) throw new RequestIssue("Resolve disconnected pipe ends in the workflow before importing.");
    internal.add(from);
    const wires = inputs[to] ??= {};
    wires["in" + (Object.keys(wires).length + 1)] = { node: from, port: "out" };
  }
  const nodes = input.nodes.map((n): SgNode => {
    const id = keys.get(n.id)!;
    if (!inputs[id]) {
      const name = "input_" + id;
      sources.push(port(name));
      inputs[id] = { in1: { outer: name } };
    }
    if (!internal.has(id)) outputs["result_" + id] = { node: id, port: "out" };
    return { id, name: n.title.trim().slice(0, 120) || id,
      iface: { inputs: Object.keys(inputs[id]).map(port), outputs: [port("out")] },
      behaviour: { kind: "opaque" } };
  });
  const outer = { inputs: sources, outputs: Object.keys(outputs).map(port) };
  const root: SgNode = { id: "workflow", name: input.system.name.trim().slice(0, 120) || "Workflow",
    iface: outer, expansion: { outer, inputs, outputs, nodes } };
  return {
    graph: { outer, nodes: [root],
      inputs: { workflow: Object.fromEntries(sources.map(({ name }) => [name, { outer: name }])) },
      outputs: Object.fromEntries(outer.outputs.map(({ name }) => [name, { node: root.id, port: name }]))
    }, templates: {}
  };
}
