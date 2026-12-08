import { parseUnit } from "@/domain/dynamics/units";

/**
 * Ports and the typing rules for wires (spec docs/specs/system-graph-math.md,
 * section 1). A port type is a name, a kind, a unit as a dimension vector and a
 * value schema. Everything here is plain data, so diagrams can be stored and
 * compared as JSON.
 */

export const WIRE_KINDS = ["material", "information", "control", "evaluation"] as const;
export type WireKind = (typeof WIRE_KINDS)[number];

/** A unit as powers of base dimensions: `tasks/week` is { tasks: 1, week: -1 }. No zero powers. */
export type Dimensions = Readonly<Record<string, number>>;

export type Schema =
  | { type: "number" }
  | { type: "boolean" }
  | { type: "label"; values: readonly string[] }
  | { type: "record"; fields: Readonly<Record<string, Schema>> }
  | { type: "event"; eventType: string };

/**
 * `drain` marks a material input that takes material out rather than in: the
 * rate it is fed at is the rate the system loses, as an S1 outflow port does.
 * Only material inputs may carry it, and only an outer drain may feed it (P3).
 */
export type PortType = { name: string; kind: WireKind; unit: Dimensions; schema: Schema; drain?: true };

/** What a system takes in and gives out. Names are unique within each list. */
export type Interface = { inputs: readonly PortType[]; outputs: readonly PortType[] };

export type WireProblem = {
  code: "P1" | "P2" | "P3" | "unknown_port" | "missing_source" | "missing_output" | "duplicate_port" | "box_mismatch" | "material_unconsumed";
  severity: "error" | "warning";
  message: string;
};

const EPS = 1e-9;

export function dimensions(text: string): Dimensions | null {
  const parsed = parseUnit(text);
  if (!parsed) return null;
  return Object.fromEntries([...parsed].filter(([, v]) => Math.abs(v) > EPS).sort(([a], [b]) => a.localeCompare(b)));
}

export function sameDimensions(a: Dimensions, b: Dimensions): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > EPS) return false;
  return true;
}

/**
 * Whether an input declared with `input` accepts every value an output declared
 * with `output` can produce. Labels accept a subset of their values; records
 * accept any record that has at least their fields, each accepted in turn.
 */
export function accepts(input: Schema, output: Schema): boolean {
  if (input.type !== output.type) return false;
  switch (input.type) {
    case "number":
    case "boolean":
      return true;
    case "label": {
      const allowed = new Set(input.values);
      return (output as Extract<Schema, { type: "label" }>).values.every((v) => allowed.has(v));
    }
    case "record": {
      const fields = (output as Extract<Schema, { type: "record" }>).fields;
      return Object.entries(input.fields).every(([k, s]) => k in fields && accepts(s, fields[k]));
    }
    case "event":
      return input.eventType === (output as Extract<Schema, { type: "event" }>).eventType;
  }
}

/** Rule P1: a wire from `from` into `to` is legal only if kind and unit match and the schema is accepted. */
export function checkWire(from: PortType, to: PortType): string | null {
  if (from.kind !== to.kind) return `${from.name} carries ${from.kind} and ${to.name} takes ${to.kind}.`;
  if (!sameDimensions(from.unit, to.unit)) return `${from.name} is in ${formatDimensions(from.unit)} and ${to.name} takes ${formatDimensions(to.unit)}.`;
  if (!accepts(to.schema, from.schema)) return `${to.name} does not accept every value ${from.name} can send.`;
  return null;
}

export function formatDimensions(u: Dimensions): string {
  const entries = Object.entries(u).filter(([, v]) => Math.abs(v) > EPS).sort(([a], [b]) => a.localeCompare(b));
  if (!entries.length) return "dimensionless";
  const fmt = (k: string, v: number) => (v === 1 ? k : `${k}^${v}`);
  const num = entries.filter(([, v]) => v > 0).map(([k, v]) => fmt(k, v));
  const den = entries.filter(([, v]) => v < 0).map(([k, v]) => fmt(k, -v));
  return `${num.length ? num.join("*") : "1"}${den.length ? `/${den.join("/")}` : ""}`;
}

export function samePortType(a: PortType, b: PortType): boolean {
  return a.name === b.name && a.kind === b.kind && !a.drain === !b.drain && sameDimensions(a.unit, b.unit) && accepts(a.schema, b.schema) && accepts(b.schema, a.schema);
}

/** Two interfaces are the same when their port lists match in order. */
export function sameInterface(a: Interface, b: Interface): boolean {
  return (
    a.inputs.length === b.inputs.length &&
    a.outputs.length === b.outputs.length &&
    a.inputs.every((p, i) => samePortType(p, b.inputs[i])) &&
    a.outputs.every((p, i) => samePortType(p, b.outputs[i]))
  );
}

export function interfaceProblems(iface: Interface, where: string): WireProblem[] {
  const out: WireProblem[] = [];
  for (const [side, list] of [["input", iface.inputs], ["output", iface.outputs]] as const) {
    const seen = new Set<string>();
    for (const p of list) {
      if (seen.has(p.name)) out.push({ code: "duplicate_port", severity: "error", message: `${where} has two ${side} ports named ${p.name}.` });
      seen.add(p.name);
      if (p.drain && (side === "output" || p.kind !== "material")) out.push({ code: "P3", severity: "error", message: `Rule P3: ${where} ${side} ${p.name} is marked as a drain; only a material input can be one.` });
    }
  }
  return out;
}
