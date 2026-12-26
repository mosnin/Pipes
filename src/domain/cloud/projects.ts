import { z } from "zod";
import { createSwitchService } from "@/domain/rails/switches";
import { eventId, RUN_EVENT_KIND } from "@/domain/rails/journal";
import { RunError } from "@/domain/runs/engine";
import { RUN_KIND, runSummaryRow } from "@/domain/runs/service";
import { createUsageService } from "@/domain/usage/service";
import type { AppContext, DocumentsRepository } from "@/lib/repositories/contracts";
import { absent, authorize, catalog, checkSharedText, conflict, read, record, uniqueId, type Runtime, type Version } from "./catalog";
import { EVENT_KIND, PROJECT_KIND, RECEIPT_KIND, RELEASE_KIND, PROJECT_SUMMARY, REVIEW_INDEX, QUEUE_INDEX } from "./kinds";
import { projectEvent, workflowEvent } from "./events";
import { CLOUD_LIMITS, invalid, parse, type Plan } from "./plan";
import { advanceClock, attachedRun, commandSchema, finalize, finishChild, startProject, status, transition,
  type Change, type Context, type Project } from "./runtime";

type Inserts = NonNullable<Parameters<DocumentsRepository["commit"]>[0]["inserts"]>;
export type ProjectEvent = {
  projectId: string; rev: number; at: number; actor: string; actorType: AppContext["actorType"];
  changes: Change[]; state: Project["state"];
};
type Receipt = { digest: string; rev: number; change: Change };
const keySchema = z.string().trim().min(1).max(160);
const inputSchema = z.string().max(CLOUD_LIMITS.inputs);
const MAX_ATTEMPTS = 8;
const context = (ctx: AppContext, plan: Plan, at: number): Context => ({ plan, actor: { type: ctx.actorType, id: ctx.actorId }, at });
const transitions = (ctx: AppContext, p: Project, changes: Change[]) => ({
  kind: EVENT_KIND, id: p.id + "." + p.rev, refId: p.id, workspaceId: ctx.workspaceId,
  data: { projectId: p.id, rev: p.rev, at: p.updatedAt, actor: ctx.actorId, actorType: ctx.actorType, changes, state: p.state } satisfies ProjectEvent
});

export function projectInfo(p: Project, plan: Plan, at: number) {
  const { id, name, version, rev, state, createdAt, updatedAt, reason } = p;
  return { id, name, version, rev, state, createdAt, updatedAt, reason, ...status(p, plan, at) };
}

export type ProjectInfo = ReturnType<typeof projectInfo>;
export type QueueEntry = { id: string; rev: number; roles: string[]; nextCheck: number; updatedAt: number };
export type ReviewEntry = { id: string; name: string; updatedAt: number; items: { id: string; title: string; kind: "review" | "uncertain" }[] };

function summaries(ctx: AppContext, p: Project, plan: Plan) {
  const info = projectInfo(p, plan, p.updatedAt);
  const base = { id: p.id, workspaceId: ctx.workspaceId };
  const items: ReviewEntry["items"] = plan.tasks.flatMap((t): ReviewEntry["items"] => {
    if (info.uncertain.includes(t.id)) return [{ id: t.id, title: t.title, kind: "uncertain" }];
    if (p.state === "running" && info.reviews.includes(t.id)) return [{ id: t.id, title: t.title, kind: "review" }];
    return [];
  });
  const open = p.state === "running" || p.state === "paused";
  const roles = p.state === "running" && info.active < plan.policy.parallelism
    ? [...new Set(plan.tasks.filter((t) => info.ready.includes(t.id) && t.costMicros <= info.remaining).map((t) => t.role))] : [];
  const checks = Object.values(p.work).map((w) => w.until ?? (w.phase === "waiting" ? p.updatedAt + 10_000 : Infinity));
  return [
    { ...base, kind: PROJECT_SUMMARY, refId: p.version, data: info },
    { ...base, kind: REVIEW_INDEX, refId: open && items.length ? "pending" : "closed",
      data: { id: p.id, name: p.name, updatedAt: p.updatedAt, items } satisfies ReviewEntry },
    { ...base, kind: QUEUE_INDEX, refId: !open ? "closed" : roles.length ? "ready" : "waiting",
      data: { id: p.id, rev: p.rev, updatedAt: p.updatedAt, roles, nextCheck: Math.min(info.deadline, ...checks) } satisfies QueueEntry }
  ];
}

function packet(p: Project, plan: Plan, taskId: string) {
  const task = plan.tasks.find((t) => t.id === taskId)!;
  const item = p.work[taskId];
  const inputs = task.needs.map((id) => ({ id, output: p.work[id].result }));
  return { taskId, attempt: item.attempt, until: item.until, ...(item.runId ? { runId: item.runId } : {}),
    title: task.title, instructions: task.instructions ?? task.title, doneWhen: task.doneWhen,
    role: task.role, skills: task.skills, effect: task.effect, costLimitMicros: task.costMicros,
    goal: plan.goal, input: p.input, inputs };
}

function response(p: Project, plan: Plan, change: Change, at: number, replayed = false) {
  const item = change.taskId ? p.work[change.taskId] : undefined;
  const work = change.type === "claimed" && change.taskId && item && item.attempt === change.attempt && p.state === "running" &&
    (item.phase === "waiting" || (item.phase === "leased" && (item.until ?? 0) > at)) ? packet(p, plan, change.taskId) : undefined;
  return { projectId: p.id, state: p.state, rev: p.rev, change, replayed, ...(work ? { work } : {}) };
}

export function projects(runtime: Runtime) {
  const { repos, runs, now } = runtime;
  const versions = catalog(runtime);
  const switches = createSwitchService(repos);
  const usage = createUsageService(repos);
  async function enabled(ctx: AppContext) {
    if ((await switches.forWorkflow(ctx.workspaceId)).some((s) => s.mode !== "off")) {
      throw new RunError("kill_switch", "Workspace dispatch is stopped.");
    }
  }
  const get = (ctx: AppContext, id: string) => read<Project>(repos, ctx, PROJECT_KIND, id);
  const getVersion = (ctx: AppContext, key: string) => read<Version>(repos, ctx, RELEASE_KIND, key);

  async function start(ctx: AppContext, version: string, input: string, key: string) {
    authorize(ctx, "runs.operate", "runs:write");
    const id = await uniqueId("prj", [ctx.workspaceId, ctx.actorType, ctx.actorId, parse(keySchema, key)]);
    const release = await getVersion(ctx, version);
    const initial = parse(inputSchema, input);
    checkSharedText(initial);
    const existing = async () => {
      const prior = await repos.documents.get<Project>(PROJECT_KIND, id);
      if (!prior) return null;
      if (prior.workspaceId !== ctx.workspaceId) throw absent();
      if (prior.data.version !== version || prior.data.input !== initial) throw conflict("Start key already used with different input.");
      return projectInfo(prior.data, release.plan, now());
    };
    const seen = await existing();
    if (seen) return seen;
    await enabled(ctx);
    if (release.state !== "published") throw new RunError("release_gate", "A person must publish this exact version before dispatch.");
    const quota = await usage.canStartRun(ctx.workspaceId, ctx.plan);
    if (!quota.allowed) throw new RunError("quota_exceeded", quota.reason ?? "Run quota reached.");
    const p = startProject({ id, version, input: initial }, context(ctx, release.plan, now()));
    const started = [{ type: "started" }];
    const saved = await repos.documents.commit({
      put: { kind: PROJECT_KIND, id, workspaceId: ctx.workspaceId, refId: version, expectedRev: -1, data: p },
      guard: { kind: RELEASE_KIND, id: version, expectedRev: release.rev },
      inserts: [transitions(ctx, p, started), ...summaries(ctx, p, release.plan)], events: [projectEvent(p, release.plan, started)]
    });
    if (!saved.ok) {
      const found = await existing();
      if (found) return found;
      throw conflict("The release changed before launch. Check its status.");
    }
    await record(repos, ctx, "project", id, "project.started");
    await usage.record(ctx.workspaceId, "run_started", { actorType: ctx.actorType, id: "start_" + p.id });
    return projectInfo(p, release.plan, now());
  }

  async function execute(ctx: AppContext, id: string, input: unknown, key: string) {
    authorize(ctx, "runs.operate", "runs:write");
    const cmd = parse(commandSchema, input);
    checkSharedText(cmd);
    const receiptId = await uniqueId("ack", [ctx.workspaceId, id, ctx.actorType, ctx.actorId, parse(keySchema, key)]);
    const digest = await uniqueId("cmd", cmd);
    const receipt = async () => {
      const saved = await repos.documents.get<Receipt>(RECEIPT_KIND, receiptId);
      if (!saved) return null;
      if (saved.workspaceId !== ctx.workspaceId || saved.refId !== id) throw absent();
      if (saved.data.digest !== digest) throw conflict("This command key already has a different receipt.");
      return saved.data;
    };
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const before = await get(ctx, id);
      const release = await getVersion(ctx, before.version);
      const { plan } = release;
      const existing = await receipt();
      if (existing) return response(await get(ctx, id), plan, existing.change, now(), true);
      if (["claim", "resume", "renew", "decide"].includes(cmd.op)) await enabled(ctx);
      const clock = context(ctx, plan, now());
      const p = structuredClone(before);
      const changes = advanceClock(p, clock);
      if ((cmd.op === "sync" || cmd.op === "claim") && ["running", "paused"].includes(p.state)) {
        for (const task of plan.tasks) {
          const item = p.work[task.id];
          if (item.phase !== "waiting" || !item.runId) continue;
          const child = await runs.get(ctx, item.runId);
          if (child.project?.id !== p.id || child.project.taskId !== task.id) throw absent();
          if (finishChild(p, task, plan, clock.at, child)) changes.push({ type: "child_" + child.status, taskId: task.id, costMicros: child.costMicros ?? 0 });
        }
      }
      finalize(p, plan);
      const terminal = !["running", "paused"].includes(p.state);
      if (terminal && !changes.length && cmd.op === "sync") return response(p, plan, { type: "sync" }, clock.at);
      const change = terminal && changes.length ? changes[changes.length - 1] : transition(p, cmd, clock);
      if (change.type !== "idle" && change.type !== "busy" && change.type !== "sync" && !changes.includes(change)) changes.push(change);
      if (!changes.length) return response(p, plan, change, clock.at);
      finalize(p, plan);
      p.rev++;
      p.updatedAt = clock.at;
      const task = change.type === "claimed" ? plan.tasks.find((t) => t.id === change.taskId) : null;
      const ack: Receipt = { digest, change, rev: p.rev };
      const commit = async (inserts: Inserts = [], child?: Parameters<typeof workflowEvent>[0]) => {
        if (new TextEncoder().encode(JSON.stringify(p)).length > 850_000) invalid("Shorten the result and return a reference to the full artifact.");
        const saved = await repos.documents.commit({
          put: { kind: PROJECT_KIND, id, workspaceId: ctx.workspaceId, refId: p.version, expectedRev: before.rev, data: p },
          inserts: [...inserts, ...summaries(ctx, p, plan), transitions(ctx, p, changes), { kind: RECEIPT_KIND, id: receiptId, workspaceId: ctx.workspaceId, refId: id, data: ack }],
          events: [projectEvent(p, plan, changes), ...(child ? [workflowEvent(child, p.updatedAt)] : [])]
        });
        return saved.ok;
      };
      if (task?.workflowId) {
        const pin = await versions.pin(ctx, release, task.workflowId);
        try {
          await runs.start(ctx, {
            systemId: pin.workflowId, trigger: ctx.actorType === "agent" ? "mcp" : "manual", input: packet(p, plan, task.id),
            linked: {
              snapshot: pin.snapshot, versionId: pin.versionId,
              project: { id, taskId: task.id, deadline: p.createdAt + plan.policy.deadlineMs, maxCostMicros: task.costMicros },
              commit: async (run, event) => {
                attachedRun(p, task, run.id);
                return commit([
                  runSummaryRow(run, run.startedAt),
                  { kind: RUN_KIND, id: run.id, workspaceId: ctx.workspaceId, refId: run.systemId, data: run },
                  { kind: RUN_EVENT_KIND, id: eventId(run.id, 1), workspaceId: ctx.workspaceId, refId: run.id, data: event }
                ], run);
              }
            }
          });
        } catch (error) {
          if (error instanceof RunError && error.code === "conflict") continue;
          throw error;
        }
      } else if (!await commit()) continue;
      await record(repos, ctx, "project", id, "project." + change.type);
      if (p.state === "canceled" || p.state === "failed") {
        await Promise.allSettled(Object.values(p.work).flatMap((w) => w.phase === "waiting" && w.runId ? [runs.cancel(ctx, w.runId, "Parent project stopped.")] : []));
      }
      return response(p, plan, change, clock.at);
    }
    throw conflict("Dispatch is busy. Retry with the same command key.");
  }

  return { start, execute,
    async detail(ctx: AppContext, id: string, includeHistory = false) {
      authorize(ctx, "workflows.view", "runs:read");
      const p = await get(ctx, id);
      const version = await getVersion(ctx, p.version);
      const events = includeHistory ? (repos.documents.recent
        ? await repos.documents.recent<ProjectEvent>(EVENT_KIND, ctx.workspaceId, 100, id)
        : await repos.documents.list<ProjectEvent>(EVENT_KIND, { workspaceId: ctx.workspaceId, refId: id }))
        .filter((row) => row.workspaceId === ctx.workspaceId).map((r) => r.data).sort((a, b) => b.rev - a.rev).slice(0, 100) : [];
      return { info: projectInfo(p, version.plan, now()), project: p, plan: version.plan, events };
    }
  };
}
