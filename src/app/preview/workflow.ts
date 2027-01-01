import { sampleData, sampleSystem, sampleSystemId } from "@/lib/convex/mockData";
import { parsePipesSchema } from "@/domain/pipes_schema_v1/serde";
import type { Node, NodeType, Pipe, Port } from "@/domain/pipes_schema_v1/schema";
import { graphOf, type Walk } from "@/domain/simulation/paths";
import { traceRoute, type Trace } from "@/domain/simulation";
import { nodeLibraryCatalog } from "@/domain/templates/node_library";

const details: Record<string, string> = {
  n_input: "Receives a new customer support request.",
  n_classifier: "Classifies each incoming request by intent so the next step can check the payload.",
  n_guardrail: "Checks the payload before it reaches a reviewer.",
  n_approval: "Lets a teammate review the case before the workflow sends a reply.",
  n_output: "Returns the approved response to the caller.",
  n_unlinked: "A reusable workflow for billing questions."
};
type Connection = Pipe & { fromNodeId: string; toNodeId: string };
export type Draft = { id: string; name: string; updatedAt: string; nodes: Node[]; pipes: Connection[]; ports: Port[]; positions: Record<string, { x: number; y: number }> };
export type Simulation = { snapshot: Draft; trace: Trace; through?: string };
export type Placement = { after?: string; before?: string; split?: string };
export type Command =
  | { action: "insert"; type: NodeType; placement: Placement }
  | { action: "edit"; id: string; title: string; description: string }
  | { action: "link"; source: string; target: string }
  | { action: "move"; id: string; x: number; y: number }
  | { action: "delete"; nodes?: string[]; pipes?: string[] }
  | { action: "name"; name: string }
  | { action: "arrange" | "undo" | "redo" };

const starts = ["Trigger", "Input", "Schedule"];
const notes = ["Reference", "Annotation"];
export function accepts(type: NodeType) { return !starts.includes(type) && !notes.includes(type); }
export function sends(type: NodeType) { return type !== "Output" && !notes.includes(type); }

function initial(): Draft {
  const owner = new Map(sampleData.ports.map((p) => [p.id, p.nodeId]));
  const pipes = sampleData.pipes.map((p) => ({ ...p, fromNodeId: owner.get(p.fromPortId)!, toNodeId: owner.get(p.toPortId)! }));
  return {
    id: "sample-v1", name: "Support triage router", updatedAt: sampleSystem.updatedAt, positions: {}, pipes,
    nodes: sampleData.nodes.map((node) => ({ ...node, description: details[node.id] })), ports: sampleData.ports
  };
}

function connect(next: Draft, id: string, source: string, target: string) {
  const from = next.nodes.find((n) => n.id === source);
  const to = next.nodes.find((n) => n.id === target);
  if (!from || !to) throw new Error("Select two existing steps.");
  if (!sends(from.type) || !accepts(to.type)) throw new Error("Choose an output and an input.");
  if (from === to) throw new Error("Use a Loop with a separate exit for repeated work.");
  if (next.pipes.some((p) => p.fromNodeId === source && p.toNodeId === target)) throw new Error("These steps are already connected.");
  if (next.pipes.length >= 256) throw new Error("This sample holds up to 256 pipes.");
  function port(node: Node, direction: Port["direction"]) {
    const existing = next.ports.find((p) => p.nodeId === node.id && p.direction === direction);
    if (existing) return existing.id;
    return addPort(next, node.id, direction);
  }
  const fromPortId = port(from, "output");
  const toPortId = port(to, "input");
  next.pipes = [...next.pipes, { id, fromNodeId: source, toNodeId: target, fromPortId, toPortId, systemId: sampleSystemId }];
}

function addPort(next: Draft, nodeId: string, direction: Port["direction"]) {
  const key = direction === "output" ? "out" : "in";
  const id = nodeId + "_" + key;
  next.ports = [...next.ports, { id, nodeId, key, label: key, direction, dataType: "any", required: true }];
  next.nodes = next.nodes.map((n) => n.id === nodeId ? { ...n, portIds: [...n.portIds, id] } : n);
  return id;
}

function nonempty(value: string) {
  if (!value.trim() || value.trim().length > 120) throw new Error("Choose a name of 1 to 120 characters.");
  return value.trim();
}

export function edit(draft: Draft, command: Command, revision: number) {
  const next: Draft = { ...draft, id: "sample-v" + revision, updatedAt: new Date().toISOString() };
  const pipeId = "link_" + revision;
  switch (command.action) {
    case "insert": {
      if (next.nodes.length >= 128) throw new Error("This sample holds up to 128 steps.");
      const entry = nodeLibraryCatalog.find((e) => e.nodeType === command.type);
      if (!entry) throw new Error("Choose an available step.");
      const { split, before, after } = command.placement;
      const edge = next.pipes.find((p) => p.id === split);
      if (split && !edge) throw new Error("The selected pipe no longer exists.");
      const id = "step_" + revision;
      const type = entry.nodeType;
      next.nodes = [...next.nodes, { id, title: entry.name, type, description: entry.description, config: {},
        position: { x: 0, y: 0 }, systemId: sampleSystemId, portIds: [] }];
      if (accepts(type)) addPort(next, id, "input");
      if (sends(type)) addPort(next, id, "output");
      if (edge) {
        // Keep the original outgoing order. It controls the default branch.
        const index = next.pipes.indexOf(edge);
        next.pipes = next.pipes.filter((p) => p !== edge);
        connect(next, edge.id, edge.fromNodeId, id);
        next.pipes.splice(index, 0, next.pipes.pop()!);
        connect(next, pipeId, id, edge.toNodeId);
      } else if (after) connect(next, pipeId, after, id);
      else if (before) connect(next, pipeId, id, before);
      break;
    }
    case "link": connect(next, pipeId, command.source, command.target); break;
    case "edit":
      next.nodes = draft.nodes.map((n) => n.id === command.id
        ? { ...n, title: nonempty(command.title), description: command.description.trim().slice(0, 4000) } : n);
      break;
    case "delete": {
      const remove = new Set(command.nodes);
      next.nodes = draft.nodes.filter((n) => !remove.has(n.id));
      next.ports = draft.ports.filter((p) => !remove.has(p.nodeId));
      next.pipes = draft.pipes.filter((p) => !command.pipes?.includes(p.id) && !remove.has(p.fromNodeId) && !remove.has(p.toNodeId));
      if (next.nodes.length === draft.nodes.length && next.pipes.length === draft.pipes.length) return draft;
      break;
    }
    case "move":
      if (!Number.isFinite(command.x) || !Number.isFinite(command.y)) return draft;
      next.positions = { ...draft.positions, [command.id]: { x: command.x, y: command.y } };
      break;
    case "arrange": next.positions = {}; break;
    case "name": next.name = nonempty(command.name); break;
    default: return draft;
  }
  return next;
}

// Breadth-first ordering keeps the entry at the top. Disconnected steps follow linked work.
export function coordinates(snapshot: Draft, narrow = false) {
  const graph = graphOf(snapshot.nodes, snapshot.pipes);
  const order = new Set<string>();
  if (graph.entry) order.add(graph.entry);
  for (const id of order) for (const link of graph.outgoing.get(id) ?? []) order.add(link.toNodeId);
  const linked = order.size;
  for (const node of snapshot.nodes) order.add(node.id);
  const cols = narrow ? 2 : order.size > 15 ? 5 : order.size > 8 ? 4 : 3;
  const positions = new Map<string, Node["position"]>();
  let i = 0;
  for (const id of order) {
    const row = Math.floor(i / cols);
    const col = row % 2 ? cols - 1 - (i % cols) : i % cols;
    const point = i >= linked && !narrow && linked > 0
      ? { x: ((i - linked) % cols) * 268, y: (Math.ceil(linked / cols) + Math.floor((i - linked) / cols)) * 168 - 32 }
      : { x: col * (narrow ? 240 : 268), y: row * (narrow ? 120 : 168) };
    positions.set(id, (!narrow && snapshot.positions[id]) || point);
    i++;
  }
  return positions;
}

export function portable(snapshot: Draft) {
  const positions = coordinates(snapshot);
  const ids = (items: { id: string }[]) => items.map((v) => v.id);
  // Explicit allowlist. No workspace membership, audit data, agent grants, chat or sample identities.
  return parsePipesSchema({
    version: "pipes_schema_v1", users: [], workspaces: [], views: [], groups: [], annotations: [], comments: [], assets: [],
    snippets: [], templates: [], versions: [], invites: [], roles: [], agentTokens: [], validationReports: [], simulationRuns: [],
    systems: [{ id: sampleSystemId, name: snapshot.name, description: sampleSystem.description, workspaceId: "local", createdBy: "guest",
      createdAt: sampleSystem.createdAt, updatedAt: snapshot.updatedAt, nodeIds: ids(snapshot.nodes), pipeIds: ids(snapshot.pipes),
      portIds: ids(snapshot.ports), subsystemNodeIds: ids(snapshot.nodes.filter((n) => n.type === "Subsystem")) }],
    nodes: snapshot.nodes.map((n) => ({ ...n, position: positions.get(n.id) })),
    ports: snapshot.ports, pipes: snapshot.pipes
  });
}

export function createWorkflow() {
  let serial = 1;
  let value = initial();
  const past: Draft[] = [], future: Draft[] = [];
  const pinned = new Map<string, Draft>();
  const listeners = new Set<() => void>();
  function apply(command: Command) {
    if (command.action === "undo" || command.action === "redo") {
      const undo = command.action === "undo";
      const target = (undo ? past : future).pop();
      if (!target) return value;
      (undo ? future : past).push(value);
      value = target;
    } else {
      const next = edit(value, command, serial + 1);
      if (value === next) return value;
      serial++;
      past.push(value);
      if (past.length > 60) past.shift();
      future.length = 0;
      value = next;
    }
    listeners.forEach((cb) => cb());
    return value;
  }
  function pin() {
    pinned.set(value.id, value);
    return value.id;
  }
  function simulate(walk?: Walk, version?: string): Simulation {
    const snapshot = version ? pinned.get(version) : value;
    if (!snapshot) throw new Error("This workflow version is no longer available.");
    const trace = traceRoute(sampleSystemId, graphOf(snapshot.nodes, snapshot.pipes), {}, walk);
    return { snapshot, trace, through: walk?.through };
  }
  return {
    read: () => value, apply, pin, simulate,
    canUndo: () => past.length > 0, canRedo: () => future.length > 0,
    subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
  };
}
export type Workflow = ReturnType<typeof createWorkflow>;
