/**
 * The organization graph (ADR 0010): one typed, hierarchical multigraph of a
 * workspace, built on the S2 system-graph types rather than beside them.
 *
 * - Every node has an S2 `Interface` (its port signature).
 * - Every edge is an S2 wire: its kind is S2's `WireKind` (material,
 *   information, control, evaluation), its payload an S2 `PortType`, and it
 *   joins an output port of one node to an input port of another. The builder
 *   admits only wires that pass rule P1 (`checkWire`).
 * - Systems, and everything modelled inside an app (agents, stocks, tools,
 *   data objects), are the nodes of S3 system graphs (`SgGraph`), addressed
 *   by their published version and path (systems.ts). Only the kinds S3 has
 *   no node for are added at the org level: apps, teams, people, mandates and
 *   claims.
 *
 * Every id is an Admetos URN (docs/specs/system-graph-admetos.md). Plain data
 * only: the level view and every analysis are pure functions over it.
 */
import { checkWire, type Dimensions, type Interface, type PortType, type Schema, type VsmRole, type WireKind } from "@/domain/systemgraph";

export type { VsmRole };

export const ORG_NODE_KINDS = ["app", "team", "person", "mandate", "claim", "system", "agent", "stock", "tool", "data"] as const;
export type OrgNodeKind = (typeof ORG_NODE_KINDS)[number];

/**
 * How Pipes knows a wire exists: a manifest match seen on the bus, a gateway
 * receipt, a Govern mandate, a claim, or a person's model. Provenance only;
 * the wire's kind is always its S2 `WireKind`.
 */
export const WIRE_SOURCES = ["event", "call", "mandate", "claim", "model"] as const;
export type WireSource = (typeof WIRE_SOURCES)[number];

/** Beer's Viable System Model roles (S3's `VsmRole`), strategic first. */
export const VSM_ROLES: readonly VsmRole[] = ["s5", "s4", "s3", "s3_audit", "s2", "s1"];

export const PLAN_LEVELS = ["strategic", "tactical", "operational"] as const;
export type PlanLevel = (typeof PLAN_LEVELS)[number];

export type OrgNode = {
  /** An Admetos URN: `urn:admetos:<app>:<kind>:<id>`, or `urn:admetos:app:<app>` for an app. */
  id: string;
  kind: OrgNodeKind;
  name: string;
  /** The app that holds the record. */
  app: string;
  /** The containing system, team or app; absent at the top level. */
  parent?: string;
  /** The node's VSM role inside its parent (or in the workspace, at the top). */
  vsm?: VsmRole;
  /** Items in flight or the stock's level, for sizing. Counts only. */
  load?: number;
  /** The node's S2 port signature. */
  iface: Interface;
};

export type OrgEdge = {
  /** `urn:admetos:pipes:wire:<kind>.<hash>`, derived from the endpoints and meaning. */
  id: string;
  kind: WireKind;
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
  /** The payload: the output port's S2 type. */
  type: PortType;
  source: WireSource;
  /** Items per week: event count, calls, hand-offs. */
  volume: number;
  /** Causal polarity, when the wire is a causal link. */
  polarity?: "+" | "-";
  /** The delay before the effect shows, in days. */
  delay?: number;
  /** The most this wire can carry per week, when known. */
  capacity?: number;
  /** Seen on the bus or in gateway receipts, rather than only declared. */
  observed: boolean;
};

/** A wire refused by the builder, with S2's reason. */
export type OrgProblem = { wire: string; code: "P1" | "unknown_port" | "unknown_node"; message: string };

export type OrgGraph = {
  workspaceId: string;
  /** ISO date the counts were taken. */
  asOf: string;
  nodes: OrgNode[];
  edges: OrgEdge[];
  problems: OrgProblem[];
};

/** Per-week rates and counts, as S2 dimension vectors. */
export const perWeek = (item: string): Dimensions => ({ [item]: 1, week: -1 });

/** S2 port types for the payloads an organization moves. */
export const PAYLOADS = {
  event: (eventType: string): Omit<PortType, "name"> => ({ kind: "information", unit: perWeek("events"), schema: { type: "event", eventType } }),
  call: (tool: string): Omit<PortType, "name"> => ({ kind: "control", unit: perWeek("calls"), schema: { type: "label", values: [tool] } }),
  mandate: (): Omit<PortType, "name"> => ({ kind: "control", unit: perWeek("tasks"), schema: { type: "record", fields: {} } }),
  verdict: (): Omit<PortType, "name"> => ({ kind: "evaluation", unit: perWeek("claims"), schema: { type: "label", values: ["met", "missed", "refuted", "unevaluable"] } }),
  material: (item: string): Omit<PortType, "name"> => ({ kind: "material", unit: perWeek(item), schema: { type: "number" } }),
  level: (item: string): Omit<PortType, "name"> => ({ kind: "information", unit: { [item]: 1 }, schema: { type: "number" } }),
  signal: (item: string): Omit<PortType, "name"> => ({ kind: "information", unit: perWeek(item), schema: { type: "number" } })
} satisfies Record<string, (...args: string[]) => { kind: WireKind; unit: Dimensions; schema: Schema }>;

export const emptyInterface = (): Interface => ({ inputs: [], outputs: [] });

/** Adds a port to an interface if no port of that name is on that side yet. */
export function withPort(iface: Interface, side: "inputs" | "outputs", port: PortType): Interface {
  if (iface[side].some((p) => p.name === port.name)) return iface;
  return { ...iface, [side]: [...iface[side], port] };
}

/** Rule P1 for an org wire: both ports exist and S2's `checkWire` accepts them. */
export function checkOrgWire(from: OrgNode | undefined, to: OrgNode | undefined, e: Pick<OrgEdge, "id" | "fromPort" | "toPort">): OrgProblem | null {
  if (!from || !to) return { wire: e.id, code: "unknown_node", message: `Wire ${e.id} names a node that is not in the graph.` };
  const out = from.iface.outputs.find((p) => p.name === e.fromPort);
  const inp = to.iface.inputs.find((p) => p.name === e.toPort);
  if (!out || !inp) return { wire: e.id, code: "unknown_port", message: `${from.name} has no output ${e.fromPort}, or ${to.name} has no input ${e.toPort}.` };
  const why = checkWire(out, inp);
  return why ? { wire: e.id, code: "P1", message: `Rule P1: ${from.name} cannot feed ${to.name}. ${why}` } : null;
}

/** Plan level from VSM role (system-graph-math.md section 12.1). */
export function planLevel(role: VsmRole | undefined): PlanLevel {
  if (role === "s5" || role === "s4") return "strategic";
  if (role === "s3" || role === "s3_audit" || role === "s2") return "tactical";
  return "operational";
}

/** FNV-1a, 32 bit, as 8 hex digits: a short stable name for derived records. */
export function hash32(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function wireId(kind: WireKind, from: string, to: string, detail = ""): string {
  return `urn:admetos:pipes:wire:${kind}.${hash32(`${kind}|${from}|${to}|${detail}`)}`;
}

export const APP_URN = /^urn:admetos:app:([a-z][a-z0-9-]*[a-z0-9])$/;
export const RECORD_URN = /^urn:admetos:([a-z][a-z0-9-]*[a-z0-9]):([a-z][a-z0-9_]{0,39}):([A-Za-z0-9._~-]{1,128})$/;

export function isOrgUrn(id: string): boolean {
  return APP_URN.test(id) || RECORD_URN.test(id);
}

/** Ancestors of a node, nearest first. Stops on a missing parent or a cycle. */
export function ancestors(byId: ReadonlyMap<string, OrgNode>, id: string): string[] {
  const out: string[] = [];
  const seen = new Set([id]);
  for (let p = byId.get(id)?.parent; p && byId.has(p) && !seen.has(p); p = byId.get(p)?.parent) {
    out.push(p);
    seen.add(p);
  }
  return out;
}

/** The top-level ancestor (product or team) a node belongs to; itself at the top. */
export function owner(byId: ReadonlyMap<string, OrgNode>, id: string): string {
  const chain = ancestors(byId, id);
  return chain.length ? chain[chain.length - 1] : id;
}

/** A wire as drawn at a level: parallel wires of one kind between two drawn nodes, merged. */
export type ViewEdge = {
  id: string;
  kind: WireKind;
  from: string;
  to: string;
  volume: number;
  polarity?: "+" | "-";
  delay?: number;
  capacity?: number;
  observed: boolean;
  /** Event types carried, when the wires are events. */
  eventTypes: string[];
  /** The org wires merged into this one. */
  wires: string[];
};

export type LevelView = {
  /** The nodes drawn: every node at the chosen depth, plus shallower leaves. */
  nodes: OrgNode[];
  /** Edges between drawn nodes, parallel wires of one kind merged. */
  edges: ViewEdge[];
  /** Edges that fell inside one drawn node and are therefore not shown. */
  internal: number;
  depth: number;
  focus?: string;
};

/**
 * The level-k view (system-graph-math.md section 4.1, R3). Depth counts from 0
 * at the top (products and teams). Nodes deeper than the limit collapse into
 * their ancestor at the limit; an ancestor whose children are drawn becomes a
 * boundary and is not drawn itself, unless edges attach to it directly (a
 * manifest wire with no inner binding), in which case it stays drawn as that
 * system's interface. Every leaf therefore maps to exactly one drawn node.
 *
 * With a `focus`, only that node's subtree opens (to `depth` levels below
 * it); everything outside collapses to its top-level owner.
 *
 * Parallel wires merge when they share kind, endpoints and polarity (so a
 * signed causal link is never diluted by an unsigned event on the same pair):
 * volume and capacity sum, the longest delay is kept, and the merged wire is
 * observed when any of its wires was.
 */
export function levelView(graph: OrgGraph, depth: number, focus?: string): LevelView {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const focusNode = focus && byId.has(focus) ? focus : undefined;
  const chainOf = new Map(graph.nodes.map((n) => [n.id, [n.id, ...ancestors(byId, n.id)]]));
  const inScope = (id: string) => !focusNode || (id !== focusNode && chainOf.get(id)!.includes(focusNode));
  const limit = (focusNode ? chainOf.get(focusNode)!.length : 0) + Math.max(0, Math.floor(depth));
  const rep = (id: string): string => {
    if (!inScope(id)) return owner(byId, id);
    const chain = chainOf.get(id)!;
    const d = chain.length - 1;
    return d <= limit ? id : chain[d - limit];
  };
  const reps = new Map(graph.nodes.map((n) => [n.id, rep(n.id)]));
  const withEdges = new Set(graph.edges.flatMap((e) => [e.from, e.to]));
  const repSet = new Set(reps.values());
  const boundary = new Set<string>();
  for (const n of graph.nodes) {
    if (n.parent && repSet.has(n.id) && reps.get(n.id) === n.id && inScope(n.id)) {
      for (const a of chainOf.get(n.id)!.slice(1)) if (repSet.has(a)) boundary.add(a);
    }
  }
  const drawn = new Set([...repSet].filter((id) => !boundary.has(id) || withEdges.has(id)));
  const merged = new Map<string, ViewEdge>();
  let internal = 0;
  for (const e of graph.edges) {
    const from = reps.get(e.from);
    const to = reps.get(e.to);
    if (!from || !to || !drawn.has(from) || !drawn.has(to) || (from === to && e.from !== e.to)) { internal++; continue; }
    const key = `${e.kind}|${from}|${to}|${e.polarity ?? ""}`;
    const prev = merged.get(key);
    const eventType = e.type.schema.type === "event" ? e.type.schema.eventType : undefined;
    if (!prev) {
      merged.set(key, {
        id: from === e.from && to === e.to ? e.id : wireId(e.kind, from, to, `merged${e.polarity ?? ""}`),
        kind: e.kind, from, to, volume: e.volume, polarity: e.polarity, delay: e.delay, capacity: e.capacity, observed: e.observed,
        eventTypes: eventType ? [eventType] : [], wires: [e.id]
      });
      continue;
    }
    merged.set(key, {
      ...prev,
      id: wireId(e.kind, from, to, `merged${e.polarity ?? ""}`),
      volume: prev.volume + e.volume,
      capacity: prev.capacity !== undefined || e.capacity !== undefined ? (prev.capacity ?? 0) + (e.capacity ?? 0) : undefined,
      delay: Math.max(prev.delay ?? 0, e.delay ?? 0) || undefined,
      observed: prev.observed || e.observed,
      eventTypes: eventType && !prev.eventTypes.includes(eventType) ? [...prev.eventTypes, eventType].sort() : prev.eventTypes,
      wires: [...prev.wires, e.id]
    });
  }
  const nodes = graph.nodes.filter((n) => drawn.has(n.id));
  const edges = [...merged.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { nodes, edges, internal, depth, focus: focusNode };
}
