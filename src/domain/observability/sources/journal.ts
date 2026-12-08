import type { RunEvent } from "@/domain/rails/types";
import { normalizeObservation, type Observation, type ObservationType } from "../trace";

/**
 * Pipes' own run journal (docs/run_journal.md) as observations: one root per
 * run, of type chain, and one observation per completed or timed out step,
 * from the event before it to the event itself. Inputs, outputs and notes in
 * the journal are not read.
 */

const TYPE_BY_NODE: Readonly<Record<string, ObservationType>> = {
  Agent: "agent",
  Tool: "tool",
  Model: "generation",
  Memory: "retriever",
  Decision: "chain",
  Condition: "chain",
  Router: "chain",
  Loop: "chain"
};

const FAILED = new Set(["failure", "failed", "error"]);

export function fromJournal(events: readonly RunEvent[], context: { systemId: string; nodeTypes?: Readonly<Record<string, string>> }): Observation[] {
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const started = sorted.find((e) => e.type === "run.started");
  if (!started) return [];
  const runId = started.runId;
  const versionId = typeof started.data.versionId === "string" && started.data.versionId ? started.data.versionId : undefined;
  const binding = { systemId: context.systemId, ...(versionId ? { versionId } : {}) };
  const out: Observation[] = [];
  let previous = started.at;
  let rootLevel: Observation["level"] = "DEFAULT";
  let rootMessage: string | undefined;
  for (const e of sorted) {
    if (e.seq < started.seq) continue;
    if (e.type === "step.completed" || e.type === "step.timed_out") {
      const nodeId = typeof e.data.nodeId === "string" ? e.data.nodeId : undefined;
      const outcome = typeof e.data.outcome === "string" ? e.data.outcome : undefined;
      const failed = e.type === "step.timed_out" || (outcome !== undefined && FAILED.has(outcome.toLowerCase()));
      out.push(
        normalizeObservation({
          id: `${runId}:${e.seq}`,
          traceId: runId,
          parentObservationId: runId,
          type: (nodeId && TYPE_BY_NODE[context.nodeTypes?.[nodeId] ?? ""]) || "span",
          name: nodeId ?? e.type,
          startTime: previous,
          endTime: e.at,
          level: failed ? "ERROR" : "DEFAULT",
          ...(e.type === "step.timed_out" ? { statusMessage: "timed out" } : outcome && failed ? { statusMessage: outcome } : {}),
          ...(Number.isSafeInteger(e.data.costMicros) && (e.data.costMicros as number) >= 0 ? { costMicroUsd: e.data.costMicros } : {}),
          binding: { ...binding, ...(nodeId ? { nodeId } : {}) },
          source: "pipes"
        })
      );
    }
    if (e.type === "run.finished" && e.data.code) [rootLevel, rootMessage] = ["ERROR", String(e.data.code)];
    if (e.type === "run.deadline_exceeded") [rootLevel, rootMessage] = ["ERROR", "deadline_exceeded"];
    if (e.type === "run.canceled") [rootLevel, rootMessage] = ["WARNING", "canceled"];
    previous = e.at;
  }
  const root = normalizeObservation({ id: runId, traceId: runId, type: "chain", name: "run", startTime: started.at, endTime: previous, level: rootLevel, ...(rootMessage ? { statusMessage: rootMessage } : {}), binding, source: "pipes" });
  return [root, ...out];
}
