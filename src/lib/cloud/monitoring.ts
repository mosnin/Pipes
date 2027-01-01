import { after } from "next/server";
import type { Decision } from "@/domain/cloud/providers/guard-metrics";
import { z } from "zod";
import { RequestIssue } from "@/domain/request-issue";
import { AccessDenied, assertCan } from "@/domain/permissions";
import { RunError } from "@/domain/runs/engine";
import { TARGETS, type Channel, type MetricResult, type MetricUpdate, type Outcome, type Sample } from "@/domain/cloud/metrics";
import { childTraceparent, TRACEPARENT_HEADER } from "@/lib/admetos/trace";
import { drainSoon } from "@/lib/admetos/events";
import { HttpError } from "@/lib/api/errors";
import { ProtocolError } from "@/lib/protocol/errors";
import type { AppContext, DocumentsRepository } from "@/lib/repositories/contracts";

export function traceResponse<T extends Response>(request: Request, response: T): T {
  response.headers.set(TRACEPARENT_HEADER, childTraceparent(request.headers.get(TRACEPARENT_HEADER)));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

type Send = NonNullable<DocumentsRepository["metrics"]>;
type Pending = { samples: Sample[]; promise: Promise<void> };

export const policyRequest = z.strictObject({
  expected: z.union([z.literal(""), z.string().regex(/^[a-f0-9]{32}$/)]),
  policy: z.strictObject({
    enabled: z.boolean(), share: z.boolean(), alerts: z.boolean(), errorPercent: z.int().min(1).max(100),
    latencyMs: z.int().refine((n) => TARGETS.includes(n)),
    guardPercent: z.int().min(1).max(100).optional(), shareGuards: z.boolean().optional()
  }).refine((p) => (p.enabled || (!p.share && !p.guardPercent)) && (!p.shareGuards || (p.share && !!p.guardPercent)))
});

function status(code: number): Outcome {
  if (code === 401 || code === 403 || code === 423) return "denied";
  if (code === 409) return "conflicts";
  if (code === 429) return "limited";
  return code >= 500 ? "errors" : "invalid";
}

export function classify(error: unknown): Outcome {
  if (error instanceof HttpError || error instanceof ProtocolError) return status(error.status);
  if (error instanceof AccessDenied) return "denied";
  if (error instanceof RequestIssue) return status(error.status ?? 400);
  if (error instanceof z.ZodError || error instanceof SyntaxError) return "invalid";
  if (error instanceof RunError) {
    if (["not_allowed", "kill_switch"].includes(error.code)) return "denied";
    if (["concurrency_limit", "quota_exceeded"].includes(error.code)) return "limited";
    if (["conflict", "stale_step", "release_gate", "run_finished", "awaiting_approval", "not_awaiting_approval"].includes(error.code)) return "conflicts";
    if (["deadline_exceeded", "step_timeout"].includes(error.code)) return "errors";
    return "invalid";
  }
  return "errors";
}

/** Coalesce measurements after the response, never holding the command or its result.
 * Drop excess observations on overload. The database checks the grant on every flush. */
export function collector() {
  const pending = new Map<string, Pending>();
  const offUntil = new Map<string, number>();
  function note(workspaceId: string, result: MetricResult) {
    offUntil.delete(workspaceId);
    if (result === "off" || result === "denied" || (typeof result === "object" && (!result.policy.enabled || result.paused))) {
      if (offUntil.size >= 1024) offUntil.delete(offUntil.keys().next().value!);
      offUntil.set(workspaceId, Date.now() + 15_000);
    }
  }
  function active(workspaceId: string) {
    return (offUntil.get(workspaceId) ?? 0) <= Date.now();
  }
  async function add(send: Send, workspaceId: string, sample: Sample) {
    if (!active(workspaceId)) return;
    const current = pending.get(workspaceId);
    if (current) {
      if (current.samples.length < 128) current.samples.push(sample);
      return current.promise;
    }
    if (pending.size >= 256) return;
    const samples = [sample];
    const promise = new Promise<void>((resolve) => setTimeout(resolve, 30)).then(async () => {
      pending.delete(workspaceId);
      if (!active(workspaceId)) return;
      try {
        const result = await send({ workspaceId, update: { op: "batch", samples } });
        note(workspaceId, result);
      } catch { /* Operations are independent of telemetry availability. */ }
    });
    pending.set(workspaceId, { samples, promise });
    return promise;
  }
  return { add, active, note };
}

const traffic = collector();

/** Capture only channel, time, class, retry bit and approved numeric decision fields. No input, identifier or trace goes into a sample. */
export function timeOperation(store: DocumentsRepository, workspaceId: string, channel: Channel) {
  const started = performance.now();
  const write = store.metrics;
  return (outcome: Outcome, replayed = false, guard?: Decision) => {
    if (!write || !traffic.active(workspaceId)) return;
    const sample = { at: Date.now(), elapsed: Math.max(0, Math.round(performance.now() - started)), channel, outcome, replayed,
      ...(guard && !replayed && outcome==="ok" ? {guard} : {}) };
    try {
      after(() => traffic.add(write, workspaceId, sample));
    } catch { /* Only record operations inside a live request. */ }
  };
}

export function replayed(value: unknown) {
  return !!value && typeof value === "object" && "replayed" in value && value.replayed === true;
}

export async function serviceMetrics(documents: DocumentsRepository, ctx: AppContext, input?: unknown) {
  if (ctx.actorType !== "user" || ctx.actorId !== ctx.userId || ctx.systemScope) throw new AccessDenied("audit.view");
  assertCan(ctx, input === undefined ? "workflows.view" : "rails.manage");
  const send = documents.metrics;
  if (!send) throw new HttpError(503, "unavailable", "Monitoring is unavailable.");
  let update: MetricUpdate = { op: "read" };
  if (input !== undefined) {
    const parsed = policyRequest.safeParse(input);
    if (!parsed.success) throw new HttpError(422, "invalid_policy", "Check the thresholds and sharing selection.");
    update = { op: "configure", ...parsed.data, userId: ctx.userId, epoch: crypto.randomUUID().replaceAll("-", "") };
  }
  const workspaceId = ctx.workspaceId;
  // Older data services accept extra policy keys but cannot count dispatch.
  // Verify capability before writing so a mixed rollout preserves prior consent.
  if (update.op === "configure" && update.policy.guardPercent) {
    const check = await send({ workspaceId, update: { op: "read" } });
    if (typeof check !== "object" || check.guardSchema !== 1)
      throw new HttpError(409, "unavailable", "Update the data service before enabling guarded dispatch.");
  }
  const result = await send({ workspaceId, update });
  if (result === "denied") throw new AccessDenied("rails.manage");
  if (result === "stale") throw new HttpError(409, "conflict", "This policy changed. Refresh before trying again.");
  if (typeof result === "string") throw new HttpError(409, "unavailable", "Connect Admetos events and link this organization first.");
  traffic.note(workspaceId, result);
  if (update.op === "read" && result.policy.share) drainSoon();
  return result;
}
