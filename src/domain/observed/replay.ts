/**
 * Replay: before a new version of a workflow is released, run the history it would have faced
 * through it and compare with the version that runs now.
 *
 * The history is the run journal. Each recorded run is replayed through a version by the run
 * engine itself (startRun, completeStep, decideApproval), with the clock and every answer taken
 * from the record: the outcome a step got, the route it chose when that route still exists, the
 * approval a person gave, the cost and time it reported. Nothing is called and nothing is guessed:
 * a step the history never reached has no recorded answer, so a replay that arrives there stops
 * as `stuck` rather than inventing what an agent would have done. The version's own rails (steps,
 * cost and time budgets) apply, so a tighter budget shows up as failures.
 *
 * Both versions are replayed under the same rules, so the comparison is like for like. Pure and
 * deterministic: the same version and history always give the same result.
 */
import { completeStep, decideApproval, isTerminal, outgoingOptions, RunError, startRun } from "@/domain/runs/engine";
import type { Actor, StepRecord, WorkflowRun, WorkflowSnapshot } from "@/domain/runs/types";

export const REPLAY_HISTORY_LIMIT = 200;
/** A replayed run that takes more steps than this is stuck in a loop the record cannot end. */
export const REPLAY_MAX_STEPS = 200;

const REPLAYER: Actor = { type: "trigger", id: "replay", label: "Replay" };

export type ReplayedRun = {
  runId: string;
  status: "completed" | "failed" | "stuck";
  /** Why a replay failed or stuck, as a code: no_recorded_outcome, choose_route, max_steps, budget_steps, budget_cost, budget_time, step_failed, rejected. */
  reason?: string;
  steps: number;
  costMicros: number;
  durationMs: number;
};

export type VersionReplay = {
  versionId: string;
  runs: number;
  completed: number;
  failed: number;
  stuck: number;
  /** Node ids any replay entered, sorted. */
  stepsReached: string[];
  /** Completed replays per week over the history's window. */
  throughputPerWeek: number;
  costMicros: number;
  /** True when the history reported costs or the version sets a cost budget. */
  costDeclared: boolean;
  meanSteps: number;
  results: ReplayedRun[];
};

export type ReplayVerdict = "improved" | "unchanged" | "regressed" | "no_history";

export type ReplayComparison = {
  verdict: ReplayVerdict;
  /** Candidate minus baseline. */
  delta: { completed: number; failed: number; stuck: number; costMicros: number; throughputPerWeek: number };
  /** Plain reasons, one per measure that moved. */
  reasons: string[];
};

/** The runs a replay reads: finished ones, oldest first, newest `limit` of them. */
export function replayHistory(runs: readonly WorkflowRun[], limit = REPLAY_HISTORY_LIMIT): WorkflowRun[] {
  return runs
    .filter((r) => r.status === "completed" || r.status === "failed")
    .sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : 1))
    .slice(-Math.max(0, limit));
}

const ms = (iso?: string) => (iso ? Date.parse(iso) : NaN);

/** Each node's recorded completions, in the order the run made them. */
function answers(run: WorkflowRun): Map<string, StepRecord[]> {
  const out = new Map<string, StepRecord[]>();
  for (const s of run.steps) if (s.completedAt) out.set(s.nodeId, [...(out.get(s.nodeId) ?? []), s]);
  return out;
}

/** The node a recorded step went to next, read from the record itself. */
function recordedNext(run: WorkflowRun, record: StepRecord): string | undefined {
  const at = run.steps.indexOf(record);
  return at >= 0 ? run.steps[at + 1]?.nodeId : undefined;
}

export function replayRun(version: WorkflowSnapshot, versionId: string, history: WorkflowRun, reached?: Set<string>): ReplayedRun {
  const recorded = answers(history);
  const used = new Map<string, number>();
  const budgets = version.rails?.budgets;
  let cost = 0;
  let duration = 0;
  let clock = ms(history.startedAt) || 0;
  const iso = () => new Date(clock).toISOString();
  const stop = (status: ReplayedRun["status"], reason: string | undefined, run: WorkflowRun): ReplayedRun => ({
    runId: history.id,
    status,
    ...(reason ? { reason } : {}),
    steps: run.steps.filter((s) => s.completedAt).length,
    costMicros: cost,
    durationMs: duration
  });

  let run: WorkflowRun;
  try {
    run = startRun({ at: iso(), id: `replay_${history.id}`, systemId: history.systemId, workspaceId: history.workspaceId, systemName: history.systemName, snapshot: version, startedBy: REPLAYER, trigger: "api", input: undefined, versionId });
  } catch (error) {
    return { runId: history.id, status: "stuck", reason: error instanceof RunError ? error.code : "start", steps: 0, costMicros: 0, durationMs: 0 };
  }

  for (let guard = 0; guard < REPLAY_MAX_STEPS; guard++) {
    if (isTerminal(run)) return stop(run.status === "completed" ? "completed" : "failed", run.status === "completed" ? undefined : run.error?.includes("rejected") ? "rejected" : "step_failed", run);
    const nodeId = run.currentNodeId!;
    reached?.add(nodeId);
    const list = recorded.get(nodeId) ?? [];
    if (list.length === 0) return stop("stuck", "no_recorded_outcome", run);
    // The next unused answer; past the last one, the last answer repeats (a loop the record ran fewer times).
    const k = used.get(nodeId) ?? 0;
    const record = list[Math.min(k, list.length - 1)];
    used.set(nodeId, k + 1);
    const took = Math.max(0, (ms(record.completedAt) || 0) - (ms(record.startedAt) || 0));
    clock += took;
    duration += took;
    const stepCost = record.costMicros && record.costMicros > 0 ? Math.round(record.costMicros) : 0;

    const done = run.steps.filter((s) => s.completedAt).length + 1;
    if (budgets?.maxSteps !== undefined && done > budgets.maxSteps) return stop("failed", "budget_steps", run);
    if (budgets?.maxCostMicros !== undefined && cost + stepCost > budgets.maxCostMicros) return stop("failed", "budget_cost", run);
    if (budgets?.maxDurationMs !== undefined && duration > budgets.maxDurationMs) return stop("failed", "budget_time", run);
    cost += stepCost;

    try {
      if (run.status === "waiting_approval") {
        const decision = record.approval?.decision ?? (record.outcome === "rejected" ? "rejected" : record.outcome === "sent_back" ? "sent_back" : "approved");
        const sendBackTo = decision === "sent_back" ? record.approval?.sentBackTo : undefined;
        if (decision === "sent_back" && (!sendBackTo || !run.steps.some((s) => s.nodeId === sendBackTo))) return stop("stuck", "no_recorded_outcome", run);
        run = decideApproval(run, { decision, by: REPLAYER, sendBackTo, at: iso() });
      } else {
        const target = recordedNext(history, record);
        const options = outgoingOptions(run.snapshot, nodeId);
        // The recorded route when this version still has a route to the same step; otherwise the outcome decides.
        const next = target && options.some((o) => o.toNodeId === target) ? target : undefined;
        run = completeStep(run, { nodeId, outcome: record.outcome ?? "success", next, performedBy: REPLAYER, at: iso(), costMicros: stepCost || undefined });
      }
    } catch (error) {
      return stop("stuck", error instanceof RunError ? error.code : "error", run);
    }
  }
  return stop("stuck", "max_steps", run);
}

export function replayVersion(version: WorkflowSnapshot, versionId: string, history: readonly WorkflowRun[]): VersionReplay {
  const reached = new Set<string>();
  const results = history.map((h) => replayRun(version, versionId, h, reached));
  const completed = results.filter((r) => r.status === "completed").length;
  const starts = history.map((h) => ms(h.startedAt)).filter((t) => Number.isFinite(t));
  const spanWeeks = starts.length ? Math.max(1, (Math.max(...starts) - Math.min(...starts)) / (7 * 86_400_000)) : 1;
  const costDeclared = history.some((h) => h.steps.some((s) => (s.costMicros ?? 0) > 0)) || version.rails?.budgets?.maxCostMicros !== undefined;
  return {
    versionId,
    runs: results.length,
    completed,
    failed: results.filter((r) => r.status === "failed").length,
    stuck: results.filter((r) => r.status === "stuck").length,
    stepsReached: [...reached].sort(),
    throughputPerWeek: Math.round((completed / spanWeeks) * 100) / 100,
    costMicros: results.reduce((t, r) => t + r.costMicros, 0),
    costDeclared,
    meanSteps: results.length ? Math.round((results.reduce((t, r) => t + r.steps, 0) / results.length) * 100) / 100 : 0,
    results
  };
}

/**
 * Candidate against baseline. Improved: nothing got worse and something got better. Regressed:
 * anything got worse (fewer completions, more failures or stuck runs, or more cost where costs are
 * known). A release gate passes only on improved.
 */
export function compareReplays(baseline: VersionReplay, candidate: VersionReplay): ReplayComparison {
  const delta = {
    completed: candidate.completed - baseline.completed,
    failed: candidate.failed - baseline.failed,
    stuck: candidate.stuck - baseline.stuck,
    costMicros: candidate.costMicros - baseline.costMicros,
    throughputPerWeek: Math.round((candidate.throughputPerWeek - baseline.throughputPerWeek) * 100) / 100
  };
  if (baseline.runs === 0) return { verdict: "no_history", delta, reasons: ["There are no finished runs to replay."] };
  const costs = baseline.costDeclared || candidate.costDeclared;
  const reasons: string[] = [];
  const say = (n: number, more: string, fewer: string) => {
    if (n > 0) reasons.push(`${n} ${more}`);
    if (n < 0) reasons.push(`${-n} ${fewer}`);
  };
  say(delta.completed, "more completed", "fewer completed");
  say(delta.failed, "more failed", "fewer failed");
  say(delta.stuck, "more stuck", "fewer stuck");
  if (costs && delta.costMicros !== 0) reasons.push(`cost ${delta.costMicros > 0 ? "up" : "down"} ${formatMicros(Math.abs(delta.costMicros))}`);
  const worse = delta.completed < 0 || delta.failed > 0 || delta.stuck > 0 || (costs && delta.costMicros > 0);
  const better = delta.completed > 0 || delta.failed < 0 || delta.stuck < 0 || (costs && delta.costMicros < 0);
  return { verdict: worse ? "regressed" : better ? "improved" : "unchanged", delta, reasons };
}

/** Integer micro-dollars as dollars, for a reason line. */
export function formatMicros(micros: number): string {
  const cents = Math.round(micros / 10_000);
  return `$${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
