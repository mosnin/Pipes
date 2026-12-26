import { activityFeed, type Activity } from "./activity";
import { eligible } from "@/lib/convex/workOffers";
import type { Loop } from "@/domain/loops/types";
import { LOOP_KIND } from "@/domain/loops/service";
import { RUN_KIND, runSummaryRow, type LiveRun } from "@/domain/runs/service";
import type { WorkflowRun } from "@/domain/runs/types";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { ALERTS, WIDTH, HISTORY } from "./metrics";
import { measure, type Outcome } from "./evidence";
import { authorize, read, type Version, type Report, type ReportInfo, type VersionInfo } from "./catalog";
import type { BenchmarkInfo } from "./benchmark";
import { BENCHMARK_SUMMARY, TRIAL_SUMMARY, RELEASE_KIND, OUTCOME_KIND, EVAL_KIND, PROJECT_SUMMARY, REPORT_SUMMARY, RUN_SUMMARY, VERSION_SUMMARY, REVIEW_INDEX, QUEUE_INDEX } from "./kinds";
import type { ProjectInfo, QueueEntry, ReviewEntry } from "./projects";

export async function evidence(repos: RepositorySet, ctx: AppContext, id: string) {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  const v = await read<Version>(repos, ctx, RELEASE_KIND, id);
  const count = 150;
  const [rows, forecast] = await Promise.all([
    recent<Outcome>(repos, ctx, OUTCOME_KIND, count + 1, id),
    v.evaluationId ? read<Report>(repos, ctx, EVAL_KIND, v.evaluationId) : undefined
  ]);
  return measure(v, rows.slice(0, count).map((r) => r.data), forecast, rows.length > count);
}

export async function recent<T>(repos: RepositorySet, ctx: AppContext, kind: string, limit: number, refId?: string, oldest = false) {
  const { documents } = repos;
  const rows = documents.recent
    ? await documents.recent<T>(kind, ctx.workspaceId, limit, refId, oldest)
    : (await documents.list<T>(kind, { workspaceId: ctx.workspaceId, refId })).sort((a, b) => (oldest ? -1 : 1) * b.updatedAt.localeCompare(a.updatedAt));
  return rows.filter((d) => d.workspaceId === ctx.workspaceId && (refId === undefined || d.refId === refId)).slice(0, limit);
}

export async function reviews(repos: RepositorySet, ctx: AppContext) {
  authorize(ctx, "workflows.view", "runs:read");
  const rows = await recent<ReviewEntry>(repos, ctx, REVIEW_INDEX, 101, "pending", true);
  const items = rows.slice(0, 100).flatMap(({ data }) => data.items.map((task) => ({ project: data.id, name: data.name, at: data.updatedAt, ...task })));
  return { items, more: rows.length > 100 };
}

export async function queue(repos: RepositorySet, ctx: AppContext, now: number, role?: string, limit = 10, readOnly = false) {
  authorize(ctx, "workflows.view", "runs:read");
  const size = Math.max(1, Math.min(30, Math.trunc(limit)));
  if (repos.documents.findWork) return repos.documents.findWork<QueueEntry>({ workspaceId: ctx.workspaceId, now, role, readOnly, limit: size });
  // Local stores have no secondary tables. Filter before applying a bound, just as the production index does.
  const active = (await repos.documents.list<QueueEntry>(QUEUE_INDEX, { workspaceId: ctx.workspaceId }))
    .filter((r) => r.workspaceId === ctx.workspaceId && r.refId !== "closed");
  const ready = active.flatMap((r) => {
    const offer = r.refId === "ready" && eligible(r.data, role, readOnly);
    return offer ? [offer] : [];
  }).sort((a, b) => a.updatedAt - b.updatedAt);
  const due = active.filter((r) => r.data.nextCheck <= now).sort((a, b) => a.data.nextCheck - b.data.nextCheck).map((r) => r.id);
  return { ready: ready.slice(0, size), due: due.slice(0, size), more: ready.length > size || due.length > size };
}

/** Bounded projections for the workspace. Old run journals stay available through Runs. */
export async function overview(repos: RepositorySet, ctx: AppContext, limit = 80) {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  const size = Math.min(150, Math.max(1, limit));
  const [versions, projects, reports, summaries, systems, loops, runningTests, tests] = await Promise.all([
    recent<VersionInfo>(repos, ctx, VERSION_SUMMARY, size),
    recent<ProjectInfo>(repos, ctx, PROJECT_SUMMARY, size),
    recent<ReportInfo>(repos, ctx, REPORT_SUMMARY, size),
    recent<LiveRun>(repos, ctx, RUN_SUMMARY, size),
    repos.systems.list(ctx.workspaceId),
    recent<Loop>(repos, ctx, LOOP_KIND, size),
    recent<ProjectInfo>(repos, ctx, TRIAL_SUMMARY, size, "open"),
    recent<BenchmarkInfo>(repos, ctx, BENCHMARK_SUMMARY, size)
  ]);
  // A bounded bridge for stores that predate run projections.
  const runs = summaries.length ? summaries.map((s) => s.data)
    : (await recent<WorkflowRun>(repos, ctx, RUN_KIND, Math.min(size, 10))).map((r) => runSummaryRow(r.data, r.updatedAt).data);
  return {
    workspace: { id: ctx.workspaceId, name: ctx.workspaceName ?? "Workspace", role: ctx.role, plan: ctx.plan },
    window: size,
    versions: versions.map((r) => r.data),
    reports: reports.map((r) => r.data),
    benchmarks: tests.map(({ data: { id, name, version, baseline } }) => ({ id, name, version, baseline })),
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
