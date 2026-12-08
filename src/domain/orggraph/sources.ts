import { fromSystemGraph, type OrgSystem } from "./systems";
import { checkOrgWire, emptyInterface, PAYLOADS, withPort, wireId, isOrgUrn, type OrgEdge, type OrgGraph, type OrgNode, type OrgProblem, type VsmRole } from "./model";

/**
 * Where an organization graph comes from. The interface is provider neutral:
 * an Admetos workspace (manifests plus the bus), a fixture for mock mode and
 * tests, or any future platform that can say what its apps publish, consume
 * and call. Every source returns counts and ids, never event data.
 */
export interface OrgGraphSource {
  readonly name: string;
  load(workspaceId: string): Promise<OrgGraphParts>;
}

/** The parts of an installed app's manifest the graph reads (Admetos `AppManifest`). */
export type ManifestLite = {
  appId: string;
  name: string;
  events: { publishes: string[]; subscribes: string[] };
  tools: Array<{ name: string; effect: "read" | "write" | "destructive" | "external" }>;
};

/** Which inner node publishes or consumes an event type, so wires land inside the app. */
export type Binding = { appId: string; eventType: string; role: "publish" | "subscribe"; node: string };

/** Counts only. An observation never carries an event's data. */
export type Observation =
  | { workspaceId: string; kind: "event"; appId: string; eventType: string; count: number }
  | { workspaceId: string; kind: "call"; from: string; appId: string; tool: string; count: number }
  | { workspaceId: string; kind: "lineage"; causeApp: string; causeType: string; effectApp: string; count: number; meanDelayDays: number };

export type OrgGraphParts = {
  workspaceId: string;
  asOf: string;
  manifests: ManifestLite[];
  /**
   * What is modelled inside each app, as published S3 system graphs; the
   * org-level nodes S3 has no node for (teams, people, mandates, claims) and
   * the wires between them and the apps' insides; and each app's VSM role.
   */
  structure: { systems: OrgSystem[]; nodes: OrgNode[]; edges: OrgEdge[]; bindings: Binding[]; roles: Record<string, VsmRole> };
  observations: Observation[];
};

export const appUrn = (appId: string) => `urn:admetos:app:${appId}`;
export const callPort = (tool: string) => `call:${tool}`;

/** An app's S2 interface from its manifest: events out, events and tool calls in. */
export function manifestInterface(m: ManifestLite) {
  let iface = emptyInterface();
  for (const t of [...new Set(m.events.publishes)].sort()) iface = withPort(iface, "outputs", { name: t, ...PAYLOADS.event(t) });
  for (const t of [...new Set(m.events.subscribes)].sort()) iface = withPort(iface, "inputs", { name: t, ...PAYLOADS.event(t) });
  for (const tool of [...m.tools].sort((a, b) => a.name.localeCompare(b.name))) iface = withPort(iface, "inputs", { name: callPort(tool.name), ...PAYLOADS.call(tool.name) });
  return iface;
}

/**
 * Builds a workspace's organization graph (system-graph-admetos.md section 6):
 *
 * - one app node per installed manifest, its S2 interface read from the manifest;
 * - one event wire per (publisher, event type, subscriber) where the type is in
 *   the publisher's `publishes` and the subscriber's `subscribes`, never to
 *   itself, attached to the inner nodes the bindings name (which take the port);
 * - wire volume from observed event counts; bus lineage adds the observed
 *   delay to the wire it travelled;
 * - control wires from gateway receipts, into the tool's node when modelled;
 * - the modelled inside of each app.
 *
 * Every wire must pass rule P1; a wire that does not is left out and listed in
 * `problems`. Anything from another workspace is dropped, not merged.
 */
export function buildOrgGraph(workspaceId: string, parts: OrgGraphParts): OrgGraph {
  if (parts.workspaceId !== workspaceId) return { workspaceId, asOf: parts.asOf, nodes: [], edges: [], problems: [] };
  const manifests = [...parts.manifests].sort((a, b) => (a.appId < b.appId ? -1 : 1));
  const byId = new Map<string, OrgNode>();
  for (const m of manifests) byId.set(appUrn(m.appId), { id: appUrn(m.appId), kind: "app", name: m.name, app: m.appId, vsm: parts.structure.roles[m.appId] ?? "s1", iface: manifestInterface(m) });
  // A system graph that cannot be flattened (a missing reference, a nest too deep) is reported, not drawn.
  const inside = parts.structure.systems
    .filter((sys) => byId.has(sys.root))
    .map((sys) => {
      try {
        return fromSystemGraph(sys);
      } catch (err) {
        return { nodes: [], edges: [], problems: [{ wire: sys.root, code: "unknown_node" as const, message: err instanceof Error ? err.message : String(err) }] };
      }
    });
  for (const n of [...inside.flatMap((x) => x.nodes), ...parts.structure.nodes]) if (!byId.has(n.id) && isOrgUrn(n.id)) byId.set(n.id, n);
  for (const [id, n] of byId) if (n.parent && !byId.has(n.parent)) byId.delete(id);
  const port = (id: string, side: "inputs" | "outputs", p: Parameters<typeof withPort>[2]) => {
    const n = byId.get(id);
    if (n) byId.set(id, { ...n, iface: withPort(n.iface, side, p) });
  };

  const own = parts.observations.filter((o) => o.workspaceId === workspaceId);
  const bound = (appId: string, eventType: string, role: Binding["role"]): string => {
    const b = parts.structure.bindings.find((x) => x.appId === appId && x.eventType === eventType && x.role === role && byId.has(x.node));
    if (!b) return appUrn(appId);
    port(b.node, role === "publish" ? "outputs" : "inputs", { name: eventType, ...PAYLOADS.event(eventType) });
    return b.node;
  };
  const counts = new Map<string, number>();
  for (const o of own) if (o.kind === "event") counts.set(`${o.appId}|${o.eventType}`, (counts.get(`${o.appId}|${o.eventType}`) ?? 0) + o.count);

  const candidates: OrgEdge[] = [];
  for (const pub of manifests) {
    for (const type of [...new Set(pub.events.publishes)].sort()) {
      for (const sub of manifests) {
        if (sub.appId === pub.appId || !sub.events.subscribes.includes(type)) continue;
        const count = counts.get(`${pub.appId}|${type}`) ?? 0;
        const lineage = own.filter((o): o is Extract<Observation, { kind: "lineage" }> => o.kind === "lineage" && o.causeApp === pub.appId && o.causeType === type && o.effectApp === sub.appId);
        const n = lineage.reduce((t, o) => t + o.count, 0);
        const delay = n > 0 ? Math.round((lineage.reduce((t, o) => t + o.meanDelayDays * o.count, 0) / n) * 100) / 100 : undefined;
        candidates.push({
          id: wireId("information", appUrn(pub.appId), appUrn(sub.appId), type),
          kind: "information",
          from: bound(pub.appId, type, "publish"),
          fromPort: type,
          to: bound(sub.appId, type, "subscribe"),
          toPort: type,
          type: { name: type, ...PAYLOADS.event(type) },
          source: "event",
          volume: count,
          delay,
          observed: count > 0
        });
      }
    }
  }
  const calls = new Map<string, OrgEdge>();
  for (const o of own) {
    if (o.kind !== "call" || !byId.has(o.from) || !manifests.some((m) => m.appId === o.appId)) continue;
    // The tool's node in the app's system graph when it is modelled there (its S3 path ends in the tool name), else the app.
    const toolNode = [...byId.values()].find((n) => n.kind === "tool" && n.app === o.appId && (n.id.endsWith(`.${o.tool}`) || n.id.endsWith(`:${o.tool}`)));
    const to = toolNode?.id ?? appUrn(o.appId);
    const type = { name: callPort(o.tool), ...PAYLOADS.call(o.tool) };
    port(o.from, "outputs", type);
    port(to, "inputs", type);
    const id = wireId("control", o.from, to, o.tool);
    const prev = calls.get(id);
    calls.set(id, prev ? { ...prev, volume: prev.volume + o.count } : { id, kind: "control", from: o.from, fromPort: type.name, to, toPort: type.name, type, source: "call", volume: o.count, observed: o.count > 0 });
  }
  // Org-level wires (mandates, claims, hand-offs between apps) declare their ports on the nodes they join.
  // A port the node already has keeps its type, so a wire that disagrees with an S3 port fails P1 below.
  for (const e of parts.structure.edges) {
    port(e.from, "outputs", { ...e.type, name: e.fromPort });
    port(e.to, "inputs", { ...e.type, name: e.toPort });
  }
  candidates.push(...calls.values(), ...inside.flatMap((x) => x.edges), ...parts.structure.edges);

  const edges: OrgEdge[] = [];
  const problems: OrgProblem[] = inside.flatMap((x) => x.problems);
  for (const e of candidates) {
    const problem = checkOrgWire(byId.get(e.from), byId.get(e.to), e);
    if (problem) problems.push(problem);
    else edges.push(e);
  }
  edges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { workspaceId, asOf: parts.asOf, nodes: [...byId.values()], edges, problems };
}
