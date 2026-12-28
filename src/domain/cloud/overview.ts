import { recent, outcomes } from "./window";
import { activityFeed, type Activity } from "./activity";
import { eligible } from "@/lib/convex/workOffers";
import type { Loop } from "@/domain/loops/types";
import { LOOP_KIND } from "@/domain/loops/service";
import { RUN_KIND, runSummaryRow, type LiveRun } from "@/domain/runs/service";
import type { WorkflowRun } from "@/domain/runs/types";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { ALERTS, WIDTH, HISTORY } from "./metrics";
import { RunError } from "@/domain/runs/engine";
import { SHADOW_LIMIT, shadow } from "./shadow";
import type { Project } from "./runtime";
import { measure } from "./evidence";
import { absent, authorize, read, type Version, type Report, type ReportInfo, type VersionInfo } from "./catalog";
import type { BenchmarkInfo } from "./benchmark";
import { OUTCOME_KIND, PROJECT_KIND, BENCHMARK_SUMMARY, TRIAL_SUMMARY, RELEASE_KIND, EVAL_KIND, PROJECT_SUMMARY, REPORT_SUMMARY, RUN_SUMMARY, VERSION_SUMMARY, REVIEW_INDEX, QUEUE_INDEX } from "./kinds";
import { catalog, INDEX, LOG, type LogEntry, type Catalog } from "@/domain/studio/ledger";
import type { IndexEntry } from "@/domain/studio/release";
import type { ProjectInfo, QueueEntry, ReviewEntry } from "./projects";

export async function compareDecision(repos: RepositorySet, ctx: AppContext, id: string) {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  if (ctx.actorType === "agent" && (!ctx.capabilities?.includes("runs:read") || !ctx.capabilities.includes("systems:read")))
    throw new RunError("not_allowed", "Decision comparison needs explicit systems:read and runs:read grants.");
  if (repos.documents.compareDecision) {
    const result = await repos.documents.compareDecision(ctx.workspaceId, id);
    if (!result) throw absent();
    return result;
  }
  const v = await read<Version>(repos, ctx, RELEASE_KIND, id);
  if (!v.threshold || !v.parent) throw absent();
  const parent = await read<Version>(repos, ctx, RELEASE_KIND, v.parent);
  const window = await recent(repos, ctx, OUTCOME_KIND, SHADOW_LIMIT + 1, parent.id);
  const projects = await Promise.all(window.slice(0, SHADOW_LIMIT).map(async (row) => {
    const p = await repos.documents.get<Project>(PROJECT_KIND, row.id);
    return p?.workspaceId === ctx.workspaceId && p.refId === parent.id && p.data.id === row.id ? p.data : null;
  }));
  const result = shadow(v, projects, window.length > SHADOW_LIMIT);
  if (!result) throw absent();
  return result;
}

export async function evidence(repos: RepositorySet, ctx: AppContext, id: string) {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  const v = await read<Version>(repos, ctx, RELEASE_KIND, id);
  const [{ rows, more }, forecast] = await Promise.all([
    outcomes(repos, ctx, id),
    v.evaluationId ? read<Report>(repos, ctx, EVAL_KIND, v.evaluationId) : undefined
  ]);
  return measure(v, rows, forecast, more);
}

export { recent } from "./window";

export async function reviews(repos: RepositorySet, ctx: AppContext) {
  authorize(ctx, "workflows.view", "runs:read");
  const rows = await recent<ReviewEntry>(repos, ctx, REVIEW_INDEX, 101, "pending", true);
  const items = rows.slice(0, 100).flatMap(({ data }) => data.items.map((task) => ({ project: data.id, name: data.name, at: data.updatedAt, ...task })));
  return { items, more: rows.length > 100 };
}

export async function queue(repos: RepositorySet, ctx: AppContext, now: number, role?: string, limit = 10, readOnly = false, measurement = false, cursor?: string, turn=false,toolkits?:string[],signal=false,timed=false) {
  authorize(ctx, "workflows.view", "runs:read");
  if(timed&&(!readOnly||measurement||turn||signal||toolkits?.length))
    throw new RunError("bad_request","Select timed work on its own with readOnly set.");
  if(signal&&(measurement||turn))throw new RunError("bad_request","Select only signal work.");
  if(measurement&&turn)throw new RunError("bad_request","Choose either turn work or measurements.");
  const size = Math.max(1, Math.min(30, Math.trunc(limit)));
  const principal = ctx.actorType + ":" + ctx.actorId;
  const supported=toolkits??(ctx.actorType==="agent"?[]:undefined);
  if (repos.documents.findWork) return repos.documents.findWork<QueueEntry>({ ...(supported?{toolkits:supported}:{}),workspaceId: ctx.workspaceId, now, role, readOnly, principal, ...(cursor ? { cursor } : {}), ...(measurement?{measurement}:{}), ...(turn?{turn}:{}), ...(signal?{signal}:{}), ...(timed?{timed}:{}), limit: size });
  // Local stores have no secondary tables. Filter before applying a bound, just as the production index does.
  const active = (await repos.documents.list<QueueEntry>(QUEUE_INDEX, { workspaceId: ctx.workspaceId }))
    .filter((r) => r.workspaceId === ctx.workspaceId && r.refId !== "closed");
  const ready = active.flatMap((r) => {
    const offer = r.refId === "ready" && eligible(r.data, role, readOnly, measurement, principal, turn,supported,now,signal,timed);
    return offer ? [offer] : [];
  }).sort((a, b) => a.updatedAt - b.updatedAt);
  const due = active.filter((r) => r.data.nextCheck <= now).sort((a, b) => a.data.nextCheck - b.data.nextCheck).map((r) => r.id);
  const result: { ready: QueueEntry[]; due: string[]; more: boolean; cursor?: string } =
    { ready: ready.slice(0, size), due: due.slice(0, size), more: ready.length > size || due.length > size };
  return result;
}

/** Bounded projections for the workspace. Old run journals stay available through Runs. */
export async function overview(repos: RepositorySet, ctx: AppContext, limit = 80) {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  const size = Math.min(150, Math.max(1, limit));
  const [versions, projects, reports, summaries, systems, loops, runningTests, tests, models, experiments] = await Promise.all([
    recent<VersionInfo>(repos, ctx, VERSION_SUMMARY, size),
    recent<ProjectInfo>(repos, ctx, PROJECT_SUMMARY, size),
    recent<ReportInfo>(repos, ctx, REPORT_SUMMARY, size),
    recent<LiveRun>(repos, ctx, RUN_SUMMARY, size),
    repos.systems.list(ctx.workspaceId),
    recent<Loop>(repos, ctx, LOOP_KIND, size),
    recent<ProjectInfo>(repos, ctx, TRIAL_SUMMARY, size, "open"),
    recent<BenchmarkInfo>(repos, ctx, BENCHMARK_SUMMARY, size),
    recent<IndexEntry>(repos,ctx,INDEX,size+1),
    recent<LogEntry>(repos,ctx,LOG,size+1)
  ]);
  // A bounded bridge for stores that predate run projections.
  const runs = summaries.length ? summaries.map((s) => s.data)
    : (await recent<WorkflowRun>(repos, ctx, RUN_KIND, Math.min(size, 10))).map((r) => runSummaryRow(r.data, r.updatedAt).data);
  return {
    workspace: { id: ctx.workspaceId, name: ctx.workspaceName ?? "Workspace", role: ctx.role, plan: ctx.plan },
    window: size,
    ...(!models.length && !experiments.length ? {} : {studio:catalog(models.slice(0,size).map(m=>m.data),
      experiments.slice(0,size).map(m=>m.data),models.length>size || experiments.length>size) as Catalog}),
    versions: versions.map((r) => r.data),
    reports: reports.map((r) => r.data),
    benchmarks: tests.map(({ data: { id, name, version, baseline, retestOf } }) => ({ id, name, version, baseline, ...(retestOf ? {retestOf} : {}) })),
    // Large test campaigns must never evict live projects. Closed trials stay in their report.
    projects: [...projects, ...runningTests].map((r) => r.data).sort((a, b) => b.updatedAt - a.updatedAt),
    runs,
    workflows: systems.filter((s) => s.workspaceId === ctx.workspaceId && !s.archivedAt).map(({ id, name, updatedAt }) => ({ id, name, updatedAt })),
    loops: loops.map(({ data: { id, name, systemId, objective, state, versionCount, updatedAt } }) => ({ id, name, systemId, objective, state, versionCount, updatedAt }))
  };
}
export type Overview = Awaited<ReturnType<typeof overview>>;

export type { Activity } from "./activity";
export async function activity(repos: RepositorySet, ctx: AppContext, limit = 30): Promise<Activity[]> {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  const [projects, runs, evaluations, versions, alert] = await Promise.all([
    recent<ProjectInfo>(repos, ctx, PROJECT_SUMMARY, limit),
    recent<LiveRun>(repos, ctx, RUN_SUMMARY, limit),
    recent<ReportInfo>(repos, ctx, REPORT_SUMMARY, limit),
    recent<VersionInfo>(repos, ctx, VERSION_SUMMARY, limit),
    ctx.actorType === "user" ? repos.documents.get<Activity>(ALERTS, ctx.workspaceId) : null
  ]);
  const feed = activityFeed(projects.map((r) => r.data), runs.map((r) => r.data),
    evaluations.map((r) => r.data), versions.map((r) => r.data), limit);
  if (alert?.workspaceId !== ctx.workspaceId || Date.now() - alert.data.at >= WIDTH * HISTORY) return feed;
  return [alert.data, ...feed].sort((a, b) => b.at - a.at).slice(0, limit);
}
