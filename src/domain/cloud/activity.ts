import type { LiveRun } from "@/domain/runs/service";
import type { ProjectInfo, ReportInfo, VersionInfo } from "./records";

export type Activity = { id: string; at: number; title: string; detail: string; href: string; topic: "review" | "issue" | "completed" | "progress" };

export function activityFeed(projects: ProjectInfo[], runs: LiveRun[], evaluations: ReportInfo[], versions: VersionInfo[], limit = 30): Activity[] {
  const rows: Activity[] = [
    ...projects.map((p): Activity => ({
      id: p.id + "." + p.rev, title: p.name, href: "/projects/" + p.id, at: p.updatedAt,
      topic: p.state === "failed" || p.uncertain.length ? "issue" : p.state === "completed" ? "completed" : p.reviews.length && p.state === "running" ? "review" : "progress",
      detail: p.uncertain.length ? "Check an unresolved action" : p.reviews.length && p.state === "running" ? "Review a project task" : `Project ${p.state} · ${p.completed} of ${p.total} tasks`
    })),
    ...runs.map((r): Activity => ({
      id: r.id + "." + r.rev, at: Date.parse(r.updatedAt), title: r.systemName, href: "/runs/" + r.id,
      topic: r.status === "failed" ? "issue" : r.status === "waiting_approval" ? "review" : r.status === "completed" ? "completed" : "progress",
      detail: r.status === "waiting_approval" ? "Approval needed" : `Run ${r.status} · ${r.stepCount} steps`
    })),
    ...evaluations.map((e): Activity => ({
      id: e.id, at: e.createdAt, title: "System evaluation", detail: `${e.passed} of ${e.trials} simulations passed`,
      topic: e.verdict === "hold" ? "issue" : "completed", href: "/evaluations?report=" + e.id
    })),
    ...versions.map((v): Activity => ({
      id: v.id + "." + v.rev, at: v.reviewedAt ?? v.createdAt, title: v.name, detail: v.state === "draft" ? "Draft created" : "System " + v.state,
      topic: "progress", href: "/systems?version=" + v.id
    }))
  ];
  return rows.sort((a, b) => b.at - a.at || a.id.localeCompare(b.id)).slice(0, limit);
}
