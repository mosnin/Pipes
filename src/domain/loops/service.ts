import crypto from "node:crypto";
import { assertCan } from "@/domain/permissions";
import { RunError } from "@/domain/runs/engine";
import type { createRunService } from "@/domain/runs/service";
import { requireAuthority } from "@/domain/triggers/authority";
import type { AdmissionWindow, Authority } from "@/lib/convex/authority";
import type { Actor, WorkflowRun } from "@/domain/runs/types";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { cardTitle, objectUrn, type RecordChange } from "@/lib/admetos/events-contract";
import { drainSoon } from "@/lib/admetos/events";
import type { AppContext, RepositorySet, StoredDocument } from "@/lib/repositories/contracts";
import { LOOP_ACTIVATION_KIND, LOOP_KIND, LOOP_TIMER_KIND } from "./kinds";
import { DEFAULT_SAMPLE, MIN_SAMPLE, MAX_SAMPLE, readFollowUp } from "./follow-up";
import { readLoopResults } from "./measure";
import { normalizeLoopVersion } from "./normalize";

/** What a release gate is asked when a loop version is activated (src/domain/observed/service.ts). */
export type ReleaseQuestion = {
  activationId?: string;
  loopId: string;
  candidate: { loopVersionId: string; workflowVersionId: string };
  active?: { loopVersionId: string; workflowVersionId: string };
};
import type { Loop, LoopActivation, LoopVersion, LoopVersionContent, PinnedWorkflow, StoredWorkflowVersion } from "./types";

/**
 * Loops on the documents repository (docs/loops.md). The head is written with compare and set;
 * versions and the workflow versions they pin are inserted once, in the same commit that moves the
 * head, and never written again. Anyone who can edit workflows, agents included, can create a loop
 * and publish versions: both stay drafts. Only a person with `loops.manage` activates one, so an
 * agent can propose a loop but never set one running.
 */

export { LOOP_KIND } from "./kinds";
export const LOOP_VERSION_KIND = "loop_version";
export const WORKFLOW_VERSION_KIND = "workflow_version";

type RunService = ReturnType<typeof createRunService>;
type LoopInput = Record<string, unknown>;

const NAME_MAX = 120;
const COMMIT_ATTEMPTS = 3;

const notFound = () => new RunError("not_found", "Loop not found.");
const actorOf = (ctx: AppContext): Actor => ({ type: ctx.actorType, id: ctx.actorId });
const workflowDocId = (systemId: string, versionId: string) => `${systemId}/${versionId}`;

async function contentHashes(snapshot: unknown) {
  const hash = await sha256Hex(canonicalJson(snapshot));
  return { contentHash: hash, versionId: `wfv_${hash.slice(0, 32)}` };
}

export function createLoopService(repos: RepositorySet, runs: RunService) {
  async function head(ctx: AppContext, loopId: string): Promise<Loop> {
    const doc = await repos.documents.get<Loop>(LOOP_KIND, String(loopId ?? ""));
    if (!doc || doc.workspaceId !== ctx.workspaceId || (ctx.systemScope && doc.data.systemId !== ctx.systemScope)) throw notFound();
    return doc.data;
  }

  async function versionDoc(ctx: AppContext, loop: Loop, versionId: string): Promise<LoopVersion> {
    const doc = await repos.documents.get<LoopVersion>(LOOP_VERSION_KIND, versionId);
    if (!doc || doc.workspaceId !== ctx.workspaceId || doc.data.loopId !== loop.id) throw new RunError("not_found", "Loop version not found.");
    return doc.data;
  }

  /** The stored workflow version, checked against its own hash. */
  async function storedWorkflow(ctx: AppContext, ref: PinnedWorkflow): Promise<StoredWorkflowVersion> {
    const doc = await repos.documents.get<StoredWorkflowVersion>(WORKFLOW_VERSION_KIND, workflowDocId(ref.workflowId, ref.versionId));
    if (!doc || doc.workspaceId !== ctx.workspaceId) throw new RunError("not_found", "Workflow version not found.");
    const hashes = await contentHashes(doc.data.snapshot);
    if (hashes.versionId !== ref.versionId || hashes.contentHash !== ref.contentHash || doc.data.contentHash !== ref.contentHash) {
      throw new RunError("conflict", "The pinned workflow version does not match its hash, so it will not run.");
    }
    return doc.data;
  }

  /**
   * The workflow version a new loop version pins, and the document to insert when it is new. With
   * no version id the workflow is frozen as it stands. A version id must be one Pipes stored, or the
   * one the workflow is at now (what `get_workflow` reports), and its hash must match.
   */
  async function pinWorkflow(ctx: AppContext, systemId: string, asked: unknown): Promise<{ ref: PinnedWorkflow; insert?: { kind: string; id: string; workspaceId: string; refId: string; data: StoredWorkflowVersion } }> {
    const wanted = asked && typeof asked === "object" ? (asked as Record<string, unknown>) : {};
    if (wanted.workflowId !== undefined && wanted.workflowId !== systemId) throw new RunError("bad_request", "A loop version runs its loop's own workflow.");
    const versionId = typeof wanted.versionId === "string" ? wanted.versionId : undefined;
    if (versionId) {
      const existing = await repos.documents.get<StoredWorkflowVersion>(WORKFLOW_VERSION_KIND, workflowDocId(systemId, versionId));
      if (existing) {
        const ref = { workflowId: systemId, versionId, contentHash: existing.data.contentHash };
        await storedWorkflow(ctx, ref);
        if (wanted.contentHash !== undefined && wanted.contentHash !== ref.contentHash) throw new RunError("conflict", "workflow.contentHash does not match that workflow version.");
        return { ref };
      }
    }
    const frozen = await runs.snapshot(systemId).catch(() => null);
    if (!frozen || frozen.workspaceId !== ctx.workspaceId) throw new RunError("system_not_found", "System not found.");
    const hashes = await contentHashes(frozen.snapshot);
    if (versionId && versionId !== hashes.versionId) throw new RunError("not_found", "Workflow version not found. Pin the version the workflow is at now, or one a loop already pins.");
    if (wanted.contentHash !== undefined && wanted.contentHash !== hashes.contentHash) throw new RunError("conflict", "workflow.contentHash does not match that workflow version.");
    const ref = { workflowId: systemId, versionId: hashes.versionId, contentHash: hashes.contentHash };
    const stored = await repos.documents.get(WORKFLOW_VERSION_KIND, workflowDocId(systemId, hashes.versionId));
    if (stored) return { ref };
    return {
      ref,
      insert: { kind: WORKFLOW_VERSION_KIND, id: workflowDocId(systemId, hashes.versionId), workspaceId: ctx.workspaceId, refId: systemId, data: { systemId, versionId: hashes.versionId, contentHash: hashes.contentHash, snapshot: frozen.snapshot, frozenAt: new Date().toISOString() } }
    };
  }

  async function content(ctx: AppContext, systemId: string, input: LoopInput): Promise<{ value: LoopVersionContent; insert?: Awaited<ReturnType<typeof pinWorkflow>>["insert"] }> {
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new RunError("bad_request", "A loop version must be an object.");
    const pinned = await pinWorkflow(ctx, systemId, input.workflow);
    const result = normalizeLoopVersion({ ...input, workflow: pinned.ref });
    if (!result.ok) throw new RunError("bad_request", result.problems.join(" "));
    return { value: result.value, insert: pinned.insert };
  }

  async function versionIds(loopId: string, value: LoopVersionContent) {
    return { id: `lv_${(await sha256Hex(canonicalJson({ loopId, content: value }))).slice(0, 32)}`, contentHash: await sha256Hex(canonicalJson(value)) };
  }

  function loopEvent(change: RecordChange["change"], loop: Loop, versionId: string, at: number, version?: string): RecordChange {
    return {
      change,
      kind: "loop",
      id: loop.id,
      card: { is: "document", title: cardTitle(loop.name, "Loop") },
      links: [{ rel: "about", urn: objectUrn("loop_version", versionId), is: "document" }],
      at,
      version: version ?? versionId
    };
  }

  async function audit(ctx: AppContext, action: string, loop: Loop, metadata?: Record<string, unknown>) {
    await repos.audits
      .add({ actorType: ctx.actorType, actorId: ctx.actorId, workspaceId: ctx.workspaceId, action, targetType: "loop", targetId: loop.id, systemId: loop.systemId, outcome: "success", metadata: metadata ? JSON.stringify(metadata) : undefined })
      .catch(() => undefined);
  }

  async function timerAuthority(ctx: AppContext, loop: Loop) {
    const timer = await repos.documents.get<{ sponsor?: Authority; activatedAt: string; activationId?: string; version: string }>(LOOP_TIMER_KIND, loop.id);
    if (!timer || timer.workspaceId !== ctx.workspaceId || timer.refId !== "enabled" || timer.data.version !== loop.activeVersionId ||
      timer.data.activationId !== loop.activationId || timer.data.activatedAt !== loop.activatedAt || !timer.data.sponsor || loop.activatedBy?.type !== "user") {
      throw new RunError("not_active", "Schedule approval is unavailable.");
    }
    return requireAuthority(repos, ctx.workspaceId, "Admin", loop.activatedBy.id, timer.data.sponsor);
  }

  /** Only a person with loops.manage changes whether a loop runs. */
  function ensureManager(ctx: AppContext) {
    if (ctx.actorType !== "user") throw new RunError("not_allowed", "Only a person can activate, pause or archive a loop. An agent's loop stays a draft until someone with the Admin role activates it.");
    assertCan(ctx, "loops.manage");
  }

  async function saveHead(ctx: AppContext, before: Loop, change: (loop: Loop) => Loop, extra: { inserts?: Array<{ kind: string; id: string; workspaceId: string; refId?: string; data: unknown }>; events?: RecordChange[] } = {}, sponsor?: Authority, admissions?: AdmissionWindow): Promise<boolean> {
    const after = { ...change(before), rev: before.rev + 1, updatedAt: new Date().toISOString() };
    // Only a reviewed activation can create a visible timer. Publishing a new draft leaves it alone.
    const timer = after.state === "active" && after.schedulesEnabled;
    // A draft save must leave the approved sponsor and activation identity untouched.
    const timers = (before.schedulesEnabled || timer) && (after.activationId !== before.activationId || !timer) ? [{ kind: LOOP_TIMER_KIND, id: after.id,
      workspaceId: ctx.workspaceId, refId: timer ? "enabled" : "disabled",
      data: { version: after.activeVersionId, activatedAt: after.activatedAt, activationId: after.activationId, ...(timer && sponsor ? { sponsor } : {}) } }] : [];
    const result = await repos.documents.commit({ put: { kind: LOOP_KIND, id: before.id, workspaceId: ctx.workspaceId, refId: before.systemId, data: after, expectedRev: before.rev },
      ...(sponsor ? { guard: { kind: LOOP_KIND, id: before.id, expectedRev: before.rev, authority: sponsor, ...(admissions ? { admissions } : {}) } } : {}),
      ...extra, inserts: [...(extra.inserts ?? []), ...timers] });
    if (result.ok && extra.events?.length) void drainSoon();
    return result.ok;
  }

  return {
    /** A new loop, as a draft, with its first version. */
    async create(ctx: AppContext, input: { systemId: string; name: string; version: LoopInput }): Promise<{ loop: Loop; version: LoopVersion }> {
      assertCan(ctx, "workflows.edit");
      const name = String(input.name ?? "").trim().replace(/\s+/g, " ");
      if (!name || name.length > NAME_MAX) throw new RunError("bad_request", `A loop name is 1 to ${NAME_MAX} characters.`);
      const systemId = String(input.systemId ?? "");
      const { value, insert } = await content(ctx, systemId, input.version);
      const loopId = `loop_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      const ids = await versionIds(loopId, value);
      const at = new Date().toISOString();
      const by = actorOf(ctx);
      const version: LoopVersion = { id: ids.id, loopId, workspaceId: ctx.workspaceId, seq: 1, content: value, contentHash: ids.contentHash, proposedBy: by, proposedAt: at };
      const loop: Loop = { id: loopId, workspaceId: ctx.workspaceId, systemId, name, objective: value.objective, state: "draft", latestVersionId: version.id, versionCount: 1, createdBy: by, createdAt: at, updatedAt: at, rev: 1 };
      const result = await repos.documents.commit({
        put: { kind: LOOP_KIND, id: loopId, workspaceId: ctx.workspaceId, refId: systemId, data: loop, expectedRev: -1 },
        inserts: [{ kind: LOOP_VERSION_KIND, id: version.id, workspaceId: ctx.workspaceId, refId: loopId, data: version }, ...(insert ? [insert] : [])],
        events: [loopEvent("loop.created", loop, version.id, Date.parse(at))]
      });
      if (!result.ok) throw new RunError("conflict", "Could not create the loop. Try again.");
      void drainSoon();
      await audit(ctx, "loop.created", loop, { versionId: version.id });
      return { loop, version };
    },

    /**
     * Publish a version. Append only and idempotent: the same content returns the version it
     * already is. Never activates, whoever publishes it.
     */
    async publishVersion(ctx: AppContext, loopId: string, input: LoopInput): Promise<{ loop: Loop; version: LoopVersion; created: boolean }> {
      assertCan(ctx, "workflows.edit");
      for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
        const loop = await head(ctx, loopId);
        if (loop.state === "archived") throw new RunError("conflict", "This loop is archived. Create a new loop instead.");
        const { value, insert } = await content(ctx, loop.systemId, input);
        if (value.objective !== loop.objective) throw new RunError("bad_request", "A different objective is a different loop. Create a new loop for it.");
        const ids = await versionIds(loop.id, value);
        const seen = await repos.documents.get<LoopVersion>(LOOP_VERSION_KIND, ids.id);
        if (seen && seen.workspaceId === ctx.workspaceId) return { loop, version: seen.data, created: false };
        const version: LoopVersion = { id: ids.id, loopId: loop.id, workspaceId: ctx.workspaceId, seq: loop.versionCount + 1, content: value, contentHash: ids.contentHash, proposedBy: actorOf(ctx), proposedAt: new Date().toISOString() };
        const saved = await saveHead(ctx, loop, (l) => ({ ...l, latestVersionId: version.id, versionCount: l.versionCount + 1 }), {
          inserts: [{ kind: LOOP_VERSION_KIND, id: version.id, workspaceId: ctx.workspaceId, refId: loop.id, data: version }, ...(insert ? [insert] : [])],
          events: [loopEvent("loop.version_published", loop, version.id, Date.parse(version.proposedAt))]
        });
        if (saved) {
          await audit(ctx, "loop.version_published", loop, { versionId: version.id });
          return { loop: await head(ctx, loop.id), version, created: true };
        }
      }
      throw new RunError("conflict", "The loop changed while publishing. Try again.");
    },

    /**
     * Make a version the one that runs. People with loops.manage only; never an agent. `gate` is
     * opt-in (docs/observed.md): when given, the version's workflow must have a replay that
     * improved on the version running now and that no verification gate failed.
     */
    async activate(ctx: AppContext, loopId: string, versionId?: string, options: {
      schedules?: boolean; expectedRev?: number; sample?: number; paired?: boolean;
      gate?: (systemId: string, question: ReleaseQuestion) => Promise<{ ok: true; replayId?: string; admissions?: AdmissionWindow } | { ok: false; reason: string }>;
    } = {}): Promise<Loop> {
      ensureManager(ctx);
      const loop = await head(ctx, loopId);
      if (options.expectedRev !== undefined && options.expectedRev !== loop.rev) {
        throw new RunError("conflict", "The reviewed loop changed. Refresh and review the current pin.");
      }
      if (loop.state === "archived") throw new RunError("conflict", "This loop is archived.");
      const sample = options.sample ?? DEFAULT_SAMPLE;
      if (!Number.isSafeInteger(sample) || sample < MIN_SAMPLE || sample > MAX_SAMPLE) {
        throw new RunError("bad_request", `Choose ${MIN_SAMPLE} to ${MAX_SAMPLE} starts per version.`);
      }
      const version = await versionDoc(ctx, loop, versionId ?? loop.latestVersionId);
      await storedWorkflow(ctx, version.content.workflow);
      const schedulesEnabled = options.schedules === true;
      const sponsor = await repos.memberships.authority(ctx.workspaceId, "Admin", ctx.userId);
      if (!sponsor || ctx.userId !== ctx.actorId) throw new RunError("not_allowed", "Activation requires a current administrator membership.");
      if (schedulesEnabled && !version.content.triggers.some((t) => t.type === "schedule")) {
        throw new RunError("bad_request", "This version has no scheduled trigger.");
      }
      if (loop.state === "active" && loop.activeVersionId === version.id && Boolean(loop.schedulesEnabled) === schedulesEnabled) {
        if (!schedulesEnabled) return loop;
        const timer = await repos.documents.get<{ sponsor?: Authority }>(LOOP_TIMER_KIND, loop.id);
        if (timer?.workspaceId === ctx.workspaceId && timer.data.sponsor?.member === sponsor.member &&
          timer.data.sponsor.organization === sponsor.organization) return loop;
      }
      const active = loop.activeVersionId ? await versionDoc(ctx, loop, loop.activeVersionId) : undefined;
      let gate: LoopActivation["gate"] = "not_requested";
      let replayId: string | undefined;
      let admissions: AdmissionWindow | undefined;
      if (options.paired && !options.gate) throw new RunError("release_gate", "Choose a paired rehearsal.");
      if (options.gate) {
        if (!options.paired && version.content.workflow.versionId === active?.content.workflow.versionId) {
          gate = "same_workflow";
        } else {
          const verdict = await options.gate(loop.systemId, {
            loopId: loop.id, ...(options.paired ? { activationId: loop.activationId } : {}),
            candidate: { loopVersionId: version.id, workflowVersionId: version.content.workflow.versionId },
            ...(active ? { active: { loopVersionId: active.id, workflowVersionId: active.content.workflow.versionId } } : {})
          });
          if (!verdict.ok) throw new RunError("release_gate", verdict.reason);
          replayId = verdict.replayId;
          if (options.paired) {
            if (!verdict.admissions || !replayId || !loop.activationId || verdict.admissions.refId !== loop.activationId) {
              throw new RunError("release_gate", "The paired rehearsal is missing its admission window.");
            }
            admissions = verdict.admissions;
          }
          gate = options.paired ? "paired" : "passed";
        }
      }
      const at = new Date().toISOString();
      const activationId = "la_" + crypto.randomUUID().replace(/-/g, "");
      const decision: LoopActivation = {
        id: activationId, loopId: loop.id, versionId: version.id, workflowVersionId: version.content.workflow.versionId,
        revision: loop.rev + 1, at, by: { type: "user", id: ctx.userId }, schedules: schedulesEnabled, sample, gate,
        ...(active ? { previous: { versionId: active.id, workflowVersionId: active.content.workflow.versionId,
          ...(loop.activationId ? { activationId: loop.activationId } : {}) } } : {}),
        ...(replayId ? { replayId } : {})
      };
      // A lost race invalidates the comparison a person saw. Never retry activation
      // on top of another pin or use a newly published proposal as the candidate.
      const saved = await saveHead(ctx, loop, (l) => ({ ...l, state: "active", activeVersionId: version.id,
        activationId, schedulesEnabled, activatedBy: decision.by, activatedAt: at }), {
        inserts: [{ kind: LOOP_ACTIVATION_KIND, id: activationId, workspaceId: ctx.workspaceId, refId: loop.id, data: decision }],
        events: [loopEvent("loop.activated", loop, version.id, Date.parse(at), activationId)]
      }, sponsor, admissions);
      if (!saved) throw new RunError("conflict", admissions ? "The loop, membership or reviewed admissions changed. Rehearse again." :
        "The reviewed loop or membership changed. Review it again.");
      await audit(ctx, "loop.activated", loop, { versionId: version.id, schedulesEnabled, activationId, sample, gate,
        ...(replayId ? { replayId } : {}), ...(active ? { previousVersionId: active.id } : {}) });
      return head(ctx, loop.id);
    },

    async followUp(ctx: AppContext, loopId: string, activationId?: string) {
      assertCan(ctx, "workflows.view");
      return readFollowUp(repos, ctx, await head(ctx, loopId), activationId);
    },

    async pause(ctx: AppContext, loopId: string): Promise<Loop> {
      ensureManager(ctx);
      const loop = await head(ctx, loopId);
      if (loop.state !== "active") throw new RunError("conflict", "Only an active loop can be paused.");
      if (!(await saveHead(ctx, loop, (l) => ({ ...l, state: "paused", schedulesEnabled: false })))) throw new RunError("conflict", "The loop changed. Try again.");
      await audit(ctx, "loop.paused", loop);
      return head(ctx, loop.id);
    },

    /** Archiving keeps every version: runs and grades point at them. */
    async archive(ctx: AppContext, loopId: string): Promise<Loop> {
      ensureManager(ctx);
      const loop = await head(ctx, loopId);
      if (loop.state === "archived") return loop;
      if (!(await saveHead(ctx, loop, (l) => ({ ...l, state: "archived", schedulesEnabled: false })))) throw new RunError("conflict", "The loop changed. Try again.");
      await audit(ctx, "loop.archived", loop);
      return head(ctx, loop.id);
    },

    async measure(ctx: AppContext, loopId: string, versionId?: string) {
      assertCan(ctx, "workflows.view");
      const loop = await head(ctx, loopId);
      const version = await versionDoc(ctx, loop, versionId || loop.activeVersionId || loop.latestVersionId);
      return readLoopResults(repos, ctx, version);
    },

    async get(ctx: AppContext, loopId: string): Promise<Loop> {
      assertCan(ctx, "workflows.view");
      const loop = await head(ctx, loopId);
      if (loop.state === "active" && loop.schedulesEnabled && !await timerAuthority(ctx, loop).catch(() => null)) {
        return { ...loop, scheduleBlocked: true };
      }
      return loop;
    },

    async version(ctx: AppContext, loopId: string, versionId: string): Promise<LoopVersion> {
      assertCan(ctx, "workflows.view");
      return versionDoc(ctx, await head(ctx, loopId), versionId);
    },

    /** A version by id alone, for the object page; null for one in another workspace. */
    async findVersion(ctx: AppContext, versionId: string): Promise<LoopVersion | null> {
      assertCan(ctx, "workflows.view");
      const doc = await repos.documents.get<LoopVersion>(LOOP_VERSION_KIND, versionId);
      return doc && doc.workspaceId === ctx.workspaceId ? doc.data : null;
    },

    async list(ctx: AppContext, filter: { systemId?: string } = {}): Promise<Loop[]> {
      assertCan(ctx, "workflows.view");
      const docs = await repos.documents.list<Loop>(LOOP_KIND, { workspaceId: ctx.workspaceId, ...(filter.systemId ? { refId: filter.systemId } : {}) });
      return docs
        .filter((d) => d.workspaceId === ctx.workspaceId)
        .map((d) => d.data)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    /** Every version, oldest first. */
    async history(ctx: AppContext, loopId: string): Promise<LoopVersion[]> {
      assertCan(ctx, "workflows.view");
      const loop = await head(ctx, loopId);
      const docs: StoredDocument<LoopVersion>[] = await repos.documents.list<LoopVersion>(LOOP_VERSION_KIND, { workspaceId: ctx.workspaceId, refId: loop.id });
      return docs
        .filter((d) => d.workspaceId === ctx.workspaceId && d.data.loopId === loop.id)
        .map((d) => d.data)
        .sort((a, b) => a.seq - b.seq);
    },

    /** Start a run of the active version's pinned workflow, never the live design. */
    async startRun(ctx: AppContext, loopId: string, input: { trigger: WorkflowRun["trigger"]; input?: unknown; idempotencyKey?: string; actorLabel?: string; expectedVersion?: string; expectedActivation?: string; expectedActivationId?: string }): Promise<WorkflowRun> {
      assertCan(ctx, "runs.operate");
      const loop = await head(ctx, loopId);
      if (loop.state !== "active" || !loop.activeVersionId) throw new RunError("not_active", loop.state === "draft" ? "This loop is a draft. A person with the Admin role activates it first." : `This loop is ${loop.state}.`);
      if ((input.expectedVersion && input.expectedVersion !== loop.activeVersionId) ||
          (input.expectedActivationId !== undefined && input.expectedActivationId !== loop.activationId) ||
          (input.trigger === "schedule" && (!loop.schedulesEnabled || loop.activatedAt !== input.expectedActivation ||
            input.expectedActivationId !== loop.activationId))) {
        throw new RunError("conflict", "The active loop changed. Refresh before dispatch.");
      }
      const authority = input.trigger === "schedule" ? await timerAuthority(ctx, loop) : undefined;
      const version = await versionDoc(ctx, loop, loop.activeVersionId);
      const workflow = await storedWorkflow(ctx, version.content.workflow);
      return runs.start(ctx, {
        systemId: loop.systemId,
        trigger: input.trigger,
        input: input.input,
        idempotencyKey: input.idempotencyKey,
        actorLabel: input.actorLabel,
        ...(authority ? { triggerGuard: { kind: LOOP_KIND, id: loop.id, expectedRev: loop.rev, authority } } : {}),
        pinned: { snapshot: workflow.snapshot, versionId: workflow.versionId, loopId: loop.id, loopVersionId: version.id, loopActivationId: loop.activationId, headRev: loop.rev, rails: version.content.rails }
      });
    }
  };
}

export type LoopService = ReturnType<typeof createLoopService>;
