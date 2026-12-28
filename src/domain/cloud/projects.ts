import { z } from "zod";
import { decision, measured } from "./providers/guard-metrics";
import { hasCapability } from "@/lib/protocol/capabilities";
import { createSwitchService } from "@/domain/rails/switches";
import { eventId, RUN_EVENT_KIND } from "@/domain/rails/journal";
import { RunError } from "@/domain/runs/engine";
import { RUN_KIND, runSummaryRow } from "@/domain/runs/service";
import { createUsageService } from "@/domain/usage/service";
import type { AppContext, DocumentsRepository } from "@/lib/repositories/contracts";
import { absent, authorize, catalog, checkSharedText, conflict, read, record, uniqueId, type Runtime, type Version } from "./catalog";
import { busy, schedule, stagger } from "./dispatch";
import { CheckRequired, unchecked, type Observation, type Requirement } from "./providers/check";
import { assignment, type Benchmark, type Trial } from "./benchmark";
import { authorizeStart } from "./testing";
import { placementSummary, versionInfo } from "./records";
import { BENCHMARK_KIND, EVENT_KIND, PROJECT_KIND, RECEIPT_KIND, RELEASE_KIND, VERSION_SUMMARY } from "./kinds";
import { applyCommand, context, summaries, transitions, writes, type ProjectEvent, type Receipt } from "./transaction";
export type { ProjectEvent, QueueEntry, ReviewEntry } from "./transaction";
import { projectEvent, workflowEvent } from "./events";
import { CLOUD_LIMITS, parse } from "./plan";
import { advanceClock, attachedRun, commandSchema, finishChild, startProject,
  type Command, type Project } from "./runtime";

import { packet, projectInfo, response } from "./records";
export { projectInfo, type ProjectInfo } from "./records";
type Inserts = NonNullable<Parameters<DocumentsRepository["commit"]>[0]["inserts"]>;
const keySchema = z.string().trim().min(1).max(160);
const inputSchema = z.string().max(CLOUD_LIMITS.inputs);
const MAX_ATTEMPTS = 8;
function dispatchGuard({ actorId, actorType, userId, workspaceId, mcpTool }: AppContext, requiresOpen: boolean) {
  return { actorId, actorType, userId, workspaceId, requiresOpen, ...(mcpTool ? {mcpTool} : {}) };
}

export function projects(runtime: Runtime) {
  const { repos, runs, now } = runtime;
  const versions = catalog(runtime);
  async function inspect(workspace:string,req:Requirement):Promise<Observation>{
    try{
      const read=runtime.readProviders??(await import("@/lib/admetos/providers")).readProviders;
      const observation=await read(workspace,req);
      if(observation.workspace===workspace && observation.version===req.version)return observation;
    }catch{/* Provider errors remain private and never imply availability. */}
    return unchecked(req,workspace,now());
  }
  const switches = createSwitchService(repos);
  const usage = createUsageService(repos);
  async function enabled(ctx: AppContext) {
    if ((await switches.forWorkflow(ctx.workspaceId)).some((s) => s.mode !== "off")) {
      throw new RunError("kill_switch", "Workspace dispatch is stopped.");
    }
  }
  const get = (ctx: AppContext, id: string) => read<Project>(repos, ctx, PROJECT_KIND, id);
  const getVersion = (ctx: AppContext, key: string) => read<Version>(repos, ctx, RELEASE_KIND, key);

  async function start(ctx: AppContext, version: string, input: string, key: string, trial?: Trial) {
    authorize(ctx, "runs.operate", "runs:write");
    // Trial identity is shared between dispatchers. Two workers may race a slot, never start it twice.
    const id = await uniqueId("prj", trial ? [ctx.workspaceId, "trial", trial.benchmark, trial.slot]
      : [ctx.workspaceId, ctx.actorType, ctx.actorId, parse(keySchema, key)]);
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
    if (trial?.window !== undefined) {
      const suite = await read<Benchmark>(repos, ctx, BENCHMARK_KIND, trial.benchmark);
      const item = assignment(suite.info, trial.slot);
      if (item.baseline || item.version !== version || suite.info.testing?.revision !== trial.window ||
          suite.cases[item.index]?.input !== initial || !Number.isInteger(trial.slot) || trial.slot < 0 || trial.slot >= suite.info.trials)
        throw conflict("This project does not match the registered trial.");
    }
    const charged = authorizeStart(release, trial, now());
    const quota = await usage.canStartRun(ctx.workspaceId, ctx.plan);
    if (!quota.allowed) throw new RunError("quota_exceeded", quota.reason ?? "Run quota reached.");
    const started = [{ type: "started" }];
    const p = startProject({ id, version, input: initial }, context(ctx, release.plan, now()), started);
    if (trial) {
      p.trial = trial;
      p.name = release.plan.name + " / Test " + (trial.slot + 1);
    }
    const saved = await repos.documents.commit({
      put: { kind: PROJECT_KIND, id, workspaceId: ctx.workspaceId, refId: version, expectedRev: -1, data: p },
      guard: { kind: RELEASE_KIND, id: version, expectedRev: release.rev, ...(charged?.testing ? { notAfter: charged.testing.expiresAt } : {}) },
      dispatch: dispatchGuard(ctx, true),
      inserts: [transitions(ctx, p, started), ...summaries(ctx, p, release.plan), ...(charged ? [
        { kind: RELEASE_KIND, id: version, workspaceId: ctx.workspaceId, data: charged },
        { kind: VERSION_SUMMARY, id: version, workspaceId: ctx.workspaceId, data: versionInfo(charged) }
      ] : [])], events: [projectEvent(p, release.plan, started)]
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
    if (repos.documents.applyProject) {
      const { actorId, actorType, workspaceId, userId } = ctx;
      const request={ actorId, actorType, workspaceId, userId, ...(ctx.mcpTool ? {mcpTool:ctx.mcpTool} : {}), project: id, cmd, digest, receiptId };
      // Keep provider IO outside the database. Only a ready gated task needs this second pass.
      let applied = await repos.documents.applyProject({...request,at:now()});
      if ("check" in applied) {
        const providers=await inspect(workspaceId,applied.check);
        applied=await repos.documents.applyProject({...request,providers,at:now()});
        if ("check" in applied) throw conflict("The workspace check changed. Retry the same request.");
      }
      if ("error" in applied) throw new RunError(applied.code, applied.error);
      if ("result" in applied) return measured(applied.result,applied.guard);
      // A pinned child workflow also requires the run service and its execution rails.
    }
    const apply = (providers?:Observation) => dispatch(ctx, id, cmd, receiptId, digest, providers);
    // Human stops and independent tasks never queue behind a network check.
    if (cmd.op === "pause" || cmd.op === "cancel") return apply();
    try{return await schedule(ctx.workspaceId,id,()=>apply());}
    catch(error){
      if(!(error instanceof CheckRequired))throw error;
      const providers=await inspect(ctx.workspaceId,error.requirement);
      return schedule(ctx.workspaceId,id,()=>apply(providers));
    }
  }

  async function dispatch(ctx: AppContext, id: string, cmd: Command, receiptId: string, digest: string, providers?:Observation) {
    const receipt = async () => {
      const saved = await repos.documents.get<Receipt>(RECEIPT_KIND, receiptId);
      if (!saved) return null;
      if (saved.workspaceId !== ctx.workspaceId || saved.refId !== id) throw absent();
      if (saved.data.digest !== digest) throw conflict("This command key already has a different receipt.");
      return saved.data;
    };
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (attempt) await stagger(attempt - 1);
      const [before, existing] = await Promise.all([get(ctx, id), receipt()]);
      const release = await getVersion(ctx, before.version);
      const { plan } = release;
      if (["claim", "resume", "renew", "begin", "decide"].includes(cmd.op)) await enabled(ctx);
      if (existing) return response(await get(ctx, id), plan, existing.change, now(), true,release.hierarchy);
      const clock = context({...ctx,providers}, plan, now());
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
      const change = applyCommand(p, cmd, clock, changes);
      if (!changes.length) return response(p, plan, change, clock.at,false,release.hierarchy);
      const task = change.type === "claimed" ? plan.tasks.find((t) => t.id === change.taskId) : null;
      const commit = async (inserts: Inserts = [], child?: Parameters<typeof workflowEvent>[0]) => {
        const suite = p.trial && (p.state === "completed" || (release.hierarchy?.feedback && (p.state === "failed" || p.state === "canceled"))) ? await read<Benchmark>(repos, ctx, BENCHMARK_KIND, p.trial.benchmark) : undefined;
        const batch = writes(ctx, p, plan, changes, change, receiptId, digest, suite, release.hierarchy);
        const saved = await repos.documents.commit({
          dispatch: {...dispatchGuard(ctx, ["claim", "resume", "renew", "begin", "decide"].includes(cmd.op)),
            ...(providers ? {providers} : {})},
          put: batch.put, inserts: [...inserts, ...batch.inserts],
          events: [...batch.events, ...(child ? [workflowEvent(child, p.updatedAt)] : [])]
        });
        return saved.ok;
      };
      if (task?.workflowId) {
        const pin = await versions.pin(ctx, release, task.workflowId);
        try {
          await runs.start(ctx, {
            systemId: pin.workflowId, trigger: ctx.actorType === "agent" ? "mcp" : "manual", input: packet(p, plan, task.id,release.hierarchy),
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
      return measured(response(p, plan, change, clock.at,false,release.hierarchy),decision(changes));
    }
    throw busy();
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
      const allowed = ctx.actorType !== "agent" || hasCapability(ctx.capabilities, "systems:read");
      return { info: projectInfo(p, version.plan, now()), project: p, plan: version.plan, ...(version.hierarchy?{hierarchy:version.hierarchy}:{}),
        ...(version.placement && allowed ? { placement: placementSummary(version.placement) } : {}),
        ...(version.pool && allowed ? { pool:version.pool } : {}),
        ...(version.turns && allowed ? { turns:version.turns } : {}),
        ...(version.measuring && allowed ? { measuring:version.measuring } : {}),
        ...(version.reviewing && allowed ? { reviewing:version.reviewing } : {}), events };
    }
  };
}
