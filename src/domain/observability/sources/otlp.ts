import { BINDING_ATTRIBUTES, LEVELS, normalizeObservation, OBSERVATION_TYPES, TraceShapeError, type Observation } from "../trace";

/**
 * OTLP over HTTP with JSON (an ExportTraceServiceRequest), as Admetos services
 * and any OpenTelemetry source send it. Only the attributes below are read;
 * every other attribute (prompts, completions, arguments) is ignored.
 *
 * - type: `pipes.observation.type`, else `langfuse.observation.type`, else span.
 * - level: `langfuse.observation.level`, else ERROR when the span status is an error.
 * - binding: the `pipes.*` attributes, on the span or on its resource.
 * - usage: `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens`.
 * - cost: `pipes.cost.micro_usd`, integer micro-dollars.
 * - session: `session.id`, else `langfuse.session.id`.
 */

type AnyValue = { stringValue?: string; intValue?: string | number; doubleValue?: number; boolValue?: boolean };
type KeyValue = { key: string; value?: AnyValue };

const scalar = (v: AnyValue | undefined): string | number | boolean | undefined =>
  v === undefined ? undefined : v.stringValue ?? (v.intValue !== undefined ? Number(v.intValue) : v.doubleValue ?? v.boolValue);

const attributes = (list: unknown): Map<string, string | number | boolean> => {
  const out = new Map<string, string | number | boolean>();
  if (!Array.isArray(list)) return out;
  for (const kv of list as KeyValue[]) {
    const v = kv && typeof kv.key === "string" ? scalar(kv.value) : undefined;
    if (v !== undefined) out.set(kv.key, v);
  }
  return out;
};

/** Unix nanoseconds (string or number) to epoch milliseconds, exactly to the millisecond. */
const nanosToMs = (v: unknown, path: string): number => {
  const s = typeof v === "number" ? BigInt(Math.trunc(v)).toString() : typeof v === "string" && /^\d+$/.test(v) ? v : null;
  if (s === null) throw new TraceShapeError(`${path} must be unix nanoseconds.`);
  return Number(BigInt(s) / 1_000_000n);
};

export function fromOtlp(request: unknown): Observation[] {
  const out: Observation[] = [];
  const resources = (request as { resourceSpans?: unknown })?.resourceSpans;
  if (!Array.isArray(resources)) throw new TraceShapeError("resourceSpans must be a list.");
  resources.forEach((rs, i) => {
    const resource = attributes((rs as { resource?: { attributes?: unknown } })?.resource?.attributes);
    const scopes = (rs as { scopeSpans?: unknown })?.scopeSpans;
    if (!Array.isArray(scopes)) return;
    scopes.forEach((ss, j) => {
      const spans = (ss as { spans?: unknown })?.spans;
      if (!Array.isArray(spans)) return;
      spans.forEach((span: Record<string, unknown>, k) => {
        const path = `resourceSpans[${i}].scopeSpans[${j}].spans[${k}]`;
        const a = attributes(span?.attributes);
        const get = (key: string) => a.get(key) ?? resource.get(key);
        const status = (span?.status ?? {}) as { code?: number | string; message?: string };
        const errored = status.code === 2 || status.code === "STATUS_CODE_ERROR";
        const declaredType = String(get("pipes.observation.type") ?? get("langfuse.observation.type") ?? "span").toLowerCase();
        const declaredLevel = String(get("langfuse.observation.level") ?? "").toUpperCase();
        const input = get("gen_ai.usage.input_tokens");
        const output = get("gen_ai.usage.output_tokens");
        const usage = { ...(typeof input === "number" ? { input } : {}), ...(typeof output === "number" ? { output } : {}) };
        const binding = Object.fromEntries(Object.entries(BINDING_ATTRIBUTES).flatMap(([field, attr]) => (get(attr) === undefined ? [] : [[field, field === "iteration" ? Number(get(attr)) : String(get(attr))]])));
        const parent = typeof span?.parentSpanId === "string" && span.parentSpanId !== "" ? span.parentSpanId : undefined;
        out.push(
          normalizeObservation(
            {
              id: span?.spanId,
              traceId: span?.traceId,
              ...(parent ? { parentObservationId: parent } : {}),
              type: (OBSERVATION_TYPES as readonly string[]).includes(declaredType) ? declaredType : "span",
              name: span?.name,
              startTime: nanosToMs(span?.startTimeUnixNano, `${path}.startTimeUnixNano`),
              endTime: nanosToMs(span?.endTimeUnixNano ?? span?.startTimeUnixNano, `${path}.endTimeUnixNano`),
              level: (LEVELS as readonly string[]).includes(declaredLevel) ? declaredLevel : errored ? "ERROR" : "DEFAULT",
              ...(errored && typeof status.message === "string" ? { statusMessage: status.message } : {}),
              ...(get("session.id") ?? get("langfuse.session.id") ? { sessionId: String(get("session.id") ?? get("langfuse.session.id")) } : {}),
              ...(Object.keys(usage).length ? { usageDetails: usage } : {}),
              ...(get("pipes.cost.micro_usd") !== undefined ? { costMicroUsd: get("pipes.cost.micro_usd") } : {}),
              binding,
              source: "otlp"
            },
            path
          )
        );
      });
    });
  });
  return out;
}
