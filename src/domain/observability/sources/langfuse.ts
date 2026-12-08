import { BINDING_ATTRIBUTES, dollarsToMicro, normalizeObservation, TraceShapeError, type Observation } from "../trace";

/**
 * A Langfuse observation export (the `core`, `basic` and `usage` field groups,
 * snake case). Langfuse's `cost_details` are decimal dollars; they become
 * integer micro-dollars here (`total` when present, else the sum of the
 * kinds). `input`, `output` and every other field are not read. A binding
 * travels in `metadata` under the `pipes.*` attribute names.
 */

const lower = (v: unknown) => (typeof v === "string" ? v.toLowerCase() : v);

export function fromLangfuse(rows: unknown): Observation[] {
  if (!Array.isArray(rows)) throw new TraceShapeError("The export must be a list of observations.");
  return rows.map((row: Record<string, unknown>, i) => {
    const path = `observations[${i}]`;
    if (!row || typeof row !== "object") throw new TraceShapeError(`${path} must be an object.`);
    const meta = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<string, unknown>;
    const binding = Object.fromEntries(Object.entries(BINDING_ATTRIBUTES).flatMap(([field, attr]) => (meta[attr] === undefined || meta[attr] === null ? [] : [[field, field === "iteration" ? Number(meta[attr]) : String(meta[attr])]])));
    const costs = row.cost_details && typeof row.cost_details === "object" ? (row.cost_details as Record<string, unknown>) : null;
    let costMicroUsd: number | undefined;
    if (costs) {
      costMicroUsd = "total" in costs ? dollarsToMicro(costs.total, `${path}.cost_details.total`) : dollarsToMicro(Object.values(costs), `${path}.cost_details`);
    }
    return normalizeObservation(
      {
        id: row.id,
        traceId: row.trace_id,
        parentObservationId: row.parent_observation_id,
        type: lower(row.type) ?? "span",
        name: row.name,
        startTime: row.start_time,
        endTime: row.end_time ?? row.start_time,
        level: row.level ?? "DEFAULT",
        statusMessage: row.status_message,
        sessionId: row.session_id,
        usageDetails: row.usage_details,
        ...(costMicroUsd !== undefined ? { costMicroUsd } : {}),
        binding,
        source: "langfuse"
      },
      path
    );
  });
}
