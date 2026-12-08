/**
 * The trace model (ADR 0006 decisions 1 to 3). A trace is one execution; an
 * observation is one step in it. Field names follow Langfuse, so its export
 * maps field for field; cost is integer micro-dollars, never a float.
 *
 * Only shape, timing, cost, level and binding are kept. Prompts, outputs,
 * arguments and any other payload stay in the system that produced them:
 * `normalizeObservation` copies the fields it knows and nothing else, so a
 * payload field can never reach storage by being passed along.
 */

export const OBSERVATION_TYPES = ["event", "span", "generation", "agent", "tool", "chain", "retriever", "evaluator", "embedding", "guardrail"] as const;
export type ObservationType = (typeof OBSERVATION_TYPES)[number];

export const LEVELS = ["DEBUG", "DEFAULT", "WARNING", "ERROR"] as const;
export type Level = (typeof LEVELS)[number];

export const SOURCES = ["pipes", "otlp", "langfuse"] as const;
export type Source = (typeof SOURCES)[number];

/** Where an observation sits in the system graph. Set by Pipes on its own runs, by attributes elsewhere. */
export type Binding = { systemId?: string; nodeId?: string; versionId?: string; loopId?: string; iteration?: number };

/** The attribute names that carry a binding (Pipes' ingest vocabulary, not Admetos span attributes). */
export const BINDING_ATTRIBUTES: Readonly<Record<keyof Binding, string>> = {
  systemId: "pipes.system.id",
  nodeId: "pipes.node.id",
  versionId: "pipes.version.id",
  loopId: "pipes.loop.id",
  iteration: "pipes.iteration"
};

export type Observation = {
  id: string;
  traceId: string;
  parentObservationId?: string;
  type: ObservationType;
  name: string;
  /** ISO 8601, UTC, millisecond precision. */
  startTime: string;
  endTime: string;
  level: Level;
  statusMessage?: string;
  sessionId?: string;
  /** Token counts by kind (input, output, ...). */
  usageDetails?: Record<string, number>;
  costMicroUsd?: number;
  binding: Binding;
  source: Source;
};

export const SCORE_DATA_TYPES = ["NUMERIC", "CATEGORICAL", "BOOLEAN", "TEXT"] as const;
export const SCORE_SOURCES = ["API", "EVAL", "ANNOTATION"] as const;

/** A score attaches to exactly one of a trace, an observation, a session or an eval run. */
export type Score = {
  id: string;
  target: { trace: string } | { observation: string } | { session: string } | { evalRun: string };
  name: string;
  value?: number;
  stringValue?: string;
  dataType: (typeof SCORE_DATA_TYPES)[number];
  source: (typeof SCORE_SOURCES)[number];
  comment?: string;
  configId?: string;
};

/** A bus event reduced to its lineage (ADR 0006 decision 4, Admetos ADR 0024); its data is never kept. */
export type BusEvent = { id: string; type: string; source: string; time: string; causationid?: string; correlationid?: string; binding: Binding };

export const TRACE_LIMITS = { id: 200, name: 200, statusMessage: 300, session: 200, usageKinds: 20 } as const;

export class TraceShapeError extends Error {}

const fail = (path: string, what: string): never => {
  throw new TraceShapeError(`${path} ${what}.`);
};
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, path: string, max: number): string => (typeof v === "string" && v.length > 0 && v.length <= max ? v : fail(path, `must be text of 1 to ${max} characters`));
const optionalText = (v: unknown, path: string, max: number) => (v === undefined || v === null || v === "" ? undefined : text(v, path, max));
const oneOf = <T extends string>(values: readonly T[], v: unknown, path: string): T => (values.includes(v as T) ? (v as T) : fail(path, `must be one of ${values.join(", ")}`));
const count = (v: unknown, path: string): number => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : fail(path, "must be a whole number, zero or more"));

/** A time as ISO 8601 UTC with milliseconds, from an ISO string or epoch milliseconds. */
export function isoTime(v: unknown, path: string): string {
  const ms = typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : Number.NaN;
  if (!Number.isFinite(ms)) fail(path, "must be a time");
  return new Date(ms).toISOString();
}

export function normalizeBinding(v: unknown, path: string): Binding {
  if (v === undefined || v === null) return {};
  if (!isObject(v)) return fail(path, "must be an object");
  const out: Binding = {};
  for (const key of ["systemId", "nodeId", "versionId", "loopId"] as const) {
    const t = optionalText(v[key], `${path}.${key}`, TRACE_LIMITS.id);
    if (t !== undefined) out[key] = t;
  }
  if (v.iteration !== undefined && v.iteration !== null) out.iteration = count(v.iteration, `${path}.iteration`);
  return out;
}

/** Reads an observation, keeping only the fields of the trace model, refusing what it cannot read. */
export function normalizeObservation(v: unknown, path = "observation"): Observation {
  if (!isObject(v)) return fail(path, "must be an object");
  const startTime = isoTime(v.startTime, `${path}.startTime`);
  const endTime = v.endTime === undefined || v.endTime === null ? startTime : isoTime(v.endTime, `${path}.endTime`);
  if (Date.parse(endTime) < Date.parse(startTime)) fail(`${path}.endTime`, "must not be before startTime");
  const sessionId = optionalText(v.sessionId, `${path}.sessionId`, TRACE_LIMITS.session);
  if (sessionId !== undefined && !/^[\x20-\x7e]+$/.test(sessionId)) fail(`${path}.sessionId`, "must be printable US-ASCII");
  let usageDetails: Record<string, number> | undefined;
  if (v.usageDetails !== undefined && v.usageDetails !== null) {
    if (!isObject(v.usageDetails)) fail(`${path}.usageDetails`, "must be an object");
    const entries = Object.entries(v.usageDetails as Record<string, unknown>);
    if (entries.length > TRACE_LIMITS.usageKinds) fail(`${path}.usageDetails`, `must have at most ${TRACE_LIMITS.usageKinds} kinds`);
    usageDetails = Object.fromEntries(entries.map(([k, n]) => [text(k, `${path}.usageDetails key`, 64), count(n, `${path}.usageDetails.${k}`)]));
  }
  const parent = optionalText(v.parentObservationId, `${path}.parentObservationId`, TRACE_LIMITS.id);
  const statusMessage = optionalText(v.statusMessage, `${path}.statusMessage`, Number.MAX_SAFE_INTEGER);
  const out: Observation = {
    id: text(v.id, `${path}.id`, TRACE_LIMITS.id),
    traceId: text(v.traceId, `${path}.traceId`, TRACE_LIMITS.id),
    type: oneOf(OBSERVATION_TYPES, v.type ?? "span", `${path}.type`),
    name: text(v.name, `${path}.name`, TRACE_LIMITS.name),
    startTime,
    endTime,
    level: oneOf(LEVELS, v.level ?? "DEFAULT", `${path}.level`),
    binding: normalizeBinding(v.binding, `${path}.binding`),
    source: oneOf(SOURCES, v.source ?? "pipes", `${path}.source`)
  };
  if (parent !== undefined) out.parentObservationId = parent;
  // A status message is a short reason, not a payload: it is cut to its limit.
  if (statusMessage !== undefined) out.statusMessage = statusMessage.slice(0, TRACE_LIMITS.statusMessage);
  if (sessionId !== undefined) out.sessionId = sessionId;
  if (usageDetails) out.usageDetails = usageDetails;
  if (v.costMicroUsd !== undefined && v.costMicroUsd !== null) out.costMicroUsd = count(v.costMicroUsd, `${path}.costMicroUsd`);
  if (out.parentObservationId === out.id) fail(`${path}.parentObservationId`, "must not be the observation itself");
  return out;
}

export function normalizeBusEvent(v: unknown, path = "event"): BusEvent {
  if (!isObject(v)) return fail(path, "must be an object");
  const out: BusEvent = {
    id: text(v.id, `${path}.id`, TRACE_LIMITS.id),
    type: text(v.type, `${path}.type`, TRACE_LIMITS.name),
    source: text(v.source, `${path}.source`, TRACE_LIMITS.name),
    time: isoTime(v.time, `${path}.time`),
    binding: normalizeBinding({ systemId: v.pipessystemid, nodeId: v.pipesnodeid }, path)
  };
  const cause = optionalText(v.causationid, `${path}.causationid`, TRACE_LIMITS.id);
  const correlation = optionalText(v.correlationid, `${path}.correlationid`, TRACE_LIMITS.id);
  if (cause !== undefined) out.causationid = cause;
  if (correlation !== undefined) out.correlationid = correlation;
  return out;
}

/**
 * As in Langfuse, a trace is agentic, and gets an agent graph, when it holds
 * an observation of a type other than span, event or generation.
 */
export function isAgentic(observations: readonly Observation[]): boolean {
  return observations.some((o) => o.type !== "span" && o.type !== "event" && o.type !== "generation");
}

/**
 * Binds by name where no node id is set: a mapping a person confirmed, from
 * observation names to nodes. An explicit `pipes.node.id` always wins, and an
 * observation never binds to more than one node.
 */
export function bindByName(o: Observation, names: Readonly<Record<string, string>>): Observation {
  if (o.binding.nodeId || !Object.prototype.hasOwnProperty.call(names, o.name)) return o;
  return { ...o, binding: { ...o.binding, nodeId: names[o.name] } };
}

/**
 * Dollars written as decimal numbers or strings, summed exactly and then
 * rounded once, half up, to integer micro-dollars. The sum is taken in
 * picodollars as an integer, so no float arithmetic touches the result and
 * small parts are not each rounded away.
 */
export function dollarsToMicro(values: unknown, path: string): number {
  const parts = Array.isArray(values) ? values : [values];
  let pico = 0n;
  parts.forEach((v, i) => {
    const at = Array.isArray(values) ? `${path}[${i}]` : path;
    const raw = typeof v === "number" ? (Number.isFinite(v) ? (/e/i.test(String(v)) ? v.toFixed(15) : String(v)) : "") : typeof v === "string" ? v.trim() : "";
    const m = /^(\d+)(?:\.(\d*))?$/.exec(raw);
    if (!m) fail(at, "must be a number of dollars, zero or more");
    const fraction = (m![2] ?? "").padEnd(13, "0");
    pico += BigInt(m![1]) * 1_000_000_000_000n + BigInt(fraction.slice(0, 12)) + (fraction[12] >= "5" ? 1n : 0n);
  });
  const micro = (pico + 500_000n) / 1_000_000n;
  if (micro > BigInt(Number.MAX_SAFE_INTEGER)) fail(path, "is too large");
  return Number(micro);
}
