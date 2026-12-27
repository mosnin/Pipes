/**
 * The observed map and replays on the documents repository (docs/observed.md).
 *
 * - `map`: a workflow's design beside its run journal (map.ts), plus what other apps link to it on
 *   the Admetos Graph when a reader is configured (graph.ts).
 * - `replay`: replays the finished runs through a candidate version and the version that runs now
 *   (replay.ts), grades the comparison when a gate is configured (grade.ts), and stores the result
 *   once, named by its content, with a `simulation.result` event in the same commit.
 * - `gate`: whether a version may be released on its newest replay. Opt-in: nothing calls it
 *   unless a person asks for the gate when activating a loop.
 */
import { assertCan } from "@/domain/permissions";
import { RunError } from "@/domain/runs/engine";
import { RUN_KIND, type createRunService } from "@/domain/runs/service";
import type { Actor, WorkflowRun, WorkflowSnapshot } from "@/domain/runs/types";
import { canonicalJson, sha256Hex, snapshotVersionId } from "@/domain/runs/version";
import { LOOP_KIND, LOOP_VERSION_KIND, WORKFLOW_VERSION_KIND, type ReleaseQuestion } from "@/domain/loops/service";
import type { Loop, LoopVersion, StoredWorkflowVersion } from "@/domain/loops/types";
import { drainSoon } from "@/lib/admetos/events";
import { cardTitle, objectUrn, type RecordChange } from "@/lib/admetos/events-contract";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { GraphUnavailable, linksFrom, type GraphLayer, type GraphReader } from "./graph";
import { UNGRADED_OFF, type ReplayGrade, type ReplayGrader } from "./grade";
import { effectiveRails } from "@/domain/rails/effective";
import type { AdmissionWindow } from "@/lib/convex/authority";
import { LOOP_COHORT_KIND } from "@/domain/loops/kinds";
import { pairedCases, pairedOutputs, practiceResult, practiceSource, type PracticeSource, type Practice } from "./practice";
import { observedMap, type ObservedMap } from "./map";
import { compareReplays, replayHistory, replayVersion, type ReplayComparison, type VersionReplay } from "./replay";

export const REPLAY_KIND = "workflow_replay";
const VERIFICATION_HEAD = "workflow_verification_head";
type VerificationHead = { rev: number; latest: string };
const verifierId = (grader: ReplayGrader | null) => grader ? sha256Hex(grader.policy ?? "injected") : null;
const RETRY_AFTER_MS = 30_000;

/** One side of a replay: a workflow version, and the loop version it came from when it came from a loop. */
export type ReplaySide = { versionId: string; label: string; loopId?: string; loopVersionId?: string };

export type StoredReplay = {
  id: string;
  systemId: string;
  workspaceId: string;
  createdAt: string;
  createdBy: Actor;
  candidate: ReplaySide;
  baseline: ReplaySide;
  history: { runs: number; from?: string; to?: string };
  results: { baseline: VersionReplay; candidate: VersionReplay };
  comparison: ReplayComparison;
  /** A paired check on one activation. Kept apart from general workflow replays. */
  practice?: Practice;
  admissions?: AdmissionWindow;
  verification?: { policy: string | null; attempt: number; previous?: string };
  sources?: { id: string; status: WorkflowRun["status"]; corrected: boolean }[];
  grade: ReplayGrade;
  /** Aggregate result or, for activation scope, whether all paired checks passed. */
  releasable: boolean;
};

export type ReplaySummary = Pick<StoredReplay, "id" | "systemId" | "createdAt" | "candidate" | "baseline" | "history" | "comparison" | "grade" | "releasable" | "practice">;

export type ObservedView = { systemId: string; systemName: string; versionId: string; map: ObservedMap; graph: GraphLayer };

type RunService = ReturnType<typeof createRunService>;

const short = (versionId: string) => versionId.replace(/^wfv_/, "").slice(0, 7);

export function summarizeReplay(r: StoredReplay): ReplaySummary {
  return { id: r.id, systemId: r.systemId, createdAt: r.createdAt, candidate: r.candidate, baseline: r.baseline, history: r.history, comparison: r.comparison, grade: r.grade, releasable: r.releasable, ...(r.practice ? { practice: r.practice } : {}) };
}

/** Improved and not failed: the only answer an opt-in release gate accepts. */
export function isReleasable(comparison: ReplayComparison, grade: ReplayGrade): boolean {
  return comparison.verdict === "improved" && !(grade.state === "graded" && grade.verdict === "fail");
}

export function createObservedService(repos: RepositorySet, runs: RunService, deps: { graph?: (workspaceId: string) => Promise<GraphReader | null>; grader?: (paired: boolean) => ReplayGrader | null } = {}) {
  async function systemRuns(ctx: Pick<AppContext, "workspaceId">, systemId: string): Promise<WorkflowRun[]> {
    const docs = await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId, refId: systemId });
    return docs.filter((d) => d.workspaceId === ctx.workspaceId && d.data.systemId === systemId).map((d) => d.data);
  }

  async function design(ctx: Pick<AppContext, "workspaceId">, systemId: string) {
    const frozen = await runs.snapshot(systemId).catch(() => null);
    if (!frozen || frozen.workspaceId !== ctx.workspaceId) throw new RunError("system_not_found", "System not found.");
    return frozen;
  }

  /** A version's frozen workflow: one a loop pinned, the design now, or one a run of it froze. */
  async function snapshotOf(ctx: Pick<AppContext, "workspaceId">, systemId: string, versionId: string, history: WorkflowRun[], now: { snapshot: WorkflowSnapshot; versionId: string }): Promise<WorkflowSnapshot> {
    if (versionId === now.versionId) return now.snapshot;
    const stored = await repos.documents.get<StoredWorkflowVersion>(WORKFLOW_VERSION_KIND, `${systemId}/${versionId}`);
    if (stored && stored.workspaceId === ctx.workspaceId && (await snapshotVersionId(stored.data.snapshot)) === versionId) return stored.data.snapshot;
    const ran = history.find((r) => r.versionId === versionId);
    if (ran && (await snapshotVersionId(ran.snapshot)) === versionId) return ran.snapshot;
    throw new RunError("not_found", "Workflow version not found. Use the version the workflow is at now, one a loop pins, or one a run used.");
  }

  async function loopVersion(ctx: AppContext, systemId: string, loopVersionId: string): Promise<{ loop: Loop; version: LoopVersion }> {
    const doc = await repos.documents.get<LoopVersion>(LOOP_VERSION_KIND, loopVersionId);
    if (!doc || doc.workspaceId !== ctx.workspaceId) throw new RunError("not_found", "Loop version not found.");
    const loop = await repos.documents.get<Loop>(LOOP_KIND, doc.data.loopId);
    if (!loop || loop.workspaceId !== ctx.workspaceId || loop.data.systemId !== systemId) throw new RunError("not_found", "Loop version not found.");
    return { loop: loop.data, version: doc.data };
  }

  return {
    async map(ctx: AppContext, systemId: string): Promise<ObservedView> {
      assertCan(ctx, "workflows.view");
      const now = await design(ctx, systemId);
      const map = observedMap(now.snapshot, await systemRuns(ctx, systemId));
      let graph: GraphLayer = { state: "off" };
      const reader = deps.graph ? await deps.graph(ctx.workspaceId).catch(() => null) : null;
      if (reader) {
        const urns = [objectUrn("system", systemId), objectUrn("workflow", systemId)];
        try {
          graph = linksFrom(urns, await reader.neighbours(urns[0], 2));
        } catch (error) {
          graph = { state: "unavailable", reason: error instanceof GraphUnavailable ? error.message : "The Admetos Graph did not answer." };
        }
      }
      return { systemId, systemName: now.systemName, versionId: now.versionId, map, graph };
    },

    /**
     * Replay the finished runs through a candidate and through the version that runs now.
     * Candidate: a loop version's workflow, a named version id, or (by default) the design as it
     * stands. Baseline: the loop's active version for a loop version, otherwise the version the
     * newest finished run used. The same inputs return the stored replay instead of a second one.
     */
    async replay(ctx: AppContext, systemId: string, input: { loopVersionId?: string; versionId?: string; scope?: "activation" } = {}): Promise<{ replay: StoredReplay; created: boolean }> {
      assertCan(ctx, "workflows.edit");
      const now = await design(ctx, systemId);
      if (input.scope !== undefined && (input.scope !== "activation" || !input.loopVersionId || input.versionId)) {
        throw new RunError("bad_request", "Rehearse one loop version against its current activation.");
      }
      const all = input.scope ? [] : await systemRuns(ctx, systemId);
      let history = replayHistory(all);
      let practice: PracticeSource | undefined;
      let performerChanged = false;
      let proposedRails: LoopVersion["content"]["rails"];
      let priorRails: LoopVersion["content"]["rails"];

      let candidate: ReplaySide;
      let baselineId: string | undefined;
      let baselineLabel = "Running now";
      let baselineLoop: { loopId: string; loopVersionId: string } | undefined;
      if (input.loopVersionId) {
        const { loop, version } = await loopVersion(ctx, systemId, input.loopVersionId);
        candidate = { versionId: version.content.workflow.versionId, label: `${loop.name} version ${version.seq}`, loopId: loop.id, loopVersionId: version.id };
        if (loop.activeVersionId && loop.activeVersionId !== version.id) {
          const active = await loopVersion(ctx, systemId, loop.activeVersionId);
          baselineId = active.version.content.workflow.versionId;
          baselineLabel = `${loop.name} version ${active.version.seq}`;
          baselineLoop = { loopId: loop.id, loopVersionId: active.version.id };
          if (input.scope) {
            practice = await practiceSource(repos.documents, ctx, loop, active.version);
            history = practice.history;
            performerChanged = version.content.autonomy !== active.version.content.autonomy ||
              canonicalJson(version.content.skills) !== canonicalJson(active.version.content.skills);
            proposedRails = version.content.rails;
            priorRails = active.version.content.rails;
          }
        } else if (input.scope) {
          throw new RunError("conflict", "Choose another version to compare with the current activation.");
        }
      } else if (input.versionId) {
        candidate = { versionId: input.versionId, label: input.versionId === now.versionId ? "The design now" : `Version ${short(input.versionId)}` };
      } else {
        candidate = { versionId: now.versionId, label: "The design now" };
      }
      baselineId ??= newestRunVersion(history) ?? candidate.versionId;
      const baseline: ReplaySide = { versionId: baselineId, label: baselineLabel, ...(baselineLoop ?? {}) };

      const candidateSnapshot = await snapshotOf(ctx, systemId, candidate.versionId, all, now);
      const baselineSnapshot = await snapshotOf(ctx, systemId, baseline.versionId, all, now);
      const grader = deps.grader?.(!!practice) ?? null;
      const policy = practice ? await verifierId(grader) : null;
      const spec = { c: candidate.versionId, cl: candidate.loopVersionId ?? null, b: baseline.versionId,
        bl: baseline.loopVersionId ?? null, h: history.map((r) => r.id),
        ...(practice ? { policy: "activation.paired.v2", admissions: practice.admissions, verification: policy } : {}) };
      const base = `${systemId}.rpl_${(await sha256Hex(canonicalJson(spec))).slice(0, 24)}`;
      // A verifier outage must not permanently poison the only valid replay ID.
      // Retry only ungraded attempts and keep each one immutable. A CAS on the
      // pointer admits one winning receipt even when two callers retry at once.
      const tracked = !!(practice && grader && history.length);
      const head = tracked ? await repos.documents.get<VerificationHead>(VERIFICATION_HEAD, base) : null;
      if (head && head.workspaceId !== ctx.workspaceId) throw new RunError("not_found", "Review not found.");
      const attempt = (head?.data.rev ?? 0) + 1;
      const existing = await repos.documents.get<StoredReplay>(REPLAY_KIND, head?.data.latest ?? base);
      if (head && (!existing || existing.workspaceId !== ctx.workspaceId)) throw new RunError("conflict", "The verification record is unavailable.");
      if (existing && existing.workspaceId === ctx.workspaceId && (!head || existing.data.grade.state === "graded" ||
          Date.now() - Date.parse(existing.data.createdAt) < RETRY_AFTER_MS)) return { replay: existing.data, created: false };
      const id = head ? base + "_" + attempt : base;

      const results = {
        baseline: replayVersion({ ...baselineSnapshot, rails: effectiveRails(baselineSnapshot.rails, priorRails) }, baseline.versionId, history, !!practice),
        candidate: replayVersion({ ...candidateSnapshot, rails: effectiveRails(candidateSnapshot.rails, proposedRails) }, candidate.versionId, history, !!practice)
      };
      const comparison = compareReplays(results.baseline, results.candidate);
      const cases = practice ? pairedCases(history, results.baseline, results.candidate) : undefined;
      const subject = objectUrn("simulation", id);
      let grade: ReplayGrade = UNGRADED_OFF;
      if (grader && comparison.verdict !== "no_history") {
        grade = await grader
          .grade({
            subject,
            outputs: {
              verdict: comparison.verdict,
              runs: results.candidate.runs,
              completed_delta: comparison.delta.completed,
              failed_delta: comparison.delta.failed,
              stuck_delta: comparison.delta.stuck,
              cost_delta_micros: comparison.delta.costMicros,
              throughput_delta_per_week: comparison.delta.throughputPerWeek,
              ...(cases && practice ? pairedOutputs(cases, practice, performerChanged) : {})
            }
          })
          .catch((): ReplayGrade => ({ state: "ungraded", reason: "The verification gate failed." }));
      } else if (grader) {
        grade = { state: "ungraded", reason: "There are no finished runs to replay." };
      }

      const at = new Date().toISOString();
      const paired = practice && cases && practiceResult(practice, cases, comparison, grade, !!grader, performerChanged);
      const replay: StoredReplay = {
        id,
        systemId,
        workspaceId: ctx.workspaceId,
        createdAt: at,
        createdBy: { type: ctx.actorType, id: ctx.actorId },
        candidate,
        baseline,
        history: { runs: history.length, ...(history.length ? { from: history[0].startedAt, to: history[history.length - 1].startedAt } : {}) },
        results,
        comparison,
        grade,
        ...(paired && practice ? { practice: paired, admissions: practice.admissions,
          verification: { policy, attempt, ...(head ? { previous: head.data.latest } : {}) },
          sources: history.map((r) => ({ id: r.id, status: r.status, corrected: !!r.markedWrong })) } : {}),
        releasable: paired ? !paired.holds.length : isReleasable(comparison, grade)
      };
      const event: RecordChange = {
        change: "simulation.result",
        kind: "simulation",
        id,
        card: { is: "run", title: cardTitle(`Replay of ${now.systemName}`, "Replay"), state: "succeeded" },
        links: [{ rel: "about", urn: objectUrn("system", systemId), is: "document" }, ...(candidate.loopVersionId ? [{ rel: "about" as const, urn: objectUrn("loop_version", candidate.loopVersionId), is: "document" as const }] : [])],
        at: Date.parse(at),
        version: id,
        // Counts and verdicts only: never a step, an output or a note.
        data: {
          verdict: comparison.verdict,
          releasable: replay.releasable,
          ...(paired ? { paired: paired.paired, lost: paired.lost, recovered: paired.recovered,
            corrected: paired.corrected, drift: paired.drift, costIncreases: paired.increasedCost, open: paired.open } : {}),
          runs: history.length,
          candidate: { versionId: candidate.versionId, completed: results.candidate.completed, failed: results.candidate.failed, stuck: results.candidate.stuck },
          baseline: { versionId: baseline.versionId, completed: results.baseline.completed, failed: results.baseline.failed, stuck: results.baseline.stuck },
          grade: grade.state === "graded" ? { by: grade.by, verdict: grade.verdict, verificationId: grade.verificationId } : { state: "ungraded" }
        }
      };
      const row = { kind: REPLAY_KIND, id, workspaceId: ctx.workspaceId, refId: systemId, data: replay };
      const saved = tracked ? await repos.documents.commit({
        put: { kind: VERIFICATION_HEAD, id: base, workspaceId: ctx.workspaceId, refId: systemId, expectedRev: head?.data.rev ?? -1,
          data: { rev: attempt, latest: id } }, inserts: [row], events: [event]
      }) : await repos.documents.commit({ put: { ...row, expectedRev: -1 }, events: [event] });
      if (!saved.ok) {
        const raced = await repos.documents.get<StoredReplay>(REPLAY_KIND, id);
        if (raced && raced.workspaceId === ctx.workspaceId) return { replay: raced.data, created: false };
        throw new RunError("conflict", "The replay could not be saved. Try again.");
      }
      void drainSoon();
      await repos.audits
        .add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId, action: "workflow.replayed", targetType: "system", targetId: systemId, systemId, outcome: "success", metadata: JSON.stringify({ replayId: id, verdict: comparison.verdict }) })
        .catch(() => undefined);
      return { replay, created: true };
    },

    async getReplay(ctx: AppContext, replayId: string): Promise<StoredReplay> {
      assertCan(ctx, "workflows.view");
      const doc = await repos.documents.get<StoredReplay>(REPLAY_KIND, String(replayId ?? ""));
      if (!doc || doc.workspaceId !== ctx.workspaceId) throw new RunError("not_found", "Replay not found.");
      return doc.data;
    },

    async listReplays(ctx: AppContext, systemId: string): Promise<ReplaySummary[]> {
      assertCan(ctx, "workflows.view");
      const docs = await repos.documents.list<StoredReplay>(REPLAY_KIND, { workspaceId: ctx.workspaceId, refId: systemId });
      return docs
        .filter((d) => d.workspaceId === ctx.workspaceId)
        .map((d) => summarizeReplay(d.data))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    },

    /** An opt-in decision bound to one exact candidate and a frozen admission window.
     * The accepting mutation rechecks the window in its own transaction. */
    async practiceGate(ctx: AppContext, systemId: string, q: ReleaseQuestion, replayId: string): Promise<
      { ok: true; replayId: string; admissions: AdmissionWindow } | { ok: false; reason: string }
    > {
      assertCan(ctx, "workflows.view");
      const saved = await repos.documents.get<StoredReplay>(REPLAY_KIND, replayId);
      const r = saved?.data;
      if (!saved || saved.workspaceId !== ctx.workspaceId || saved.refId !== systemId || !r || r.workspaceId !== ctx.workspaceId ||
          r.systemId !== systemId || r.id !== replayId || !r.practice || !r.admissions || !q.active || !q.activationId ||
          r.admissions.kind !== LOOP_COHORT_KIND || r.admissions.refId !== q.activationId || r.practice.activationId !== q.activationId ||
          r.candidate.loopId !== q.loopId || r.candidate.loopVersionId !== q.candidate.loopVersionId ||
          r.candidate.versionId !== q.candidate.workflowVersionId || r.baseline.loopId !== q.loopId ||
          r.baseline.loopVersionId !== q.active.loopVersionId || r.baseline.versionId !== q.active.workflowVersionId) {
        return { ok: false, reason: "Rehearse this candidate against the current activation before proceeding." };
      }
      if (!r.releasable || r.practice.holds.length) return { ok: false, reason: r.practice.holds[0] ?? "The paired rehearsal is on hold." };
      const verifier = deps.grader?.(true) ?? null;
      if (r.verification?.policy !== await verifierId(verifier) ||
          (verifier && (r.grade.state !== "graded" || r.grade.verdict !== "pass" || r.grade.gate !== "go"))) {
        return { ok: false, reason: "Rehearse again with the current verification gate." };
      }
      return { ok: true, replayId, admissions: r.admissions };
    },

    /**
     * The release gate for a loop version. Evidence counts only when it is about this loop's
     * candidate and was measured against what the loop runs now: its active version, or with
     * none, the version of the newest finished run. A replay against anything else says nothing
     * about this release, so it is not accepted.
     */
    async gate(ctx: AppContext, systemId: string, question: ReleaseQuestion): Promise<{ ok: true; replayId: string } | { ok: false; reason: string }> {
      const docs = await repos.documents.list<StoredReplay>(REPLAY_KIND, { workspaceId: ctx.workspaceId, refId: systemId });
      const expected = question.active ?? { loopVersionId: undefined, workflowVersionId: newestRunVersion(replayHistory(await systemRuns(ctx, systemId))) ?? question.candidate.workflowVersionId };
      const newest = docs
        .map((d) => (d.workspaceId === ctx.workspaceId ? d.data : null))
        .filter((r): r is StoredReplay => r !== null)
        .filter(
          (r) =>
            !r.practice && r.candidate.loopId === question.loopId &&
            r.candidate.loopVersionId === question.candidate.loopVersionId &&
            r.candidate.versionId === question.candidate.workflowVersionId &&
            r.baseline.versionId === expected.workflowVersionId &&
            r.baseline.loopVersionId === expected.loopVersionId
        )
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
      if (!newest) return { ok: false, reason: "This version has not been replayed against the version running now. Replay it first." };
      if (newest.releasable) return { ok: true, replayId: newest.id };
      if (newest.grade.state === "graded" && newest.grade.verdict === "fail") return { ok: false, reason: "The verification gate failed this version's replay." };
      return { ok: false, reason: newest.comparison.verdict === "regressed" ? `The replay is worse: ${newest.comparison.reasons.join(", ")}.` : "The replay did not improve on the version running now." };
    }
  };
}

/** The workflow version the newest finished run used: what "running now" means without a loop. */
function newestRunVersion(history: readonly WorkflowRun[]): string | undefined {
  return [...history].reverse().find((r) => r.versionId)?.versionId;
}

export type ObservedService = ReturnType<typeof createObservedService>;
