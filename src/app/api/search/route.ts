import { NextResponse } from "next/server";
import { getServerApp } from "@/lib/composition/server";
import { createWorkflowServices } from "@/domain/workflow";
import { authorize } from "@/domain/cloud/catalog";
import { BENCHMARK_SUMMARY, PROJECT_SUMMARY, RUN_SUMMARY, VERSION_SUMMARY } from "@/domain/cloud/kinds";
import { recent } from "@/domain/cloud/overview";
import type { ProjectInfo, VersionInfo } from "@/domain/cloud/records";
import type { BenchmarkInfo } from "@/domain/cloud/benchmark";
import type { LiveRun } from "@/domain/runs/service";
import { searchWorkspace } from "@/domain/cloud/search";

export async function GET(request: Request) {
  try {
    const { ctx, services, repositories } = await getServerApp();
    authorize(ctx, "workflows.view", "runs:read");
    const query = new URL(request.url).searchParams.get("q") ?? "";
    const latest = async <T,>(kind: string) => (await recent<T>(repositories, ctx, kind, 80)).map(({ data }) => data);
    const [workflows, runs, projects, versions, benchmarks] = await Promise.all([
      services.systems.list(ctx), latest<LiveRun>(RUN_SUMMARY), latest<ProjectInfo>(PROJECT_SUMMARY),
      latest<VersionInfo>(VERSION_SUMMARY), latest<BenchmarkInfo>(BENCHMARK_SUMMARY)
    ]);
    const data = searchWorkspace({
      workflows: workflows.filter((w) => w.workspaceId === ctx.workspaceId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      runs: runs.length ? runs : await createWorkflowServices(repositories).runs.listForWorkspace(ctx),
      projects, versions, benchmarks
    }, query);
    return NextResponse.json({ ok: true, data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "search_failed", message: "Could not search this workspace." }, { status: 400 });
  }
}
