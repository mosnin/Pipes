import { effectiveRails } from "@/domain/rails/effective";
import crypto from "node:crypto";
import type { Project } from "@/domain/cloud/runtime";
import { LOOP_COHORT_KIND, LOOP_KIND, LOOP_RUN_KIND } from "@/domain/loops/kinds";
import { PROJECT_KIND, RUN_SUMMARY, TRACE_QUEUE } from "@/domain/cloud/kinds";
import { workflowEvent } from "@/domain/cloud/events";
import { admetosBusConfig } from "@/lib/admetos/bus";
import { createDesignService } from "@/domain/design/service";
import { enforceStepBudget, expire, gateComplete, gateStart } from "@/domain/rails/gate";
import { eventId, makeEvent, RUN_EVENT_KIND, type StartData } from "@/domain/rails/journal";
import { createSwitchService } from "@/domain/rails/switches";
import type { DecisionService } from "@/domain/decisions/service";
import { doneWhenVerdict } from "@/domain/decisions/policy";
import type { RunEvent } from "@/domain/rails/types";
import { cancelRun, completeStep, decideApproval, describeCurrentStep, findStartNode, isTerminal, markRunWrong, RunError, startRun } from "@/domain/runs/engine";
import { drainSoon } from "@/lib/admetos/events";
import type { RecordChange } from "@/lib/admetos/events-contract";
import { runAgent, runCorrection } from "./correction";
import type { Actor, CurrentStep, WorkflowRun, WorkflowSnapshot } from "@/domain/runs/types";
import { createUsageService, type UsageReporter } from "@/domain/usage/service";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { canonicalJson, namedVersionFor, snapshotVersionId } from "./version";

export const RUN_KIND = "workflow_run";
export const RUN_START_KEY_KIND = "run_start_key";

/** How many times a write re-reads and retries when another write moved the run first. */
const COMMIT_ATTEMPTS = 4;

export type RunSummary = Pick<WorkflowRun, "id" | "systemId" | "systemName" | "versionId" | "versionName" | "status" | "trigger" | "startedAt" | "endedAt" | "error" | "currentNodeId" | "startedBy"> & {
  stepCount: number;
  currentStepTitle?: string;
  /** For failed or canceled runs: the step the run stopped at. */
  stoppedAtTitle?: string;
  durationMs?: number;
};

export type RunEventListener = (event: { type: "run.started" | "run.completed" | "run.failed" | "run.canceled" | "approval.requested" | "step.completed"; run: WorkflowRun }) => Promise<void> | void;

export function summarize(run: WorkflowRun): RunSummary {
  const current = run.currentNodeId ? run.snapshot.nodes.find((n) => n.id === run.currentNodeId) : undefined;
  return {
    id: run.id,
    systemId: run.systemId,
    systemName: run.systemName,
    versionId: run.versionId,
    versionName: run.versionName,
    status: run.status,
    trigger: run.trigger,
    startedAt: run.startedAt,
    endedAt: run.endedAt,
    error: run.error,
    currentNodeId: run.currentNodeId,
    startedBy: run.startedBy,
    stepCount: run.steps.filter((s) => s.completedAt).length,
    currentStepTitle: current?.title,
    stoppedAtTitle: run.status === "failed" || run.status === "canceled" ? run.steps[run.steps.length - 1]?.nodeTitle : undefined,
    durationMs: run.endedAt ? new Date(run.endedAt).getTime() - new Date(run.startedAt).getTime() : undefined
  };
}

/** A small read model, updated in the same commit as the run. No step output or inputs. */
export function runSummaryRow(run: WorkflowRun, at: string) {
  const { error: _privateError, ...safe } = summarize(run);
  return { kind: RUN_SUMMARY, id: run.id, workspaceId: run.workspaceId, refId: run.systemId,
    data: { ...safe, startedBy: { type: run.startedBy.type, id: run.startedBy.id },
      rev: run.rev ?? 0, costMicros: run.costMicros ?? 0, updatedAt: at, projectId: run.project?.id } };
}
function loopSummary(run: WorkflowRun) {
  if (!run.loopId || !run.loopVersionId) return [];
  const data = { id: run.id, rev: run.rev ?? 1, loop: run.loopId, version: run.loopVersionId, status: run.status, startedAt: run.startedAt, endedAt: run.endedAt,
    steps: run.steps.filter((s) => s.completedAt).length, costMicros: run.costMicros ?? 0, trigger: run.trigger,
    ...(run.markedWrong ? { corrected: true } : {}), ...(run.loopActivationId ? { activationId: run.loopActivationId } : {}) };
  const record = { kind: LOOP_RUN_KIND, id: run.id, workspaceId: run.workspaceId, refId: run.loopVersionId, data };
  // Keep the version history intact. This second index is ordered by start admission, even if
  // the run is later canceled or corrected and falls outside the last 150 updated run summaries.
  return run.loopActivationId ? [record, { ...record, kind: LOOP_COHORT_KIND, refId: run.loopActivationId }] : [record];
}
export type LoopExecution = ReturnType<typeof loopSummary>[number]["data"];
export type LiveRun = ReturnType<typeof runSummaryRow>["data"];

function actorFor(ctx: AppContext, label?: string): Actor {
  return { type: ctx.actorType, id: ctx.actorId, label };
}

const ROLE_RANK: Record<string, number> = { Viewer: 0, Commenter: 1, Editor: 2, Admin: 3, Owner: 4 };

const DECIDER: Actor = { type: "trigger", id: "decider", label: "Pipes decision" };

export function createRunService(repos: RepositorySet, options: { reporter?: UsageReporter; onEvent?: RunEventListener; decisions?: DecisionService } = {}) {
  const decisions = options.decisions;
  const design = createDesignService(repos);
  const usage = createUsageService(repos, options.reporter);
  const emit = async (type: Parameters<RunEventListener>[0]["type"], run: WorkflowRun) => {
    try {
      await options.onEvent?.({ type, run });
    } catch {
      // Listeners (webhooks) never break a run.
    }
  };

  const switches = createSwitchService(repos);

  async function read(ctx: Pick<AppContext, "workspaceId">, runId: string): Promise<WorkflowRun> {
    const doc = await repos.documents.get<WorkflowRun>(RUN_KIND, runId);
    if (!doc || doc.workspaceId !== ctx.workspaceId) throw new RunError("run_not_found", "Run not found.");
    return { ...doc.data, rev: doc.data.rev ?? 0 };
  }

  /**
   * Save a run change and its journal events in one conditional commit. Lands
   * only if the run's rev is still `before.rev`; returns false when another
   * write got there first, so the caller re-reads and decides again.
   */
  async function commitRun(before: WorkflowRun | null, after: WorkflowRun, events: Array<Omit<RunEvent, "seq" | "runId">>, extra: Parameters<typeof repos.documents.commit>[0]["inserts"] = [], admetos: RecordChange[] = [], initialGuard?: import("@/lib/convex/authority").DocumentGuard) {
    const baseRev = before ? (before.rev ?? 0) : -1;
    const startSeq = Math.max(baseRev, 0);
    const journal = events.map((e, i) => ({ ...e, runId: after.id, seq: startSeq + i + 1 }) as RunEvent);
    const saved: WorkflowRun = { ...after, rev: startSeq + journal.length };
    let guard = initialGuard;
    if (before?.project && events.some((e) => e.type === "step.completed" || e.type === "approval.decided")) {
      const parent = await repos.documents.get<Project>(PROJECT_KIND, before.project.id);
      if (!parent || parent.workspaceId !== before.workspaceId || parent.data.state !== "running" ||
          parent.data.work[before.project.taskId]?.runId !== before.id || parent.data.work[before.project.taskId]?.phase !== "waiting") {
        throw new RunError("conflict", "The parent project is no longer running this task.");
      }
      guard = { kind: PROJECT_KIND, id: parent.id, expectedRev: parent.data.rev };
    }
    const outbound = admetosBusConfig() ? [...admetos, workflowEvent(saved, Date.parse(journal.at(-1)?.at ?? saved.startedAt))] : admetos;
    // Enqueue exactly once at the closing revision. No transport or analytics on the step hot path.
    const trace = isTerminal(saved) && (!before || !isTerminal(before)) ? [{
      kind: TRACE_QUEUE, id: saved.id, workspaceId: saved.workspaceId, refId: saved.systemId,
      data: { nodes: saved.snapshot.nodes.map(({ id, type }) => [id, type] as const) }
    }] : [];
    const res = await repos.documents.commit<WorkflowRun>({
      ...(guard ? { guard } : {}),
      put: { kind: RUN_KIND, id: saved.id, workspaceId: saved.workspaceId, refId: saved.systemId, data: saved, expectedRev: baseRev },
      inserts: [...trace, ...loopSummary(saved), runSummaryRow(saved, journal.at(-1)?.at ?? saved.startedAt), ...journal.map((e) => ({ kind: RUN_EVENT_KIND, id: eventId(saved.id, e.seq), workspaceId: saved.workspaceId, refId: saved.id, data: e })), ...(extra ?? [])],
      ...(outbound.length ? { events: outbound } : {})
    });
    if (res.ok && outbound.length) void drainSoon();
    return res.ok ? saved : null;
  }

  /** Load a run, applying any time-based rail that has come due (deadline, step timeout) first. */
  async function load(ctx: Pick<AppContext, "workspaceId">, runId: string): Promise<WorkflowRun> {
    for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
      const run = await read(ctx, runId);
      const now = new Date().toISOString();
      const due = expire(run, now);
      if (!due.reason) return run;
      const system: Actor = { type: "trigger", id: "rails", label: "Pipes rails" };
      const record = run.steps[run.steps.length - 1];
      const event =
        due.reason === "deadline"
          ? { type: "run.deadline_exceeded" as const, at: run.deadlineAt ?? now, actor: system, data: {} }
          : { type: "step.timed_out" as const, at: due.run.steps.find((s) => s.index === record?.index)?.completedAt ?? now, actor: system, data: { nodeId: record?.nodeId, failRunInstead: run.snapshot.steps[record?.nodeId ?? ""]?.rails?.onTimeout === "fail_run" } };
      const saved = await commitRun(run, due.run, [event]);
      if (saved) {
        await afterTransition({ workspaceId: run.workspaceId, actorType: "agent", actorId: "rails" } as AppContext, run, saved);
        return saved;
      }
    }
    return read(ctx, runId);
  }

  async function audit(ctx: AppContext, action: string, run: WorkflowRun, outcome: "success" | "failure" = "success", metadata?: Record<string, unknown>) {
    await repos.audits
      .add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId, action, targetType: "run", targetId: run.id, systemId: run.systemId, outcome, metadata: metadata ? JSON.stringify(metadata) : undefined })
      .catch(() => undefined);
  }

  async function afterTransition(ctx: AppContext, before: WorkflowRun, after: WorkflowRun) {
    if (after.status === "waiting_approval" && before.currentNodeId !== after.currentNodeId) await emit("approval.requested", after);
    if (after.status !== before.status) {
      if (after.status === "completed") await emit("run.completed", after);
      if (after.status === "failed") await emit("run.failed", after);
      if (after.status === "canceled") await emit("run.canceled", after);
    }
  }
  /**
   * After a run enters a step whose designer let Pipes choose the route: ask
   * the decision engine. Live and sure: Pipes completes the step down that
   * route itself (and may chain into another decision step). Otherwise it
   * leaves a suggestion on the step for the performer. Never throws: a failed
   * decision leaves the run exactly as it was.
   */
  async function applyDecisions(ctx: AppContext, run: WorkflowRun): Promise<WorkflowRun> {
    if (!decisions?.enabled) return run;
    let current = run;
    for (let hop = 0; hop < 5; hop++) {
      if (current.status !== "running" || !current.currentNodeId || !current.snapshot.steps[current.currentNodeId]?.decide?.route) return current;
      const receipt = await decisions.routeStep(current).catch(() => null);
      if (!receipt || receipt.action === "fallback" || receipt.action === "human" || !receipt.choice) return current;
      const at = new Date().toISOString();
      if (receipt.action === "auto") {
        let after: WorkflowRun;
        try {
          after = completeStep(current, { nodeId: current.currentNodeId, outcome: "success", next: receipt.choice, performedBy: DECIDER, at, notes: receipt.reason });
        } catch {
          return current;
        }
        const idx = current.steps.length - 1;
        after = { ...after, steps: after.steps.map((s, i) => (i === idx ? { ...s, decidedBy: { receiptId: receipt.id, confidence: receipt.confidence ?? 0 } } : s)) };
        after = enforceStepBudget(after, at);
        const saved = await commitRun(current, after, [{ type: "step.completed", at, actor: DECIDER, data: { nodeId: current.currentNodeId, outcome: "success", next: receipt.choice, notes: receipt.reason, decision: receipt.id } }]);
        if (!saved) return read(ctx, current.id);
        await usage.record(ctx.workspaceId, "step_completed", { systemId: saved.systemId, runId: saved.id, actorType: "pipes", id: `step_${saved.id}_${saved.rev}` });
        await audit(ctx, "run.step.decided", saved, "success", { nodeId: current.currentNodeId, receiptId: receipt.id });
        await emit("step.completed", saved);
        await afterTransition(ctx, current, saved);
        current = saved;
        continue;
      }
      // Suggest: attach to the open step. Not an engine transition, so no journal event.
      const label = current.snapshot.routes[receipt.choice]?.label ?? receipt.options.find((o) => o.id === receipt.choice)?.label ?? receipt.choice;
      const idx = current.steps.length - 1;
      const withSuggestion: WorkflowRun = { ...current, steps: current.steps.map((s, i) => (i === idx ? { ...s, suggestion: { receiptId: receipt.id, pipeId: receipt.choice, label, confidence: receipt.confidence ?? 0, reason: receipt.reason } } : s)) };
      const saved = await commitRun(current, withSuggestion, []);
      return saved ?? read(ctx, current.id);
    }
    return current;
  }


  return {
    design,
    usage,

    /**
     * The workflow as it stands now, frozen for a run. Its version id is the hash of exactly what
     * froze (src/domain/runs/version.ts); the name is a named version's only when that version's
     * graph is this graph.
     */
    async snapshot(systemId: string): Promise<{ snapshot: WorkflowSnapshot; systemName: string; workspaceId: string; versionId: string; versionName?: string }> {
      const bundle = await repos.systems.getBundle(systemId);
      const spec = await design.get(systemId);
      const snapshot: WorkflowSnapshot = {
        nodes: bundle.nodes.map((n) => ({ id: n.id, type: n.type, title: n.title, description: n.description })),
        pipes: bundle.pipes.filter((p) => p.fromNodeId && p.toNodeId).map((p) => ({ id: p.id, fromNodeId: String(p.fromNodeId), toNodeId: String(p.toNodeId) })),
        steps: spec.steps,
        routes: spec.routes,
        rails: spec.rails
      };
      return {
        systemName: bundle.system.name,
        workspaceId: bundle.system.workspaceId,
        versionId: await snapshotVersionId(snapshot),
        versionName: namedVersionFor(bundle.versions ?? [], systemId, snapshot)?.name,
        snapshot
      };
    },

    /**
     * Start a run. `pinned` (a loop's run) supplies the frozen workflow instead of the live one, so
     * the run does exactly the version the loop names, whatever was edited since.
     */
    async start(
      ctx: AppContext,
      input: {
        systemId: string; trigger: WorkflowRun["trigger"]; input?: unknown; startNodeId?: string; actorLabel?: string; idempotencyKey?: string;
        /** Internal. The trigger and sponsor must still be active in the start transaction. */
        triggerGuard?: import("@/lib/convex/authority").DocumentGuard;
        pinned?: { snapshot: WorkflowSnapshot; versionId: string; loopId: string; loopVersionId: string; loopActivationId?: string; headRev: number; rails?: WorkflowRun["loopRails"] };
        /** Only a project coordinator can create a child. Its single commit owns both journals. */
        linked?: {
          snapshot: WorkflowSnapshot; versionId: string; project: NonNullable<WorkflowRun["project"]>;
          commit: (run: WorkflowRun, event: RunEvent) => Promise<boolean>;
        };
      }
    ): Promise<WorkflowRun> {
      const key = input.idempotencyKey?.trim().slice(0, 200);
      const startGuard = input.pinned
        ? { kind: LOOP_KIND, id: input.pinned.loopId, expectedRev: input.pinned.headRev, ...(input.triggerGuard?.authority ? { authority: input.triggerGuard.authority } : {}) }
        : input.triggerGuard;
      const keyId = key ? `${ctx.workspaceId}:${key}` : undefined;
      const replay = async (runId: string) => {
        const previous = await load(ctx, runId);
        if (previous.loopId !== input.pinned?.loopId || previous.loopVersionId !== input.pinned?.loopVersionId ||
            previous.loopActivationId !== input.pinned?.loopActivationId) {
          throw new RunError("idempotency_conflict", "The start key is bound to a different loop, version or activation.");
        }
        if (input.pinned && canonicalJson(previous.input ?? null) !== canonicalJson(input.input ?? null)) {
          throw new RunError("idempotency_conflict", "This loop start key was used with different input.");
        }
        return previous;
      };
      if (keyId) {
        const seen = await repos.documents.get<{ runId: string }>(RUN_START_KEY_KIND, keyId);
        if (seen && seen.workspaceId === ctx.workspaceId) {
          if (seen.refId !== input.systemId) throw new RunError("idempotency_conflict", "This key belongs to another workflow.");
          return replay(seen.data.runId);
        }
      }
      const current = await this.snapshot(input.systemId);
      const pinned = input.linked ?? input.pinned;
      const frozen = pinned ? { ...current, snapshot: pinned.snapshot, versionId: pinned.versionId, versionName: current.versionId === pinned.versionId ? current.versionName : undefined } : current;
      if (frozen.workspaceId !== ctx.workspaceId) throw new RunError("system_not_found", "System not found.");
      const live = await switches.forWorkflow(ctx.workspaceId, input.systemId);
      const active = (await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId, refId: input.systemId })).filter((d) => d.workspaceId === ctx.workspaceId && !isTerminal(d.data)).length;
      const limits = effectiveRails(frozen.snapshot.rails, input.pinned?.rails);
      const gate = gateStart({ systemId: input.systemId, snapshot: { ...frozen.snapshot, rails: limits }, switches: live, activeRuns: active });
      if (!gate.allow) throw new RunError(gate.code, gate.message);
      const quota = await usage.canStartRun(ctx.workspaceId, ctx.plan);
      if (!quota.allowed) throw new RunError("quota_exceeded", quota.reason ?? "Run quota reached.");
      const at = new Date().toISOString();
      const startedBy = actorFor(ctx, input.actorLabel);
      const start: StartData = {
        systemId: input.systemId,
        workspaceId: ctx.workspaceId,
        systemName: frozen.systemName,
        trigger: input.trigger,
        input: input.input,
        versionId: frozen.versionId,
        versionName: frozen.versionName,
        ...(input.pinned?.rails ? { loopRails: input.pinned.rails } : {}),
        ...(input.pinned?.loopActivationId ? { loopActivationId: input.pinned.loopActivationId } : {}),
        ...(input.pinned ? { loopId: input.pinned.loopId, loopVersionId: input.pinned.loopVersionId } : {}),
        ...(input.linked ? { project: input.linked.project } : {}),
        startNodeId: findStartNode(frozen.snapshot, input.startNodeId)
      };
      const run = startRun({ id: `run_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`, snapshot: frozen.snapshot, startedBy, at, ...start });
      const startedEvent = { type: "run.started" as const, at, actor: startedBy, idempotencyKey: key, data: start as unknown as Record<string, unknown> };
      let saved: WorkflowRun | null;
      if (input.linked) {
        saved = { ...run, rev: 1 };
        if (!(await input.linked.commit(saved, { ...startedEvent, runId: run.id, seq: 1 }))) {
          throw new RunError("conflict", "Another worker advanced the project.");
        }
      } else if (keyId) {
        // The key document is the commit target: if another start with this key landed first, ours writes nothing.
        const journal: RunEvent = { ...startedEvent, runId: run.id, seq: 1 };
        const res = await repos.documents.commit({
          ...(startGuard ? { guard: startGuard } : {}),
          ...(admetosBusConfig() ? { events: [workflowEvent({ ...run, rev: 1 }, Date.parse(at))] } : {}),
          put: { kind: RUN_START_KEY_KIND, id: keyId, workspaceId: ctx.workspaceId, refId: input.systemId, data: { runId: run.id }, expectedRev: -1 },
          inserts: [
            ...loopSummary(run), runSummaryRow({ ...run, rev: 1 }, at),
            { kind: RUN_KIND, id: run.id, workspaceId: ctx.workspaceId, refId: run.systemId, data: { ...run, rev: 1 } },
            { kind: RUN_EVENT_KIND, id: eventId(run.id, 1), workspaceId: ctx.workspaceId, refId: run.id, data: journal }
          ]
        });
        if (!res.ok) {
          const seen = await repos.documents.get<{ runId: string }>(RUN_START_KEY_KIND, keyId);
          if (seen && seen.workspaceId === ctx.workspaceId && seen.refId === input.systemId) return replay(seen.data.runId);
          throw new RunError("conflict", "Another start with this key is in progress. Try again.");
        }
        saved = { ...run, rev: 1 };
      } else {
        saved = await commitRun(null, run, [startedEvent], [], [], startGuard);
        if (!saved) throw new RunError("conflict", startGuard ? "The trigger or its access changed before dispatch. Refresh and retry." : "That run id is already taken. Try again.");
      }
      if (keyId || input.linked) void drainSoon();
      await usage.record(ctx.workspaceId, "run_started", { systemId: saved.systemId, runId: saved.id, actorType: ctx.actorType, id: `start_${saved.id}` });
      await audit(ctx, "run.start", saved, "success", { trigger: input.trigger });
      await emit("run.started", saved);
      if (saved.status === "waiting_approval") await emit("approval.requested", saved);
      return applyDecisions(ctx, saved);
    },

    get: (ctx: Pick<AppContext, "workspaceId">, runId: string) => load(ctx, runId),

    async current(ctx: Pick<AppContext, "workspaceId">, runId: string): Promise<CurrentStep> {
      return describeCurrentStep(await load(ctx, runId));
    },

    async complete(ctx: AppContext, runId: string, input: { nodeId?: string; outcome?: string; output?: unknown; notes?: string; next?: string; actorLabel?: string; idempotencyKey?: string; costMicros?: number }): Promise<WorkflowRun> {
      const key = input.idempotencyKey?.trim().slice(0, 200) || undefined;
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const before = await load(ctx, runId);
        // A retry of a completion that already landed gets the run as it is now, not a second step.
        if (key && before.steps.some((s) => s.idempotencyKey === key)) return before;
        const live = await switches.forWorkflow(ctx.workspaceId, before.systemId);
        const gate = gateComplete(before, { outcome: input.outcome, output: input.output, costMicros: input.costMicros }, live);
        if (!gate.allow) {
          await audit(ctx, "rail.denied", before, "failure", { code: gate.code, nodeId: before.currentNodeId });
          throw new RunError(gate.code, gate.message);
        }
        const at = new Date().toISOString();
        const performedBy = actorFor(ctx, input.actorLabel);
        const payload = { ...input, outcome: gate.value.outcome, performedBy, at, idempotencyKey: key };
        let after: WorkflowRun;
        try {
          after = completeStep(before, payload);
        } catch (error) {
          // The performer's outcome names no route Pipes can pick: ask the decision engine what it meant.
          if (!(error instanceof RunError) || error.code !== "choose_route" || !decisions?.enabled || !payload.outcome) throw error;
          const mapped = await decisions.mapOutcome(before, payload.outcome).catch(() => null);
          if (mapped?.action === "auto" && mapped.choice) {
            after = completeStep(before, { ...payload, next: mapped.choice });
          } else if (mapped?.choice) {
            const label = before.snapshot.routes[mapped.choice]?.label ?? mapped.choice;
            throw new RunError("choose_route", `${error.message} Pipes thinks you meant "${label}" (pass next: "${mapped.choice}").`);
          } else throw error;
        }
        // A check of the output against doneWhen, when the step asks for one. It flags, it never blocks.
        const check = decisions?.enabled ? await decisions.checkDoneWhen(before, { output: input.output, notes: input.notes }).catch(() => null) : null;
        if (check) {
          const idx = before.steps.length - 1;
          after = { ...after, steps: after.steps.map((s, i) => (i === idx ? { ...s, check: { receiptId: check.id, verdict: doneWhenVerdict(check.probability), probability: check.probability, reason: check.reason } } : s)) };
        }
        const events: Array<Omit<RunEvent, "seq" | "runId">> = [
          { type: "step.completed", at, actor: performedBy, idempotencyKey: key, data: { nodeId: before.currentNodeId, outcome: gate.value.outcome, output: input.output, notes: input.notes, next: input.next, costMicros: input.costMicros } }
        ];
        const budgeted = enforceStepBudget(after, at);
        if (budgeted !== after) {
          after = budgeted;
          events.push({ type: "run.finished", at, actor: { type: "trigger", id: "rails", label: "Pipes rails" }, data: { code: after.errorCode, message: after.error } });
        }
        const saved = await commitRun(before, after, events);
        if (!saved) continue;
        await usage.record(ctx.workspaceId, "step_completed", { systemId: saved.systemId, runId: saved.id, actorType: ctx.actorType, id: `step_${saved.id}_${saved.rev}` });
        await audit(ctx, "run.step.complete", saved, "success", { nodeId: before.currentNodeId, outcome: gate.value.outcome ?? "success" });
        await emit("step.completed", saved);
        await afterTransition(ctx, before, saved);
        // Label a suggestion with the route actually taken, so its accuracy can be measured.
        const suggestion = before.steps[before.steps.length - 1]?.suggestion;
        const taken = saved.steps[before.steps.length - 1]?.pipeId;
        if (decisions && suggestion && taken) await decisions.label(suggestion.receiptId, taken, ctx.actorId).catch(() => undefined);
        return applyDecisions(ctx, saved);
      }
      throw new RunError("conflict", "This run changed while your step was being saved. Get the current step and try again.");
    },

    async decide(ctx: AppContext, runId: string, input: { decision: "approved" | "rejected" | "sent_back"; comment?: string; sendBackTo?: string; actorLabel?: string }): Promise<WorkflowRun> {
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const before = await load(ctx, runId);
        const required = before.currentNodeId ? before.snapshot.steps[before.currentNodeId]?.approverRole ?? "Editor" : "Editor";
        if (ctx.actorType !== "user" || (ROLE_RANK[ctx.role] ?? 0) < ROLE_RANK[required]) {
          throw new RunError("not_allowed", `Only a person with the ${required} role or higher can decide this approval.`);
        }
        const at = new Date().toISOString();
        const by = actorFor(ctx, input.actorLabel);
        const after = decideApproval(before, { decision: input.decision, comment: input.comment, sendBackTo: input.sendBackTo, by, at });
        const saved = await commitRun(before, after, [{ type: "approval.decided", at, actor: by, data: { decision: input.decision, comment: input.comment, sendBackTo: input.sendBackTo } }]);
        if (!saved) continue;
        await audit(ctx, `run.approval.${input.decision}`, saved, "success", { nodeId: before.currentNodeId });
        await afterTransition(ctx, before, saved);
        if (decisions) {
          const triage = (await decisions.list(ctx.workspaceId, { runId: before.id }).catch(() => [])).find((r) => r.kind === "approval_triage" && r.nodeId === before.currentNodeId && !r.label);
          const value = input.decision === "approved" ? "approve" : input.decision === "rejected" ? "reject" : "send_back";
          if (triage) await decisions.label(triage.id, value, ctx.actorId).catch(() => undefined);
        }
        return applyDecisions(ctx, saved);
      }
      throw new RunError("conflict", "This approval changed while it was being saved. Reload and try again.");
    },

    async cancel(ctx: AppContext, runId: string, reason?: string): Promise<WorkflowRun> {
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const before = await load(ctx, runId);
        const at = new Date().toISOString();
        const after = cancelRun(before, reason, at);
        const saved = await commitRun(before, after, [{ type: "run.canceled", at, actor: actorFor(ctx), data: { reason } }]);
        if (!saved) continue;
        await audit(ctx, "run.cancel", saved);
        await afterTransition(ctx, before, saved);
        return saved;
      }
      throw new RunError("conflict", "This run changed while it was being canceled. Try again.");
    },

    /**
     * A person says a completed run got it wrong. Once per run. When an Admetos agent did the work,
     * the mark is published to its record as a rejected claim (src/domain/runs/correction.ts), in the
     * same commit as the mark.
     */
    async markWrong(ctx: AppContext, runId: string, input: { actorLabel?: string } = {}): Promise<WorkflowRun> {
      if (ctx.actorType !== "user") throw new RunError("not_allowed", "Only a person can mark a run wrong.");
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const before = await load(ctx, runId);
        const at = new Date().toISOString();
        const by = actorFor(ctx, input.actorLabel);
        const after = markRunWrong(before, by, at);
        // Who the person is at Admetos comes from Pipes' own identity link, never from the request.
        const correction = runCorrection(before, by, at, runAgent(before) ? await repos.users.admetosSubject(ctx.userId) : null);
        const saved = await commitRun(before, after, [{ type: "run.marked_wrong", at, actor: by, data: {} }], [], correction ? [correction] : []);
        if (!saved) continue;
        if (correction) void drainSoon();
        await audit(ctx, "run.marked_wrong", saved, "success", correction ? { published: true } : undefined);
        return saved;
      }
      throw new RunError("conflict", "This run changed while it was being marked. Try again.");
    },

    /** The run's journal, oldest first. */
    async events(ctx: Pick<AppContext, "workspaceId">, runId: string, afterSeq = 0): Promise<RunEvent[]> {
      await read(ctx, runId);
      const docs = await repos.documents.list<RunEvent>(RUN_EVENT_KIND, { workspaceId: ctx.workspaceId, refId: runId });
      return docs
        .filter((d) => d.workspaceId === ctx.workspaceId)
        .map((d) => d.data)
        .filter((e) => e.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq);
    },

    /**
     * Stop runs now. "pause" refuses new runs and step completions; "halt" also
     * cancels every active run in scope. Owners and admins only (checked by the caller).
     */
    async setKillSwitch(ctx: AppContext, input: { scope: "workspace" | "workflow"; systemId?: string; mode: "off" | "pause" | "halt"; reason?: string }) {
      const value = await switches.set(ctx.workspaceId, { scope: input.scope, targetId: input.systemId ?? ctx.workspaceId, mode: input.mode, reason: input.reason, setBy: ctx.actorId });
      let canceled = 0;
      if (input.mode === "halt") {
        const docs = input.scope === "workflow" && input.systemId ? await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId, refId: input.systemId }) : await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId });
        for (const doc of docs.filter((d) => d.workspaceId === ctx.workspaceId && !isTerminal(d.data))) {
          await this.cancel(ctx, doc.data.id, `Halted${value.reason ? `: ${value.reason}` : " by the kill switch."}`).then(() => canceled++, () => undefined);
        }
      }
      await repos.audits
        .add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId, action: `rails.kill_switch.${input.mode}`, targetType: input.scope, targetId: value.targetId, outcome: "success", metadata: JSON.stringify({ reason: value.reason, canceled }) })
        .catch(() => undefined);
      return { switch: value, canceled };
    },

    switches,

    /** Apply due time-based rails to every active run in a workspace (called by the rails cron). */
    async sweep(ctx: Pick<AppContext, "workspaceId">): Promise<number> {
      const docs = await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId });
      let changed = 0;
      for (const doc of docs.filter((d) => !isTerminal(d.data))) {
        const now = new Date().toISOString();
        if (expire(doc.data, now).reason) {
          await load(ctx, doc.data.id).catch(() => undefined);
          changed++;
        }
      }
      return changed;
    },

    async listForSystem(ctx: Pick<AppContext, "workspaceId">, systemId: string): Promise<RunSummary[]> {
      const docs = await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId, refId: systemId });
      return docs
        .filter((d) => d.workspaceId === ctx.workspaceId)
        .map((d) => summarize(d.data))
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    },

    async listForWorkspace(ctx: Pick<AppContext, "workspaceId">, filter: { status?: WorkflowRun["status"] } = {}): Promise<RunSummary[]> {
      const docs = await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId });
      return docs
        .map((d) => summarize(d.data))
        .filter((r) => !filter.status || r.status === filter.status)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    },

    /** How many runs match, without summarizing or sorting them: the nav badge only needs the number. */
    async countForWorkspace(ctx: Pick<AppContext, "workspaceId">, filter: { status?: WorkflowRun["status"] } = {}): Promise<number> {
      const docs = await repos.documents.list<WorkflowRun>(RUN_KIND, { workspaceId: ctx.workspaceId });
      return filter.status ? docs.filter((d) => d.data.status === filter.status).length : docs.length;
    }
  };
}

export type RunService = ReturnType<typeof createRunService>;
