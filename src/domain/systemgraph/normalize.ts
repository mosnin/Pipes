import { WIRE_KINDS, type Dimensions, type Interface, type PortType, type Schema, type WireKind } from "./ports";
import type { Behaviour, InstanceRef, SgGraph, SgNode, SgSource, SgTap, VsmRole } from "./recursion";
import type { Template } from "./templates";
import type { SystemGraphContent } from "./version";

/**
 * Reads a system graph sent by a person or an agent. It refuses anything it
 * does not understand rather than guess, names the first field it could not
 * read, and keeps only the fields it knows, so stored content has one shape.
 * Meaning (wiring rules, references, cycles) is checked afterwards by
 * `validateGraph`; this only makes sure the shape is safe to check.
 */

export const GRAPH_LIMITS = { nodesPerLevel: 400, depth: 12, ports: 64, templates: 50, bytes: 512 * 1024, name: 120 } as const;

export class ShapeError extends Error {}

const fail = (path: string, what: string): never => {
  throw new ShapeError(`${path} ${what}.`);
};
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, path: string, max: number = GRAPH_LIMITS.name): string => (typeof v === "string" && v.trim().length > 0 && v.length <= max ? v : fail(path, `must be text of 1 to ${max} characters`));
const list = (v: unknown, path: string, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : fail(path, `must be a list of at most ${max}`));
const record = (v: unknown, path: string): Record<string, unknown> => (isObject(v) ? v : fail(path, "must be an object"));

function schema(v: unknown, path: string, depth = 0): Schema {
  const o = record(v, path);
  if (depth > 6) fail(path, "nests too deeply");
  switch (o.type) {
    case "number":
    case "boolean":
      return { type: o.type };
    case "label":
      return { type: "label", values: list(o.values, `${path}.values`, 64).map((x, i) => text(x, `${path}.values[${i}]`)) };
    case "record":
      return { type: "record", fields: Object.fromEntries(Object.entries(record(o.fields, `${path}.fields`)).slice(0, 64).map(([k, s]) => [k, schema(s, `${path}.fields.${k}`, depth + 1)])) };
    case "event":
      return { type: "event", eventType: text(o.eventType, `${path}.eventType`) };
    default:
      return fail(`${path}.type`, "must be number, boolean, label, record or event");
  }
}

function dims(v: unknown, path: string): Dimensions {
  const o = record(v ?? {}, path);
  const out: Record<string, number> = {};
  for (const [k, p] of Object.entries(o).slice(0, 16)) {
    if (!/^[a-z_][a-z0-9_]*$/.test(k) || typeof p !== "number" || !Number.isFinite(p)) fail(`${path}.${k}`, "must be a base unit with a finite power");
    if (p !== 0) out[k] = p as number;
  }
  return out;
}

function port(v: unknown, path: string): PortType {
  const o = record(v, path);
  if (!WIRE_KINDS.includes(o.kind as WireKind)) fail(`${path}.kind`, `must be one of ${WIRE_KINDS.join(", ")}`);
  return { name: text(o.name, `${path}.name`, 64), kind: o.kind as WireKind, unit: dims(o.unit, `${path}.unit`), schema: schema(o.schema, `${path}.schema`), ...(o.drain === undefined ? {} : o.drain === true ? { drain: true as const } : fail(`${path}.drain`, "must be true when present")) };
}

function iface(v: unknown, path: string): Interface {
  const o = record(v, path);
  return { inputs: list(o.inputs ?? [], `${path}.inputs`, GRAPH_LIMITS.ports).map((p, i) => port(p, `${path}.inputs[${i}]`)), outputs: list(o.outputs ?? [], `${path}.outputs`, GRAPH_LIMITS.ports).map((p, i) => port(p, `${path}.outputs[${i}]`)) };
}

const ROLES: readonly VsmRole[] = ["s1", "s2", "s3", "s3_audit", "s4", "s5"];

function behaviour(v: unknown, path: string): Behaviour {
  const o = record(v, path);
  switch (o.kind) {
    case "opaque":
      return { kind: "opaque" };
    case "workflow":
      return { kind: "workflow", workflowId: text(o.workflowId, `${path}.workflowId`), ...(o.versionId !== undefined ? { versionId: text(o.versionId, `${path}.versionId`) } : {}) };
    case "agent":
      return { kind: "agent", agentId: text(o.agentId, `${path}.agentId`) };
    case "external":
      return { kind: "external", product: text(o.product, `${path}.product`) };
    case "dynamics":
      // The model is checked by the dynamics layer when it runs; here it only has to be a system node.
      if (!isObject(o.model) || o.model.kind !== "system") fail(`${path}.model`, "must be a dynamics system node");
      return { kind: "dynamics", model: o.model as never };
    default:
      return fail(`${path}.kind`, "must be opaque, workflow, agent, external or dynamics");
  }
}

function instance(v: unknown, path: string): InstanceRef {
  const o = record(v, path);
  const template = text(o.template, `${path}.template`, 64);
  if (o.minus !== undefined) {
    if (!Number.isInteger(o.minus) || (o.minus as number) < 0 || (o.minus as number) > GRAPH_LIMITS.depth) fail(`${path}.minus`, "must be a whole number");
    return { template, minus: o.minus as number };
  }
  if (!Number.isInteger(o.depth) || (o.depth as number) < 0 || (o.depth as number) > GRAPH_LIMITS.depth) fail(`${path}.depth`, `must be a whole number from 0 to ${GRAPH_LIMITS.depth}`);
  return { template, depth: o.depth as number };
}

function source(v: unknown, path: string): SgSource {
  const o = record(v, path);
  if (o.outer !== undefined) return { outer: text(o.outer, `${path}.outer`, 64) };
  return { node: text(o.node, `${path}.node`, 64), port: text(o.port, `${path}.port`, 64) };
}

function node(v: unknown, path: string, depth: number): SgNode {
  const o = record(v, path);
  const base = { id: text(o.id, `${path}.id`, 64), name: text(o.name, `${path}.name`), iface: iface(o.iface, `${path}.iface`), ...(o.role !== undefined ? { role: ROLES.includes(o.role as VsmRole) ? (o.role as VsmRole) : fail(`${path}.role`, `must be one of ${ROLES.join(", ")}`) } : {}) };
  const kinds = ["behaviour", "expansion", "ref", "instance"].filter((k) => o[k] !== undefined);
  if (kinds.length !== 1) fail(path, "must have exactly one of behaviour, expansion, ref or instance");
  if (o.behaviour !== undefined) return { ...base, behaviour: behaviour(o.behaviour, `${path}.behaviour`) };
  if (o.expansion !== undefined) return { ...base, expansion: graph(o.expansion, `${path}.expansion`, depth + 1) };
  if (o.ref !== undefined) return { ...base, ref: text(o.ref, `${path}.ref`, 64) };
  return { ...base, instance: instance(o.instance, `${path}.instance`) };
}

export function graph(v: unknown, path = "graph", depth = 0): SgGraph {
  if (depth > GRAPH_LIMITS.depth) fail(path, `nests deeper than ${GRAPH_LIMITS.depth} levels`);
  const o = record(v, path);
  const nodes = list(o.nodes ?? [], `${path}.nodes`, GRAPH_LIMITS.nodesPerLevel).map((n, i) => node(n, `${path}.nodes[${i}]`, depth));
  const inputs: Record<string, Record<string, SgSource>> = {};
  for (const [n, w] of Object.entries(record(o.inputs ?? {}, `${path}.inputs`))) inputs[n] = Object.fromEntries(Object.entries(record(w, `${path}.inputs.${n}`)).map(([p, s]) => [p, source(s, `${path}.inputs.${n}.${p}`)]));
  const outputs: Record<string, SgTap> = {};
  for (const [p, t] of Object.entries(record(o.outputs ?? {}, `${path}.outputs`))) {
    const s = source(t, `${path}.outputs.${p}`);
    if ("outer" in s) fail(`${path}.outputs.${p}`, "must read a node's output");
    outputs[p] = s as SgTap;
  }
  return { outer: iface(o.outer ?? {}, `${path}.outer`), nodes, inputs, outputs };
}

export function normalizeContent(input: unknown): SystemGraphContent {
  if (JSON.stringify(input ?? null).length > GRAPH_LIMITS.bytes) throw new ShapeError(`A system graph is at most ${GRAPH_LIMITS.bytes / 1024} KB.`);
  const o = record(input, "content");
  const templates: Record<string, Template> = {};
  for (const [id, t] of Object.entries(record(o.templates ?? {}, "templates")).slice(0, GRAPH_LIMITS.templates + 1)) {
    if (Object.keys(templates).length >= GRAPH_LIMITS.templates) fail("templates", `may hold at most ${GRAPH_LIMITS.templates}`);
    const r = record(t, `templates.${id}`);
    templates[id] = { id, name: text(r.name, `templates.${id}.name`), iface: iface(r.iface, `templates.${id}.iface`), base: behaviour(r.base, `templates.${id}.base`), body: graph(r.body, `templates.${id}.body`) };
  }
  return { graph: graph(o.graph), templates };
}
