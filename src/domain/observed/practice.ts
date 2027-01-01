import { RunError } from "@/domain/runs/engine";
import { LOOP_COHORT_KIND } from "@/domain/loops/kinds";
import type { Loop, LoopVersion } from "@/domain/loops/types";
import { RUN_KIND, type LoopExecution } from "@/domain/runs/service";
import type { WorkflowRun } from "@/domain/runs/types";
import { ADMISSION_LIMIT, admissionKey, type AdmissionWindow } from "@/lib/convex/authority";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import type { ReplayGrade } from "./grade";
import type { ReplayedRun, ReplayComparison, VersionReplay } from "./replay";

export type PracticeSource = {
  admissions: AdmissionWindow;
  open: number;
  canceled: number;
  more: boolean;
  history: WorkflowRun[];
};

/** Resolve a bounded set of real starts on the current activation. Include open
 * and canceled admissions in the read-set even though they cannot be replayed.
 * Load journals only for replayable rows, with bounded concurrency. */
export async function practiceSource(store: RepositorySet["documents"], ctx: AppContext, loop: Loop, active: LoopVersion): Promise<PracticeSource> {
  const id = loop.activationId;
  if (!id || active.id !== loop.activeVersionId || (loop.state !== "active" && loop.state !== "paused")) {
    throw new RunError("conflict", "Rehearsal needs a tracked current activation.");
  }
  const page = await store.byCreation<LoopExecution>(LOOP_COHORT_KIND, ctx.workspaceId, id, ADMISSION_LIMIT + 1, "desc");
  const selected = page.slice(0, ADMISSION_LIMIT);
  const conflict = () => new RunError("conflict", "Admission history changed or does not match this activation. Refresh before rehearsal.");
  if (selected.some((r) => r.workspaceId !== ctx.workspaceId || r.refId !== id || r.data.activationId !== id ||
      r.data.id !== r.id || r.data.version !== active.id || r.data.loop !== loop.id)) throw conflict();
  const admissions = { kind: LOOP_COHORT_KIND, refId: id, keys: selected.map(admissionKey) };
  const closed = selected.filter(({ data }) => ["completed", "failed"].includes(data.status)).reverse();
  const canceled = selected.filter((r) => r.data.status === "canceled").length;
  const history: WorkflowRun[] = [];
  const batch = 6;
  for (let offset = 0; offset < closed.length; offset += batch) {
    const rows = await Promise.all(closed.slice(offset, offset + batch).map(async ({ data, id: runId }) => {
      const row = await store.get<WorkflowRun>(RUN_KIND, runId);
      const run = row?.data;
      if (!row || row.workspaceId !== ctx.workspaceId || !run || run.workspaceId !== ctx.workspaceId || run.id !== runId ||
          run.systemId !== loop.systemId || run.loopId !== loop.id || run.loopActivationId !== id || run.loopVersionId !== active.id ||
          run.versionId !== active.content.workflow.versionId || run.status !== data.status || Boolean(run.markedWrong) !== Boolean(data.corrected) ||
          (data.rev != null && run.rev !== data.rev)) throw conflict();
      return run;
    }));
    history.push(...rows);
  }
  return { admissions, history, more: page.length > ADMISSION_LIMIT, canceled, open: selected.length - closed.length - canceled };
}

type Pair = { id: string; baseline: ReplayedRun; candidate: ReplayedRun; corrected: boolean; mismatch: boolean };
type Side = Pick<VersionReplay, "results">;
type Observation = Pick<WorkflowRun, "id" | "status" | "markedWrong">;

/** Align by journal ID, never by result order. A net gain cannot hide the loss
 * of an earlier successful case. The procedure cannot infer missing answers. */
export function pairedCases(history: Observation[], baseline: Side, candidate: Side) {
  const n = history.length;
  const prior = new Map(baseline.results.map((r) => [r.runId, r]));
  const next = new Map(candidate.results.map((r) => [r.runId, r]));
  const mismatch = () => new RunError("conflict", "The two replays must cover the same recorded starts exactly once.");
  if (n !== new Set(history.map((h) => h.id)).size || n !== prior.size || n !== next.size ||
      n !== baseline.results.length || n !== candidate.results.length) throw mismatch();
  const pairs: Pair[] = history.map((h) => {
    const b = prior.get(h.id), c = next.get(h.id);
    if (!b || !c || (h.status !== "completed" && h.status !== "failed")) throw mismatch();
    return { id: h.id, baseline: b, candidate: c, corrected: !!h.markedWrong, mismatch: h.status !== b.status };
  });
  const lost = pairs.filter((p) => p.baseline.status === "completed" && p.candidate.status !== "completed");
  const recovered = pairs.filter((p) => p.baseline.status === "failed" && p.candidate.status === "completed");
  const stuck = pairs.filter((p) => p.baseline.status === "stuck" || p.candidate.status === "stuck");
  const drift = pairs.filter((p) => p.mismatch);
  const corrected = pairs.filter((p) => p.corrected);
  const increases = pairs.filter((p) => p.candidate.costMicros > p.baseline.costMicros);
  const worst = (rows: Pair[]) => rows.slice().sort((a, b) =>
    (b.candidate.costMicros - b.baseline.costMicros) - (a.candidate.costMicros - a.baseline.costMicros))[0];
  const failure = worst(lost) ?? worst(stuck) ?? worst(drift) ?? worst(corrected) ?? worst(increases);
  return { paired: n, lost: lost.length, recovered: recovered.length, stuck: stuck.length, drift: drift.length,
    corrected: corrected.length, increasedCost: increases.length,
    example: failure ? { id: failure.id, before: failure.baseline.status, after: failure.candidate.status,
      reason: failure.candidate.reason ?? failure.baseline.reason ?? (failure.mismatch ? "baseline_mismatch" :
        failure.corrected ? "marked_wrong" : failure.candidate.status === "failed" ? "step_failed" : "increased_cost") } : null };
}

/** Only counts and policy facts cross the verifier boundary. */
export function pairedOutputs(cases: ReturnType<typeof pairedCases>, practice: Pick<PracticeSource, "open" | "canceled">, performerChanged: boolean) {
  return { paired_runs: cases.paired, lost: cases.lost, recovered: cases.recovered, stuck: cases.stuck,
    baseline_drift: cases.drift, corrected: cases.corrected, cost_increases: cases.increasedCost,
    open: practice.open, canceled: practice.canceled, performer_changed: performerChanged };
}

export function practiceResult(source: Omit<PracticeSource, "history"> & { history: Observation[] },
  cases: ReturnType<typeof pairedCases>, comparison: ReplayComparison, grade: ReplayGrade, configured: boolean, performerChanged = false) {
  const holds: string[] = [];
  if (!cases.paired) holds.push("No completed or failed runs are available.");
  if (source.open) holds.push("Wait for open runs or review a later window.");
  if (cases.lost) holds.push("At least one earlier success no longer completes.");
  if (cases.stuck) holds.push("At least one path lacks a usable recorded answer or approval.");
  if (performerChanged) holds.push("Autonomy or skills changed. Test the new performer settings independently.");
  if (cases.drift) holds.push("The baseline replay does not reproduce the original result.");
  if (cases.corrected) holds.push("A recorded correction needs independent evidence of answer quality.");
  if (cases.increasedCost) holds.push("At least one case has a higher recorded cost.");
  if (comparison.verdict !== "improved" && cases.paired) holds.push("The aggregate replay did not improve.");
  if (configured && (grade.state !== "graded" || grade.verdict !== "pass" || grade.gate !== "go")) holds.push("The configured verification gate has not passed.");
  return { activationId: source.admissions.refId, admitted: source.admissions.keys.length,
    more: source.more, open: source.open, canceled: source.canceled, ...cases, performerChanged, verifierConfigured: configured, holds };
}

export type Practice = ReturnType<typeof practiceResult>;
