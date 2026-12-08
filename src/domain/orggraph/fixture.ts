/**
 * A deterministic workspace for mock mode and tests: twelve installed apps,
 * five teams, nine people, and inside each app a published S3 system graph
 * holding its agents, stocks, tools, records and loops. Names are
 * placeholders; nothing here is real data.
 */
import { systemVersionIds, type Interface, type PortType, type SgGraph, type SgNode, type SgSource, type SgTap } from "@/domain/systemgraph";
import { emptyInterface, PAYLOADS, wireId, type OrgEdge, type OrgNode, type OrgNodeKind, type VsmRole } from "./model";
import { appUrn, type Binding, type ManifestLite, type Observation, type OrgGraphParts, type OrgGraphSource } from "./sources";
import { systemNodeUrn, type NodeNote, type OrgSystem, type WireNote } from "./systems";

export const DEMO_WORKSPACE = "ws_demo";
export const OTHER_WORKSPACE = "ws_other";
const AS_OF = "2026-12-07";

const urn = (app: string, kind: string, id: string) => `urn:admetos:${app}:${kind}:${id}`;
const person = (id: string) => urn("accounts", "person", id);
const team = (id: string) => urn("pipes", "team", id);
const P = appUrn;

/** A node inside an app's system graph, by app and S3 node id; resolved to its versioned URN once the graph is published. */
const I = (app: string, id: string) => `@${app}/${id}`;

const APPS: Array<[string, string, VsmRole]> = [
  ["govern", "Govern", "s5"],
  ["company-os", "Company OS", "s5"],
  ["stored", "Stored", "s4"],
  ["pipes", "Pipes", "s4"],
  ["operate", "Operate", "s3"],
  ["podium", "Podium", "s2"],
  ["scalar", "Scalar", "s1"],
  ["marketer", "Marketer", "s1"],
  ["tellme", "TellMe", "s1"],
  ["everest", "Everest", "s1"],
  ["symbolic", "Symbolic", "s1"],
  ["cadre", "Cadre", "s1"]
];

/** The org-level nodes S3 has no node for: teams and people. */
const ORG_ROWS: Array<[kind: OrgNodeKind, id: string, name: string, parent: string | undefined, vsm: VsmRole]> = [
  ["team", team("leadership"), "Leadership", undefined, "s5"],
  ["team", team("operations"), "Operations", undefined, "s3"],
  ["team", team("revenue"), "Revenue", undefined, "s1"],
  ["team", team("support"), "Support", undefined, "s1"],
  ["team", team("engineering"), "Engineering", undefined, "s1"],
  ["person", person("p-ana"), "Ana", team("leadership"), "s5"],
  ["person", person("p-ben"), "Ben", team("leadership"), "s4"],
  ["person", person("p-chen"), "Chen", team("operations"), "s3"],
  ["person", person("p-dara"), "Dara", team("revenue"), "s1"],
  ["person", person("p-eli"), "Eli", team("revenue"), "s1"],
  ["person", person("p-fay"), "Fay", team("support"), "s1"],
  ["person", person("p-gus"), "Gus", team("support"), "s1"],
  ["person", person("p-hana"), "Hana", team("engineering"), "s1"],
  ["person", person("p-ivo"), "Ivo", team("engineering"), "s1"]
];

/** Systems modelled inside apps: S3 nodes with an inline expansion. */
const SYSTEMS: Array<[app: string, id: string, name: string, vsm: VsmRole]> = [
  ["pipes", "eval_loop", "Eval loop", "s3_audit"],
  ["scalar", "enrichment", "Enrichment loop", "s1"],
  ["everest", "support_loop", "Support loop", "s1"],
  ["symbolic", "ship_loop", "Ship loop", "s1"]
];

/** Primitives: agents carry S3's agent behaviour; stocks, tools and records are opaque boxes with a kind note. */
type Prim = [app: string, kind: "agent" | "stock" | "tool" | "data", id: string, name: string, system: string | undefined, vsm: VsmRole, load?: number];
const PRIMS: Prim[] = [
  ["govern", "data", "policy", "Policy", undefined, "s5"],
  ["govern", "stock", "held_calls", "Held calls", undefined, "s3", 14],
  ["govern", "tool", "decide", "Decide", undefined, "s3"],
  ["govern", "agent", "audit", "Audit agent", undefined, "s3_audit", 3],
  ["company-os", "data", "sop", "SOPs", undefined, "s5"],
  ["company-os", "agent", "scribe", "Scribe agent", undefined, "s4", 4],
  ["stored", "data", "memory", "Shared memory", undefined, "s4", 1200],
  ["stored", "tool", "recall", "Recall", undefined, "s1"],
  ["stored", "tool", "remember", "Remember", undefined, "s1"],
  ["pipes", "agent", "grader", "Grader", "eval_loop", "s3_audit", 5],
  ["pipes", "stock", "variants", "Variants under test", "eval_loop", "s1", 6],
  ["pipes", "data", "workflow", "Workflows", undefined, "s4", 48],
  ["operate", "stock", "open_tasks", "Open tasks", undefined, "s1", 86],
  ["operate", "stock", "approval_queue", "Approval queue", undefined, "s3", 9],
  ["operate", "agent", "planner", "Planner agent", undefined, "s3", 7],
  ["operate", "data", "goal", "Goals", undefined, "s5", 6],
  ["operate", "tool", "create_task", "Create task", undefined, "s1"],
  ["podium", "agent", "floor", "Floor manager", undefined, "s2", 2],
  ["podium", "agent", "notetaker", "Note taker", undefined, "s1", 3],
  ["podium", "data", "action_item", "Action items", undefined, "s1", 22],
  ["scalar", "agent", "enricher", "Enricher", "enrichment", "s1", 9],
  ["scalar", "stock", "unverified", "Unverified contacts", "enrichment", "s1", 40],
  ["scalar", "tool", "find_socials", "Find socials", "enrichment", "s1"],
  ["scalar", "stock", "pipeline", "Deal pipeline", undefined, "s1", 52],
  ["scalar", "agent", "sdr", "SDR agent", undefined, "s1", 11],
  ["scalar", "data", "contact", "Contacts", undefined, "s1", 640],
  ["marketer", "agent", "campaigner", "Campaign agent", undefined, "s1", 6],
  ["marketer", "stock", "audience", "Audience", undefined, "s1", 900],
  ["marketer", "tool", "send_campaign", "Send campaign", undefined, "s1"],
  ["tellme", "agent", "intake", "Intake agent", undefined, "s1", 8],
  ["tellme", "data", "response", "Responses", undefined, "s1", 130],
  ["everest", "stock", "backlog", "Ticket backlog", "support_loop", "s1", 38],
  ["everest", "agent", "triage", "Triage agent", "support_loop", "s1", 12],
  ["everest", "agent", "resolver", "Resolver agent", "support_loop", "s1", 15],
  ["everest", "tool", "reply", "Reply", undefined, "s1"],
  ["symbolic", "agent", "builder", "Build agent", "ship_loop", "s1", 10],
  ["symbolic", "agent", "shiptruth", "ShipTruth", "ship_loop", "s3_audit", 4],
  ["symbolic", "stock", "unverified_claims", "Unverified claims", "ship_loop", "s1", 12],
  ["symbolic", "tool", "open_pr", "Open PR", undefined, "s1"],
  ["cadre", "agent", "ops", "Ops teammate", undefined, "s1", 18],
  ["cadre", "agent", "research", "Research teammate", undefined, "s1", 7],
  ["cadre", "agent", "support", "Support teammate", undefined, "s1", 9]
];

type Payload = "signal" | "level" | "material" | "mandate" | "verdict";
type Extra = Partial<Pick<OrgEdge, "polarity" | "delay" | "capacity">>;

const portType = (payload: Payload, name: string, item = "items"): PortType => {
  const base = payload === "signal" ? PAYLOADS.signal(item) : payload === "level" ? PAYLOADS.level(item) : payload === "material" ? PAYLOADS.material(item) : payload === "mandate" ? PAYLOADS.mandate() : PAYLOADS.verdict();
  return { name, ...base };
};

/** Wires inside one app: they become the S3 graph's own wiring, routed through a system's outer ports where they cross its boundary. */
const INNER: Array<[app: string, payload: Payload, from: string, to: string, port: string, volume: number, extra: Extra, item?: string]> = [
  ["podium", "mandate", "floor", "notetaker", "floor", 14, {}],
  ["podium", "material", "notetaker", "action_item", "items", 22, { polarity: "+" }, "items"],
  ["tellme", "material", "intake", "response", "responses", 130, { polarity: "+" }, "responses"],
  ["operate", "signal", "goal", "planner", "targets", 6, { polarity: "+", delay: 7 }, "goals"],
  ["operate", "material", "planner", "open_tasks", "planned", 40, { polarity: "+", capacity: 60 }, "tasks"],
  ["govern", "signal", "policy", "decide", "rules", 1, {}, "rules"],
  ["govern", "material", "decide", "held_calls", "hold", 24, { polarity: "+" }, "approvals"],
  ["marketer", "material", "campaigner", "audience", "reached", 400, { polarity: "+" }, "people"],
  ["scalar", "material", "sdr", "pipeline", "qualified", 18, { polarity: "+", delay: 14, capacity: 25 }, "deals"],
  ["scalar", "signal", "contact", "sdr", "contacts", 120, { polarity: "+" }, "contacts"],
  // Enrichment: unverified contacts drive the enricher, verified ones leave (balancing).
  ["scalar", "level", "unverified", "enricher", "unverified", 60, { polarity: "+" }, "contacts"],
  ["scalar", "material", "enricher", "unverified", "verified", 55, { polarity: "-", delay: 1, capacity: 70 }, "contacts"],
  ["scalar", "material", "enricher", "contact", "enriched", 50, { polarity: "+" }, "contacts"],
  // Support: the backlog drives triage, triage assigns the resolver, resolved tickets drain the backlog (balancing, two days slow).
  ["everest", "level", "backlog", "triage", "level", 95, { polarity: "+" }, "tickets"],
  ["everest", "mandate", "triage", "resolver", "assign", 70, { polarity: "+", capacity: 80 }],
  ["everest", "material", "resolver", "backlog", "resolved", 70, { polarity: "-", delay: 2, capacity: 90 }, "tickets"],
  // Shipping: builds raise claims, ShipTruth grades them (balancing).
  ["symbolic", "material", "builder", "unverified_claims", "raised", 30, { polarity: "+" }, "claims"],
  ["symbolic", "level", "unverified_claims", "shiptruth", "unverified", 30, { polarity: "+" }, "claims"],
  ["symbolic", "material", "shiptruth", "unverified_claims", "graded", 27, { polarity: "-", delay: 1, capacity: 35 }, "claims"],
  // Improvement: variants are graded, graded variants leave the test set (balancing).
  ["pipes", "level", "variants", "grader", "variants", 6, { polarity: "+" }, "variants"],
  ["pipes", "material", "grader", "variants", "graded", 5, { polarity: "-", delay: 7 }, "variants"],
  ["pipes", "material", "workflow", "variants", "proposed", 3, { polarity: "+" }, "variants"]
];


type MutableIface = { inputs: PortType[]; outputs: PortType[] };

const addPort = (iface: MutableIface, side: "inputs" | "outputs", p: PortType) => {
  if (!iface[side].some((x) => x.name === p.name)) iface[side].push(p);
};

/**
 * One app's inside as an S3 system graph, with the notes the org graph reads
 * (each primitive's kind and load, each wire's volume, sign and delay).
 */
export function appSystemGraph(app: string): { graph: SgGraph; nodes: Record<string, NodeNote>; wires: Record<string, WireNote> } {
  const prims = PRIMS.filter((p) => p[0] === app);
  const systems = SYSTEMS.filter((s) => s[0] === app);
  const scope = new Map(prims.map((p) => [p[2], p[4]]));
  type Box = { id: string; name: string; role: VsmRole; iface: MutableIface; inputs: Record<string, SgSource>; kind?: Prim[1] };
  const box = (id: string, name: string, role: VsmRole, kind?: Prim[1]): Box => ({ id, name, role, iface: { inputs: [], outputs: [] }, inputs: {}, kind });
  const top = new Map<string, Box>();
  const inner = new Map<string, Map<string, Box>>();
  const taps = new Map<string, Record<string, SgTap>>();
  for (const [, id, name, role] of systems) {
    top.set(id, box(id, name, role));
    inner.set(id, new Map());
    taps.set(id, {});
  }
  for (const [, kind, id, name, sys, role] of prims) (sys ? inner.get(sys)! : top).set(id, box(id, name, role, kind));
  const at = (id: string) => (scope.get(id) ? inner.get(scope.get(id)!)!.get(id)! : top.get(id)!);

  const nodes: Record<string, NodeNote> = {};
  for (const [, kind, id, , sys, , load] of prims) nodes[sys ? `${sys}.${id}` : id] = kind === "agent" ? { load } : { kind, load };
  const wires: Record<string, WireNote> = {};
  for (const [a, payload, from, to, port, volume, extra, item] of INNER) {
    if (a !== app) continue;
    const type = portType(payload, port, item);
    const src = at(from);
    const dst = at(to);
    addPort(src.iface, "outputs", type);
    addPort(dst.iface, "inputs", type);
    const sFrom = scope.get(from);
    const sTo = scope.get(to);
    // Leaving a system: through its outer output; entering one: through its outer input.
    let source: SgSource = { node: from, port };
    if (sFrom && sFrom !== sTo) {
      addPort(top.get(sFrom)!.iface, "outputs", type);
      taps.get(sFrom)![port] = { node: from, port };
      source = { node: sFrom, port };
    }
    if (sTo && sTo !== sFrom) {
      addPort(top.get(sTo)!.iface, "inputs", type);
      top.get(sTo)!.inputs[port] = source;
      dst.inputs[port] = { outer: port };
    } else dst.inputs[port] = source;
    wires[`${sTo ? `${sTo}.${to}` : to}.${port}`] = { volume, ...extra };
  }

  const leaf = (b: Box): SgNode =>
    b.kind === "agent" ? { id: b.id, name: b.name, role: b.role, iface: b.iface, behaviour: { kind: "agent", agentId: `${app}.${b.id}` } } : { id: b.id, name: b.name, role: b.role, iface: b.iface, behaviour: { kind: "opaque" } };
  const graphOf = (boxes: Map<string, Box>, outer: Interface, outputs: Record<string, SgTap>): SgGraph => ({
    outer,
    nodes: [...boxes.values()].map((b) =>
      inner.has(b.id) && boxes === top ? { id: b.id, name: b.name, role: b.role, iface: b.iface, expansion: graphOf(inner.get(b.id)!, b.iface, taps.get(b.id)!) } : leaf(b)
    ),
    inputs: Object.fromEntries([...boxes.values()].filter((b) => Object.keys(b.inputs).length > 0).map((b) => [b.id, b.inputs])),
    outputs
  });
  return { graph: graphOf(top, emptyInterface(), {}), nodes, wires };
}

/** Each app's system graph, published: its version id is the hash of its content, as the store computes it. */
export async function appSystems(): Promise<OrgSystem[]> {
  const out: OrgSystem[] = [];
  for (const [app] of APPS) {
    const { graph, nodes, wires } = appSystemGraph(app);
    if (graph.nodes.length === 0) continue;
    const { versionId } = await systemVersionIds({ graph, templates: {} });
    out.push({ root: appUrn(app), app, versionId, graph, nodes, wires });
  }
  return out;
}

/** Mandates: a person grants an agent its authority through Govern. */
const MANDATES: Array<[person: string, agent: string, volume: number]> = [
  ["p-ana", I("operate", "planner"), 6],
  ["p-ben", I("company-os", "scribe"), 4],
  ["p-chen", I("cadre", "ops"), 12],
  ["p-dara", I("scalar", "sdr"), 10],
  ["p-eli", I("marketer", "campaigner"), 5],
  ["p-fay", I("everest", "triage"), 8],
  ["p-gus", I("everest", "resolver"), 8],
  ["p-hana", I("symbolic", "builder"), 9],
  ["p-ivo", I("cadre", "research"), 6]
];

/** Claims: claimant, grader, and how many a week. Claims are graded outside the loop that made them. */
const CLAIMS: Array<[id: string, app: string, claimant: string, grader: string, volume: number]> = [
  ["c-ship", "symbolic", I("symbolic", "builder"), I("symbolic", "shiptruth"), 27],
  ["c-variant", "pipes", I("pipes", "grader"), I("govern", "audit"), 5],
  ["c-tasks", "cadre", I("cadre", "ops"), I("govern", "audit"), 3],
  ["c-enrich", "scalar", I("scalar", "enricher"), I("govern", "audit"), 2]
];

/** Wires between apps and with people: org-level wires between the apps' system graphs. */
const EDGES: Array<[payload: Payload, from: string, to: string, port: string, volume: number, extra?: Extra, item?: string]> = [
  // Hand-offs between agents in different apps.
  ["mandate", I("everest", "triage"), I("cadre", "support"), "escalate", 25, { polarity: "+", capacity: 30 }],
  ["mandate", I("operate", "planner"), I("cadre", "ops"), "assign", 30, { polarity: "+", capacity: 40 }],
  // Strategy into operations.
  ["signal", person("p-ana"), I("operate", "goal"), "objectives", 2, { polarity: "+" }, "goals"],
  ["signal", person("p-ana"), I("govern", "policy"), "policy", 1, {}, "rules"],
  ["signal", person("p-ben"), I("company-os", "sop"), "sops", 3, {}, "sops"],
  ["signal", I("company-os", "sop"), I("pipes", "workflow"), "sops", 3, {}, "sops"],
  // Other help drains the support backlog too.
  ["material", I("cadre", "support"), I("everest", "backlog"), "assisted", 22, { polarity: "-", delay: 1 }, "tickets"],
  // Growth: campaigns build an audience, replies feed the SDR, deals fund campaigns (reinforcing, slow).
  ["signal", I("marketer", "audience"), I("scalar", "sdr"), "replies", 35, { polarity: "+", delay: 2 }, "leads"],
  ["signal", I("scalar", "pipeline"), I("marketer", "campaigner"), "budget", 4, { polarity: "+", delay: 30 }, "deals"],
  // Approvals: the queue pulls a person in; decisions drain it (balancing, with a delay).
  ["level", I("operate", "approval_queue"), person("p-chen"), "waiting", 24, { polarity: "+" }, "approvals"],
  ["material", person("p-chen"), I("operate", "approval_queue"), "answered", 22, { polarity: "-", delay: 1, capacity: 25 }, "approvals"],
  ["material", I("govern", "held_calls"), I("operate", "approval_queue"), "held", 24, { polarity: "+" }, "approvals"],
  // Runaway: open tasks load the ops teammate, who files follow-ups (reinforcing).
  ["level", I("operate", "open_tasks"), I("cadre", "ops"), "load", 60, { polarity: "+", capacity: 50 }, "tasks"],
  ["material", I("cadre", "ops"), I("operate", "open_tasks"), "follow-ups", 16, { polarity: "+", delay: 3 }, "tasks"]
];

const MANIFESTS: ManifestLite[] = [
  { appId: "govern", name: "Govern", events: { publishes: ["com.admetos.govern.call_approval.requested", "com.admetos.govern.call_approval.decided", "com.admetos.govern.mandate.granted"], subscribes: ["com.admetos.operate.task.approved", "com.admetos.symbolic.claim.graded", "com.admetos.pipes.claim.made"] }, tools: [{ name: "decide", effect: "read" }] },
  { appId: "company-os", name: "Company OS", events: { publishes: ["com.admetos.company-os.sop.updated"], subscribes: ["com.admetos.scalar.deal.won", "com.admetos.symbolic.release.shipped", "com.admetos.pipes.system.version_promoted"] }, tools: [] },
  { appId: "stored", name: "Stored", events: { publishes: [], subscribes: [] }, tools: [{ name: "recall", effect: "read" }, { name: "remember", effect: "write" }] },
  { appId: "pipes", name: "Pipes", events: { publishes: ["com.admetos.pipes.claim.made", "com.admetos.pipes.system.version_promoted"], subscribes: ["com.admetos.operate.task.completed", "com.admetos.govern.call_approval.decided", "com.admetos.govern.mandate.granted", "com.admetos.company-os.sop.updated", "com.admetos.cadre.run.completed"] }, tools: [] },
  { appId: "operate", name: "Operate", events: { publishes: ["com.admetos.operate.task.created", "com.admetos.operate.task.completed", "com.admetos.operate.task.approved"], subscribes: ["com.admetos.tellme.response.submitted", "com.admetos.podium.action_item.created", "com.admetos.govern.call_approval.requested", "com.admetos.govern.call_approval.decided", "com.admetos.scalar.deal.won", "com.admetos.everest.ticket.opened", "com.admetos.cadre.run.completed"] }, tools: [{ name: "create_task", effect: "write" }] },
  { appId: "podium", name: "Podium", events: { publishes: ["com.admetos.podium.action_item.created"], subscribes: [] }, tools: [] },
  { appId: "scalar", name: "Scalar", events: { publishes: ["com.admetos.scalar.contact.created", "com.admetos.scalar.deal.won"], subscribes: ["com.admetos.tellme.response.submitted", "com.admetos.marketer.lead.replied"] }, tools: [{ name: "find_socials", effect: "read" }] },
  { appId: "marketer", name: "Marketer", events: { publishes: ["com.admetos.marketer.lead.replied"], subscribes: ["com.admetos.scalar.contact.created"] }, tools: [{ name: "send_campaign", effect: "external" }] },
  { appId: "tellme", name: "TellMe", events: { publishes: ["com.admetos.tellme.response.submitted"], subscribes: ["com.admetos.everest.ticket.resolved"] }, tools: [] },
  { appId: "everest", name: "Everest", events: { publishes: ["com.admetos.everest.ticket.opened", "com.admetos.everest.ticket.resolved"], subscribes: ["com.admetos.symbolic.release.shipped"] }, tools: [{ name: "reply", effect: "external" }] },
  { appId: "symbolic", name: "Symbolic", events: { publishes: ["com.admetos.symbolic.claim.graded", "com.admetos.symbolic.release.shipped"], subscribes: ["com.admetos.operate.task.created"] }, tools: [{ name: "open_pr", effect: "write" }] },
  { appId: "cadre", name: "Cadre", events: { publishes: ["com.admetos.cadre.run.completed"], subscribes: ["com.admetos.operate.task.created", "com.admetos.govern.mandate.granted", "com.admetos.company-os.sop.updated"] }, tools: [] }
];

const B = (appId: string, eventType: string, role: Binding["role"], nodeId: string): Binding => ({ appId, eventType, role, node: nodeId });
const BINDINGS: Binding[] = [
  B("tellme", "com.admetos.tellme.response.submitted", "publish", I("tellme", "response")),
  B("tellme", "com.admetos.everest.ticket.resolved", "subscribe", I("tellme", "intake")),
  B("scalar", "com.admetos.tellme.response.submitted", "subscribe", I("scalar", "unverified")),
  B("scalar", "com.admetos.marketer.lead.replied", "subscribe", I("scalar", "sdr")),
  B("scalar", "com.admetos.scalar.contact.created", "publish", I("scalar", "contact")),
  B("scalar", "com.admetos.scalar.deal.won", "publish", I("scalar", "pipeline")),
  B("marketer", "com.admetos.scalar.contact.created", "subscribe", I("marketer", "campaigner")),
  B("marketer", "com.admetos.marketer.lead.replied", "publish", I("marketer", "audience")),
  B("operate", "com.admetos.tellme.response.submitted", "subscribe", I("operate", "open_tasks")),
  B("operate", "com.admetos.podium.action_item.created", "subscribe", I("operate", "open_tasks")),
  B("operate", "com.admetos.everest.ticket.opened", "subscribe", I("operate", "open_tasks")),
  B("operate", "com.admetos.scalar.deal.won", "subscribe", I("operate", "planner")),
  B("operate", "com.admetos.cadre.run.completed", "subscribe", I("operate", "open_tasks")),
  B("operate", "com.admetos.govern.call_approval.requested", "subscribe", I("operate", "approval_queue")),
  B("operate", "com.admetos.govern.call_approval.decided", "subscribe", I("operate", "approval_queue")),
  B("operate", "com.admetos.operate.task.created", "publish", I("operate", "open_tasks")),
  B("operate", "com.admetos.operate.task.completed", "publish", I("operate", "open_tasks")),
  B("operate", "com.admetos.operate.task.approved", "publish", I("operate", "approval_queue")),
  B("podium", "com.admetos.podium.action_item.created", "publish", I("podium", "action_item")),
  B("govern", "com.admetos.govern.call_approval.requested", "publish", I("govern", "held_calls")),
  B("govern", "com.admetos.govern.call_approval.decided", "publish", I("govern", "decide")),
  B("govern", "com.admetos.govern.mandate.granted", "publish", I("govern", "policy")),
  B("govern", "com.admetos.operate.task.approved", "subscribe", I("govern", "decide")),
  B("govern", "com.admetos.symbolic.claim.graded", "subscribe", I("govern", "audit")),
  B("govern", "com.admetos.pipes.claim.made", "subscribe", I("govern", "audit")),
  B("everest", "com.admetos.everest.ticket.opened", "publish", I("everest", "backlog")),
  B("everest", "com.admetos.everest.ticket.resolved", "publish", I("everest", "resolver")),
  B("everest", "com.admetos.symbolic.release.shipped", "subscribe", I("everest", "backlog")),
  B("symbolic", "com.admetos.symbolic.claim.graded", "publish", I("symbolic", "shiptruth")),
  B("symbolic", "com.admetos.symbolic.release.shipped", "publish", I("symbolic", "shiptruth")),
  B("symbolic", "com.admetos.operate.task.created", "subscribe", I("symbolic", "builder")),
  B("pipes", "com.admetos.pipes.claim.made", "publish", I("pipes", "grader")),
  B("pipes", "com.admetos.pipes.system.version_promoted", "publish", I("pipes", "workflow")),
  B("pipes", "com.admetos.operate.task.completed", "subscribe", I("pipes", "variants")),
  B("pipes", "com.admetos.cadre.run.completed", "subscribe", I("pipes", "variants")),
  B("pipes", "com.admetos.company-os.sop.updated", "subscribe", I("pipes", "workflow")),
  B("pipes", "com.admetos.govern.mandate.granted", "subscribe", I("pipes", "grader")),
  B("pipes", "com.admetos.govern.call_approval.decided", "subscribe", I("pipes", "grader")),
  B("company-os", "com.admetos.company-os.sop.updated", "publish", I("company-os", "sop")),
  B("company-os", "com.admetos.scalar.deal.won", "subscribe", I("company-os", "scribe")),
  B("company-os", "com.admetos.symbolic.release.shipped", "subscribe", I("company-os", "scribe")),
  B("company-os", "com.admetos.pipes.system.version_promoted", "subscribe", I("company-os", "scribe")),
  B("cadre", "com.admetos.operate.task.created", "subscribe", I("cadre", "ops")),
  B("cadre", "com.admetos.govern.mandate.granted", "subscribe", I("cadre", "ops")),
  B("cadre", "com.admetos.company-os.sop.updated", "subscribe", I("cadre", "research")),
  B("cadre", "com.admetos.cadre.run.completed", "publish", I("cadre", "ops"))
];

const EVENT_COUNTS: Array<[string, string, number]> = [
  ["tellme", "com.admetos.tellme.response.submitted", 130],
  ["podium", "com.admetos.podium.action_item.created", 22],
  ["operate", "com.admetos.operate.task.created", 95],
  ["operate", "com.admetos.operate.task.completed", 88],
  ["operate", "com.admetos.operate.task.approved", 20],
  ["govern", "com.admetos.govern.call_approval.requested", 24],
  ["govern", "com.admetos.govern.call_approval.decided", 22],
  ["govern", "com.admetos.govern.mandate.granted", 2],
  ["scalar", "com.admetos.scalar.contact.created", 50],
  ["scalar", "com.admetos.scalar.deal.won", 4],
  ["marketer", "com.admetos.marketer.lead.replied", 35],
  ["everest", "com.admetos.everest.ticket.opened", 95],
  ["everest", "com.admetos.everest.ticket.resolved", 88],
  ["symbolic", "com.admetos.symbolic.claim.graded", 27],
  ["symbolic", "com.admetos.symbolic.release.shipped", 6],
  ["pipes", "com.admetos.pipes.claim.made", 5],
  ["pipes", "com.admetos.pipes.system.version_promoted", 1],
  ["company-os", "com.admetos.company-os.sop.updated", 3],
  ["cadre", "com.admetos.cadre.run.completed", 70]
];

const CALLS: Array<[string, string, string, number]> = [
  [I("cadre", "ops"), "operate", "create_task", 40],
  [I("podium", "notetaker"), "operate", "create_task", 22],
  [I("cadre", "research"), "stored", "recall", 120],
  [I("everest", "triage"), "stored", "recall", 80],
  [I("scalar", "sdr"), "stored", "recall", 45],
  [I("operate", "planner"), "stored", "remember", 15],
  [I("cadre", "research"), "stored", "remember", 30],
  [I("cadre", "support"), "everest", "reply", 60],
  [I("everest", "resolver"), "everest", "reply", 70],
  [I("marketer", "campaigner"), "marketer", "send_campaign", 8],
  [I("cadre", "ops"), "govern", "decide", 24]
];

const LINEAGE: Array<[string, string, string, number, number]> = [
  ["everest", "com.admetos.everest.ticket.opened", "operate", 95, 0.2],
  ["podium", "com.admetos.podium.action_item.created", "operate", 22, 0.1],
  ["operate", "com.admetos.operate.task.created", "cadre", 60, 0.5],
  ["govern", "com.admetos.govern.call_approval.requested", "operate", 24, 0.05],
  ["tellme", "com.admetos.tellme.response.submitted", "scalar", 60, 0.3],
  ["scalar", "com.admetos.scalar.contact.created", "marketer", 40, 2],
  ["marketer", "com.admetos.marketer.lead.replied", "scalar", 35, 1],
  ["everest", "com.admetos.everest.ticket.resolved", "tellme", 88, 1]
];

export async function demoParts(workspaceId: string = DEMO_WORKSPACE): Promise<OrgGraphParts> {
  const systems = await appSystems();
  const version = new Map(systems.map((s) => [s.app, s.versionId]));
  const path = new Map(PRIMS.map((p) => [`${p[0]}/${p[2]}`, p[4] ? `${p[4]}.${p[2]}` : p[2]]));
  const R = (ref: string): string => {
    if (!ref.startsWith("@")) return ref;
    const key = ref.slice(1);
    const app = key.slice(0, key.indexOf("/"));
    const p = path.get(key);
    if (!p || !version.has(app)) throw new Error(`Fixture reference ${ref} names nothing.`);
    return systemNodeUrn(version.get(app)!, p);
  };
  const nameOf = (ref: string) => PRIMS.find((p) => `@${p[0]}/${p[2]}` === ref)?.[3] ?? ref;

  const nodes: OrgNode[] = ORG_ROWS.map(([kind, id, name, parent, vsm]) => ({ id, kind, name, app: kind === "person" ? "accounts" : "pipes", parent, vsm, iface: emptyInterface() }));
  const edges: OrgEdge[] = [];
  const wire = (payload: Payload, from: string, to: string, port: string, volume: number, extra: Extra = {}, item = "items"): void => {
    const type = portType(payload, port, item);
    const source = payload === "mandate" ? "mandate" : payload === "verdict" ? "claim" : "model";
    edges.push({ id: wireId(type.kind, R(from), R(to), port), kind: type.kind, from: R(from), fromPort: port, to: R(to), toPort: port, type, source, volume, observed: true, ...extra });
  };
  for (const [p, agent, volume] of MANDATES) {
    const mandate = urn("govern", "mandate", `m-${p.slice(2)}`);
    nodes.push({ id: mandate, kind: "mandate", name: `Mandate: ${nameOf(agent)}`, app: "govern", parent: P("govern"), vsm: "s3", iface: emptyInterface() });
    wire("mandate", person(p), mandate, "grant", volume);
    wire("mandate", mandate, agent, "mandate", volume);
  }
  for (const [id, app, claimant, grader, volume] of CLAIMS) {
    const claim = urn(app, "claim", id);
    nodes.push({ id: claim, kind: "claim", name: `Claims by ${nameOf(claimant)}`, app, parent: P("govern"), vsm: "s3_audit", iface: emptyInterface() });
    wire("verdict", claimant, claim, "claim", volume);
    wire("verdict", claim, grader, "grade", volume);
  }
  for (const [payload, from, to, port, volume, extra, item] of EDGES) wire(payload, from, to, port, volume, extra, item);

  const observations: Observation[] = [
    ...EVENT_COUNTS.map(([appId, eventType, count]): Observation => ({ workspaceId, kind: "event", appId, eventType, count })),
    ...CALLS.map(([from, appId, tool, count]): Observation => ({ workspaceId, kind: "call", from: R(from), appId, tool, count })),
    ...LINEAGE.map(([causeApp, causeType, effectApp, count, meanDelayDays]): Observation => ({ workspaceId, kind: "lineage", causeApp, causeType, effectApp, count, meanDelayDays })),
    // Another workspace's counts, which must never reach this graph.
    { workspaceId: workspaceId === OTHER_WORKSPACE ? "ws_third" : OTHER_WORKSPACE, kind: "event", appId: "operate", eventType: "com.admetos.operate.task.created", count: 99999 }
  ];
  return {
    workspaceId,
    asOf: AS_OF,
    manifests: MANIFESTS,
    structure: {
      systems,
      nodes,
      edges,
      bindings: BINDINGS.map((b) => ({ ...b, node: R(b.node) })),
      roles: Object.fromEntries(APPS.map(([id, , role]) => [id, role]))
    },
    observations
  };
}

/**
 * The mock-mode source: the demo organization, keyed to whichever workspace
 * asks, with one planted observation from another workspace that the builder
 * must drop.
 */
export const fixtureSource: OrgGraphSource = {
  name: "fixture",
  async load(workspaceId: string): Promise<OrgGraphParts> {
    return demoParts(workspaceId);
  }
};
