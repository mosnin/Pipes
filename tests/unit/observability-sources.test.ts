import { describe, expect, it } from "vitest";
import type { RunEvent } from "@/domain/rails/types";
import { fromJournal } from "@/domain/observability/sources/journal";
import { fromLangfuse } from "@/domain/observability/sources/langfuse";
import { fromOtlp } from "@/domain/observability/sources/otlp";
import { LANGFUSE_ROWS, OTLP_REQUEST, PLANTED_OUTPUT, PLANTED_PROMPT } from "../support/observability-fixtures";

const carries = (x: unknown, s: string) => JSON.stringify(x).includes(s.slice(0, 14));

describe("trace sources", () => {
  it("reads an OTLP JSON export: types, levels, usage, cost and binding, and nothing else", () => {
    const obs = fromOtlp(OTLP_REQUEST);
    expect(obs.map((o) => [o.id, o.parentObservationId, o.type, o.level])).toEqual([
      ["b7ad6b7169203331", undefined, "agent", "DEFAULT"],
      ["00f067aa0ba902b7", "b7ad6b7169203331", "generation", "DEFAULT"],
      ["5fb397be34d26b51", "b7ad6b7169203331", "tool", "ERROR"]
    ]);
    expect(obs[0]).toMatchObject({ sessionId: "sess-1", startTime: "2026-12-01T09:00:00.000Z", binding: { systemId: "SYSTEM" } });
    expect(obs[1]).toMatchObject({ endTime: "2026-12-01T09:00:03.250Z", usageDetails: { input: 812, output: 96 }, costMicroUsd: 1530, binding: { systemId: "SYSTEM", nodeId: "NODE_DRAFT" } });
    expect(obs[2].statusMessage).toBe("upstream refused");
    expect(carries(obs, PLANTED_PROMPT) || carries(obs, PLANTED_OUTPUT)).toBe(false);
  });

  it("reads a Langfuse export field for field, turning decimal dollars into micro-dollars", () => {
    const obs = fromLangfuse(LANGFUSE_ROWS);
    expect(obs.map((o) => [o.id, o.type, o.level, o.costMicroUsd])).toEqual([
      ["obs-root-1", "agent", "DEFAULT", undefined],
      ["obs-gen-1", "generation", "WARNING", 2100],
      ["obs-tool-1", "tool", "ERROR", 1]
    ]);
    expect(obs[1]).toMatchObject({ parentObservationId: "obs-root-1", statusMessage: "retried once", usageDetails: { input: 1200, output: 300, total: 1500 }, binding: { nodeId: "NODE_PLAN", iteration: 2 } });
    expect(obs[0].sessionId).toBe("sess-2");
    expect(carries(obs, PLANTED_PROMPT) || carries(obs, PLANTED_OUTPUT)).toBe(false);
  });

  it("refuses an export it cannot read, naming where", () => {
    expect(() => fromLangfuse([{ ...LANGFUSE_ROWS[1], cost_details: { total: "a lot" } }])).toThrow(/observations\[0\]\.cost_details\.total/);
    expect(() => fromOtlp({ resourceSpans: [{ scopeSpans: [{ spans: [{ spanId: "a", traceId: "b", name: "x", startTimeUnixNano: "soon" }] }] }] })).toThrow(/startTimeUnixNano/);
    expect(() => fromOtlp({})).toThrow(/resourceSpans/);
  });

  it("turns a run journal into a chain with one observation per step, without inputs, outputs or notes", () => {
    const actor = { type: "user" as const, id: "usr_1" };
    const ev = (seq: number, at: string, type: RunEvent["type"], data: Record<string, unknown>): RunEvent => ({ runId: "run_1", seq, at, actor, type, data });
    const events = [
      ev(3, "2026-12-01T08:00:09.000Z", "step.timed_out", { nodeId: "nd_tool" }),
      ev(1, "2026-12-01T08:00:00.000Z", "run.started", { systemId: "sys_1", versionId: "wfv_abc", input: PLANTED_PROMPT, startNodeId: "nd_agent" }),
      ev(2, "2026-12-01T08:00:04.000Z", "step.completed", { nodeId: "nd_agent", outcome: "success", output: PLANTED_OUTPUT, notes: PLANTED_PROMPT, next: "nd_tool", costMicros: 250 }),
      ev(4, "2026-12-01T08:00:10.000Z", "run.finished", { code: "step_timeout", message: "x" })
    ];
    const obs = fromJournal(events, { systemId: "sys_1", nodeTypes: { nd_agent: "Agent", nd_tool: "Tool" } });
    expect(obs.map((o) => [o.id, o.type, o.name, o.level, o.startTime.slice(17, 19), o.endTime.slice(17, 19)])).toEqual([
      ["run_1", "chain", "run", "ERROR", "00", "10"],
      ["run_1:2", "agent", "nd_agent", "DEFAULT", "00", "04"],
      ["run_1:3", "tool", "nd_tool", "ERROR", "04", "09"]
    ]);
    expect(obs[1]).toMatchObject({ parentObservationId: "run_1", costMicroUsd: 250, binding: { systemId: "sys_1", versionId: "wfv_abc", nodeId: "nd_agent" } });
    expect(carries(obs, PLANTED_PROMPT) || carries(obs, PLANTED_OUTPUT)).toBe(false);
  });
});
