import { compareDeliveries, type Delivery } from "@/domain/evals/delivery";
import { RunError } from "@/domain/runs/engine";
import type { LoopExecution } from "@/domain/runs/service";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { LOOP_ACTIVATION_KIND, LOOP_COHORT_KIND } from "./kinds";
import type { Loop, LoopActivation } from "./types";

export const DEFAULT_SAMPLE = 20;
export const MIN_SAMPLE = 5;
export const MAX_SAMPLE = 100;

function delivery(r: LoopExecution): Delivery {
  const outcome = r.status === "completed" ? r.corrected ? "corrected" : "delivered" :
    r.status === "failed" || r.status === "canceled" ? r.status : "open";
  return { id: r.id, group: r.trigger, outcome, costMicros: r.costMicros };
}

type Phase = "initial" | "untracked" | "short_baseline" | "collecting" | "interrupted" | "pending" | "missing_trigger" | "complete";
type Cut = Pick<LoopActivation, "versionId"> & { activationId?: string };

/** The caller has resolved the loop and permissions anew. Never infer an activation
 * from a timestamp or a version alone, including during a mixed-version rollout. */
export async function readFollowUp(repos: RepositorySet, ctx: AppContext, loop: Loop, activationId?: string) {
  const store = repos.documents;
  const id = activationId ?? loop.activationId;
  if (!id) return null;
  const doc = await store.get<LoopActivation>(LOOP_ACTIVATION_KIND, id);
  if (!doc || doc.workspaceId !== ctx.workspaceId || doc.refId !== loop.id ||
      doc.data.loopId !== loop.id || doc.data.id !== id || doc.data.revision > loop.rev) {
    throw new RunError("not_found", "Activation not found.");
  }
  const change = doc.data;
  const n = change.sample;
  if (!Number.isSafeInteger(n) || n < MIN_SAMPLE || n > MAX_SAMPLE) {
    throw new RunError("conflict", "The recorded comparison window is invalid.");
  }
  async function window(ref: Cut | undefined, order: "asc" | "desc") {
    const activation = ref?.activationId;
    if (!activation) return { rows: [] as LoopExecution[], more: false };
    const page = await store.byCreation<LoopExecution>(LOOP_COHORT_KIND, ctx.workspaceId, activation, n + 1, order);
    if (page.some((r) => r.workspaceId !== ctx.workspaceId || r.refId !== activation || r.id !== r.data.id ||
        r.data.activationId !== activation || r.data.version !== ref.versionId || r.data.loop !== loop.id)) {
      throw new RunError("conflict", "The admission history does not match the recorded versions.");
    }
    const rows = page.slice(0, n).map((r) => r.data);
    return { rows: order === "asc" ? rows : rows.reverse(), more: page.length > n };
  }
  const [before, after] = await Promise.all([
    window(change.previous, "desc"), window({ versionId: change.versionId, activationId: id }, "asc")
  ]);
  const result = compareDeliveries(before.rows.map(delivery), after.rows.map(delivery));
  const current = loop.activationId === id && loop.state === "active";
  const phase: Phase = !change.previous ? "initial" : !change.previous.activationId ? "untracked" :
    before.rows.length < n ? "short_baseline" : after.rows.length < n ? (current ? "collecting" : "interrupted") :
    result.before.open || result.after.open ? "pending" : result.comparison?.unsupported ? "missing_trigger" : "complete";
  return {
    change, phase, current, latest: loop.activationId, at: Date.now(), first: after.rows[0] ?? null,
    before: { ...result.before, more: before.more }, after: { ...result.after, more: after.more },
    groups: result.groups,
    comparison: before.rows.length === n && after.rows.length === n ? result.comparison : null
  };
}

export type FollowUp = NonNullable<Awaited<ReturnType<typeof readFollowUp>>>;

/** One compact result for a constrained client. Never send input, output, journal
 * content, human identities, sponsor grants or raw trigger arguments. */
export function followUpSummary(r: FollowUp) {
  const { id, versionId, workflowVersionId, previous, sample, gate, replayId, at } = r.change;
  const counts = (group: FollowUp["before"]) => ({
    count: group.count, delivered: group.delivered, corrected: group.corrected,
    failed: group.failed, canceled: group.canceled, open: group.open, costMicros: group.costMicros
  });
  return { id, versionId, workflowVersionId, previous, sample, gate, replayId, at, phase: r.phase, current: r.current,
    firstRun: r.first?.id ?? null, exception: r.after.exception, before: counts(r.before), after: counts(r.after),
    comparison: r.comparison, asOf: r.at };
}
