import { DELAY_ORDERS, EDGE_KINDS, GRAPH_VERSION, LIMITS, METHODS, NODE_KINDS, POLARITIES, PORT_KINDS, type Annotation, type GraphEdge, type GraphNode, type Port, type SystemGraph, type TablePoint } from "./types";

/**
 * Reads a system graph from untrusted JSON. It refuses rather than repairs and
 * names every problem: an agent that sends a malformed graph learns why. This
 * checks shape only (kinds, ids, references, numbers); whether the model makes
 * sense as system dynamics is validate.ts's job.
 */

export const NODE_ID = /^[a-z][a-z0-9_]{0,63}$/;

type Result = { ok: true; graph: SystemGraph } | { ok: false; problems: string[] };

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : undefined);

function position(v: unknown) {
  return isObj(v) && finite(v.x) && finite(v.y) ? { x: v.x, y: v.y } : undefined;
}

export const DEFAULT_TIME = { start: 0, stop: 100, dt: 0.25, unit: "week" };

export function emptyGraph(): SystemGraph {
  return { version: GRAPH_VERSION, time: { ...DEFAULT_TIME }, method: "rk4", seed: 20261208, nodes: [], edges: [], annotations: [] };
}

export function normalizeGraph(input: unknown, depth = 0): Result {
  const problems: string[] = [];
  const at = depth ? `In a nested system: ` : "";
  const fail = (message: string) => problems.push(`${at}${message}`);
  if (!isObj(input)) return { ok: false, problems: ["A graph must be an object."] };
  if (depth > LIMITS.nesting) return { ok: false, problems: [`Systems nest at most ${LIMITS.nesting} deep.`] };
  if (input.version !== undefined && input.version !== GRAPH_VERSION) fail(`version must be ${GRAPH_VERSION}.`);

  const t = isObj(input.time) ? input.time : {};
  const time = {
    start: t.start === undefined ? DEFAULT_TIME.start : t.start,
    stop: t.stop === undefined ? DEFAULT_TIME.stop : t.stop,
    dt: t.dt === undefined ? DEFAULT_TIME.dt : t.dt,
    unit: t.unit === undefined ? DEFAULT_TIME.unit : t.unit
  };
  if (!finite(time.start) || !finite(time.stop) || !finite(time.dt)) fail("time.start, time.stop and time.dt must be numbers.");
  else {
    if (!(time.dt > 0)) fail("time.dt must be above zero.");
    if (!(time.stop > time.start)) fail("time.stop must be after time.start.");
    else if (time.dt > 0 && (time.stop - time.start) / time.dt > LIMITS.steps) fail(`A run is at most ${LIMITS.steps} steps: raise dt or shorten the horizon.`);
  }
  if (typeof time.unit !== "string" || !/^[a-z][a-z_]{0,31}$/.test(time.unit)) fail("time.unit must be a single word, such as week.");
  const method = input.method ?? "rk4";
  if (!METHODS.includes(method as never)) fail(`method must be ${METHODS.join(" or ")}.`);
  const seed = input.seed ?? 20261208;
  if (!Number.isInteger(seed)) fail("seed must be an integer.");

  const rawNodes = Array.isArray(input.nodes) ? input.nodes : input.nodes === undefined ? [] : null;
  const rawEdges = Array.isArray(input.edges) ? input.edges : input.edges === undefined ? [] : null;
  const rawNotes = Array.isArray(input.annotations) ? input.annotations : input.annotations === undefined ? [] : null;
  if (!rawNodes) fail("nodes must be a list.");
  if (!rawEdges) fail("edges must be a list.");
  if (!rawNotes) fail("annotations must be a list.");
  if (rawNodes && rawNodes.length > LIMITS.nodes) fail(`A graph holds at most ${LIMITS.nodes} nodes.`);
  if (rawEdges && rawEdges.length > LIMITS.edges) fail(`A graph holds at most ${LIMITS.edges} links.`);

  const nodes: GraphNode[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of (rawNodes ?? []).slice(0, LIMITS.nodes).entries()) {
    if (!isObj(raw)) {
      fail(`Node ${i + 1} must be an object.`);
      continue;
    }
    const id = raw.id;
    if (typeof id !== "string" || !NODE_ID.test(id)) {
      fail(`Node ${i + 1}: id must be lowercase letters, digits and underscores, starting with a letter.`);
      continue;
    }
    if (ids.has(id)) fail(`Two nodes share the id ${id}.`);
    ids.add(id);
    const base = { id, name: text(raw.name, 120)?.trim() || id, ...(position(raw.position) ? { position: position(raw.position) } : {}), ...(text(raw.note, 1000) ? { note: text(raw.note, 1000) } : {}) };
    const unit = raw.unit === undefined ? undefined : text(raw.unit, 80);
    if (raw.unit !== undefined && unit === undefined) fail(`${id}: unit must be text.`);
    const withUnit = unit !== undefined && unit.trim() ? { unit: unit.trim() } : {};
    const expr = (field: string) => {
      const v = raw[field];
      if (typeof v === "number" && Number.isFinite(v)) return String(v);
      if (typeof v !== "string" || !v.trim()) {
        fail(`${id}: ${field} is required.`);
        return "0";
      }
      if (v.length > LIMITS.expression) fail(`${id}: ${field} is too long.`);
      return v.trim();
    };
    switch (raw.kind) {
      case "stock":
        nodes.push({ ...base, kind: "stock", ...withUnit, initial: expr("initial"), ...(raw.nonNegative === true ? { nonNegative: true } : {}) });
        break;
      case "flow":
        nodes.push({ ...base, kind: "flow", ...withUnit, equation: expr("equation"), ...(raw.nonNegative === true ? { nonNegative: true } : {}) });
        break;
      case "auxiliary": {
        let table: TablePoint[] | undefined;
        if (raw.table !== undefined) {
          const pts = Array.isArray(raw.table) ? raw.table : [];
          const ok = pts.length >= 2 && pts.length <= 64 && pts.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]));
          if (!ok) fail(`${id}: a table is 2 to 64 [x, y] number pairs.`);
          else {
            table = pts.map((p) => [p[0], p[1]] as TablePoint);
            if (table.some((p, k) => k > 0 && p[0] <= table![k - 1][0])) fail(`${id}: table x values must strictly increase.`);
          }
        }
        nodes.push({ ...base, kind: "auxiliary", ...withUnit, equation: expr("equation"), ...(table ? { table } : {}) });
        break;
      }
      case "constant":
        if (!finite(raw.value)) fail(`${id}: a constant's value must be a number.`);
        nodes.push({ ...base, kind: "constant", ...withUnit, value: finite(raw.value) ? raw.value : 0 });
        break;
      case "cloud":
        nodes.push({ ...base, kind: "cloud" });
        break;
      case "agent": {
        const b = raw.binding;
        let binding: { workflowId: string; nodeId?: string } | undefined;
        if (b !== undefined) {
          if (!isObj(b) || typeof b.workflowId !== "string" || !b.workflowId || (b.nodeId !== undefined && typeof b.nodeId !== "string")) fail(`${id}: binding is { workflowId, nodeId? }.`);
          else binding = { workflowId: b.workflowId.slice(0, 120), ...(typeof b.nodeId === "string" ? { nodeId: b.nodeId.slice(0, 120) } : {}) };
        }
        nodes.push({ ...base, kind: "agent", ...withUnit, rule: expr("rule"), ...(binding ? { binding } : {}) });
        break;
      }
      case "system": {
        const ports: Port[] = [];
        const portIds = new Set<string>();
        for (const p of Array.isArray(raw.ports) ? raw.ports : []) {
          if (!isObj(p) || typeof p.id !== "string" || !NODE_ID.test(p.id) || !PORT_KINDS.includes(p.kind as never) || typeof p.binds !== "string") {
            fail(`${id}: each port is { id, kind: ${PORT_KINDS.join("|")}, name, binds, unit? }.`);
            continue;
          }
          if (portIds.has(p.id)) fail(`${id}: two ports share the id ${p.id}.`);
          portIds.add(p.id);
          ports.push({ id: p.id, kind: p.kind as Port["kind"], name: text(p.name, 80) || p.id, binds: p.binds, ...(typeof p.unit === "string" && p.unit.trim() ? { unit: p.unit.trim() } : {}) });
        }
        if (raw.ports !== undefined && !Array.isArray(raw.ports)) fail(`${id}: ports must be a list.`);
        let graph: SystemGraph | undefined;
        if (raw.graph !== undefined) {
          const inner = normalizeGraph(raw.graph, depth + 1);
          if (!inner.ok) for (const p of inner.problems) fail(`${id}: ${p}`);
          else {
            graph = inner.graph;
            const innerIds = new Set(graph.nodes.map((n) => n.id));
            for (const p of ports) if (!innerIds.has(p.binds)) fail(`${id}: port ${p.id} binds ${p.binds}, which is not in its graph.`);
          }
        }
        nodes.push({ ...base, kind: "system", ports, ...(graph ? { graph } : {}) });
        break;
      }
      default:
        fail(`${id}: kind must be one of ${NODE_KINDS.join(", ")}.`);
    }
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: GraphEdge[] = [];
  const edgeIds = new Set<string>();
  for (const [i, raw] of (rawEdges ?? []).slice(0, LIMITS.edges).entries()) {
    if (!isObj(raw)) {
      fail(`Link ${i + 1} must be an object.`);
      continue;
    }
    const id = typeof raw.id === "string" && NODE_ID.test(raw.id) ? raw.id : null;
    if (!id) {
      fail(`Link ${i + 1}: id must be lowercase letters, digits and underscores.`);
      continue;
    }
    if (edgeIds.has(id)) fail(`Two links share the id ${id}.`);
    edgeIds.add(id);
    if (!EDGE_KINDS.includes(raw.kind as never)) fail(`${id}: kind must be material or information.`);
    const from = typeof raw.from === "string" ? byId.get(raw.from) : undefined;
    const to = typeof raw.to === "string" ? byId.get(raw.to) : undefined;
    if (!from) fail(`${id}: from must name a node in this graph.`);
    if (!to) fail(`${id}: to must name a node in this graph.`);
    if (from && to && from.id === to.id) fail(`${id}: a link cannot start and end on the same node.`);
    const portOn = (node: GraphNode | undefined, port: unknown, side: string) => {
      if (port === undefined) {
        if (node?.kind === "system") fail(`${id}: ${side} is a system, so name its port (${side}Port).`);
        return undefined;
      }
      if (node?.kind !== "system" || typeof port !== "string" || !node.ports.some((p) => p.id === port)) {
        fail(`${id}: ${side}Port must name a port on a system node.`);
        return undefined;
      }
      return port;
    };
    const fromPort = portOn(from, raw.fromPort, "from");
    const toPort = portOn(to, raw.toPort, "to");
    if (raw.polarity !== undefined && !POLARITIES.includes(raw.polarity as never)) fail(`${id}: polarity must be +, - or ?.`);
    let delay: GraphEdge["delay"];
    if (raw.delay !== undefined && raw.delay !== null) {
      const d = raw.delay;
      if (!isObj(d) || !DELAY_ORDERS.includes(d.order as never) || !finite(d.time) || !(d.time > 0)) fail(`${id}: delay is { order: 1, 3 or "pipeline", time above zero }.`);
      else delay = { order: d.order as 1, time: d.time };
    }
    if (from && to)
      edges.push({
        id,
        kind: raw.kind === "material" ? "material" : "information",
        from: from.id,
        to: to.id,
        ...(fromPort ? { fromPort } : {}),
        ...(toPort ? { toPort } : {}),
        ...(raw.polarity !== undefined && POLARITIES.includes(raw.polarity as never) ? { polarity: raw.polarity as GraphEdge["polarity"] } : {}),
        ...(delay ? { delay } : {})
      });
  }

  const annotations: Annotation[] = [];
  for (const raw of rawNotes ?? []) {
    if (!isObj(raw) || typeof raw.id !== "string" || !NODE_ID.test(raw.id)) {
      fail("Each annotation needs an id.");
      continue;
    }
    if (raw.kind === "loop") {
      const loopNodes = Array.isArray(raw.nodes) ? raw.nodes.filter((n): n is string => typeof n === "string") : [];
      if (loopNodes.length < 1 || loopNodes.some((n) => !byId.has(n))) fail(`${raw.id}: a loop annotation lists the nodes on the loop.`);
      annotations.push({ id: raw.id, kind: "loop", name: text(raw.name, 60) || raw.id, nodes: loopNodes, ...(raw.polarity === "R" || raw.polarity === "B" ? { polarity: raw.polarity } : {}), ...(position(raw.position) ? { position: position(raw.position) } : {}) });
    } else if (raw.kind === "archetype" && typeof raw.archetype === "string") {
      annotations.push({ id: raw.id, kind: "archetype", archetype: raw.archetype.slice(0, 60), ...(position(raw.position) ? { position: position(raw.position) } : {}) });
    } else fail(`${raw.id}: an annotation is a loop or an archetype.`);
  }

  if (problems.length) return { ok: false, problems: problems.slice(0, 50) };
  return {
    ok: true,
    graph: { version: GRAPH_VERSION, time: time as SystemGraph["time"], method: method as SystemGraph["method"], seed: seed as number, nodes, edges, annotations }
  };
}
