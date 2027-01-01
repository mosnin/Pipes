import { objectUrn, type RecordChange } from "@/lib/admetos/events-contract";
import type { WorkflowRun } from "@/domain/runs/types";
import type { Evaluation } from "./evaluation";
import type { Change, Project } from "./runtime";
import type { Plan } from "./plan";
import { capacity } from "./runtime";

function state(status: WorkflowRun["status"] | Project["state"]) {
  if (status === "completed") return "succeeded";
  if (status === "paused" || status === "waiting_approval") return "queued";
  return status;
}

/** The bus receives counts and typed links. Prompts, names, tokens, notes and output stay local. */
export function workflowEvent(run: WorkflowRun, at: number): RecordChange {
  return {
    change: "run.changed", kind: "run", id: run.id, version: run.rev, at,
    card: { is: "run", title: "Workflow run", state: state(run.status) },
    links: [
      { rel: "from", urn: objectUrn("workflow", run.systemId) },
      ...(run.project ? [{ rel: "part_of" as const, urn: objectUrn("project", run.project.id) }] : [])
    ],
    data: { status: run.status, revision: run.rev ?? 0, completed: run.steps.filter((s) => s.completedAt).length,
      durationMs: Math.max(0, at - Date.parse(run.startedAt)), costMicros: run.costMicros ?? 0 }
  };
}

export function projectEvent(p: Project, plan: Plan, changes: Change[]): RecordChange {
  return {
    change: "project.changed", kind: "project", id: p.id, version: p.rev, at: p.updatedAt,
    card: { is: "run", title: "System project", state: state(p.state) },
    links: [{ rel: "from", urn: objectUrn("blueprint", p.version) },
      ...(p.trial ? [{ rel: "part_of" as const, urn: objectUrn("benchmark", p.trial.benchmark) }] : [])],
    data: { status: p.state, revision: p.rev, transition: changes.at(-1)?.type ?? "started",
      elapsedMs: (p.assessment?.endedAt ?? p.updatedAt) - p.createdAt, ...capacity(p, plan),
      ...changes.find((c) => c.usage)?.usage,
      ...(p.assessment ? { outcome: p.assessment.outcome, independent: p.assessment.independent } : {}) }
  };
}

export function evaluationEvent(id: string, version: string, report: Evaluation, at: number): RecordChange {
  return {
    change: "evaluation.recorded", kind: "evaluation", id, at,
    card: { is: "run", title: "System simulation", state: "succeeded" },
    links: [{ rel: "about", urn: objectUrn("blueprint", version) }],
    data: { mode: report.kind, trials: report.trials, passed: report.control.passed,
      targetDecision: report.verdict, gains: report.gains, regressions: report.regressions }
  };
}
