import { expectedCalibrationError } from "@/domain/evals/calibration";
import { wilson } from "@/domain/evals/estimators";
import { capacity, combineMeters, type Project } from "./runtime";
import type { Plan } from "./plan";
import type { Report, Version } from "./records";

/** A single overwriteable projection per project. No notes, actors, prompts or outputs. */
export function outcomeOf(project: Project, plan: Plan) {
  const { assessment, work } = project;
  const usage = capacity(project, plan);
  return {
    state: project.state, endedAt: assessment?.endedAt ?? project.updatedAt,
    elapsedMs: Math.max(0, (assessment?.endedAt ?? project.updatedAt) - project.createdAt),
    costMicros: usage.spent, unresolvedMicros: usage.reserved,
    outcome: assessment?.outcome, independent: assessment?.independent,
    tasks: plan.tasks.flatMap(({ id }) => {
      const { attempt, phase, finishedAt, firstClaimedAt, charged } = work[id];
      if (!attempt && phase === "pending") return [];
      return [{ id, phase, attempt, charged, ...(work[id].usage ? { usage: work[id].usage } : {}), elapsedMs: firstClaimedAt === undefined || finishedAt === undefined
        ? undefined : Math.max(0, finishedAt - firstClaimedAt) }];
    })
  };
}
export type Outcome = ReturnType<typeof outcomeOf>;

function quantile(values: number[], q: number) {
  return values.length ? values.sort((a, b) => a - b)[Math.ceil(values.length * q) - 1] : null;
}
const rate = (yes: number, total: number) => total ? wilson(yes, total) : null;

/** Descriptive statistics. The review denominator, censoring and forecast cohort are explicit. */
export function measure(v: Version, rows: Outcome[], forecast?: Report, more = false) {
  const closed = rows.filter((r) => r.state === "completed" || r.state === "failed");
  const completed = closed.filter((r) => r.state === "completed");
  const graded = completed.filter((r) => r.outcome);
  const independent = graded.filter((r) => r.independent);
  const accepted = graded.filter((r) => r.outcome === "accepted").length;
  const needsChanges = graded.filter((r) => r.outcome === "needs_changes").length;
  const unsafe = graded.filter((r) => r.outcome === "unsafe").length;
  const spent = closed.reduce((total, r) => total + r.costMicros, 0);
  const attempts = new Map<string, Outcome["tasks"]>();
  for (const row of closed) for (const t of row.tasks) {
    let samples = attempts.get(t.id);
    if (!samples) attempts.set(t.id, samples = []);
    samples.push(t);
  }
  const tasks = v.plan.tasks.flatMap((task) => {
    const samples = attempts.get(task.id);
    if (!samples?.length) return [];
    const elapsed = samples.flatMap((s) => s.elapsedMs === undefined ? [] : [s.elapsedMs]);
    const failed = samples.filter((s) => s.phase === "failed" || s.phase === "rejected").length;
    const retried = samples.filter((s) => s.attempt > 1).length;
    const unfinished = samples.filter((s) => !["failed", "rejected", "done"].includes(s.phase)).length;
    const usage = combineMeters(...samples.map((s) => s.usage));
    return [{ id: task.id, ...(usage.receipts ? { usage } : {}), seen: samples.length, failed, retried, unfinished, measured: elapsed.length,
      p50Ms: quantile(elapsed, 0.5), p95Ms: quantile(elapsed, 0.95), plannedMs: task.durationMs,
      costMicros: samples.reduce((total, s) => total + s.charged, 0) }];
  }).sort((a, b) => b.failed - a.failed || b.retried - a.retried || b.costMicros - a.costMicros);
  const published = forecast && forecast.id === v.evaluationId && forecast.version === v.id ? forecast.report.control : null;
  const reliability = rate(completed.length, closed.length);
  // One released forecast for all projects. Splitting identical forecasts into bins by outcome creates false error.
  const predictions = published ? closed.map((r) => ({ p: published.interval.estimate, y: Number(r.state === "completed") })) : [];
  const calibration = predictions.length ? {
    n: predictions.length, absoluteGap: expectedCalibrationError(predictions, 1).ece,
    brier: predictions.reduce((sum, x) => sum + (x.p - x.y) ** 2, 0) / predictions.length
  } : null;
  return {
    version: v.id, projects: rows.length, more, canceled: rows.filter((r) => r.state === "canceled").length,
    completed: completed.length, failed: closed.length - completed.length,
    reliability, calibration, p50Ms: quantile(closed.map((r) => r.elapsedMs), 0.5), p95Ms: quantile(closed.map((r) => r.elapsedMs), 0.95),
    usage: combineMeters(...tasks.map((s) => s.usage)),
    attempts: closed.reduce((n, r) => n + r.tasks.reduce((a, t) => a + t.attempt, 0), 0),
    costMicros: spent, meanCostMicros: closed.length ? Math.round(spent / closed.length) : null,
    costPerCompletionMicros: completed.length ? Math.round(spent / completed.length) : null,
    unresolvedMicros: rows.reduce((total, r) => total + r.unresolvedMicros, 0),
    canceledCostMicros: rows.filter((r) => r.state === "canceled").reduce((total, r) => total + r.costMicros, 0),
    forecast: published && { report: v.evaluationId, reliability: published.interval, p95Ms: published.p95Ms, meanCostMicros: published.meanCostMicros },
    reviews: { graded: graded.length, accepted, needsChanges, unsafe, coverage: completed.length ? graded.length / completed.length : null,
      acceptance: rate(accepted, graded.length), independent: independent.length,
      independentAcceptance: rate(independent.filter((r) => r.outcome === "accepted").length, independent.length) },
    tasks
  };
}
export type Evidence = ReturnType<typeof measure>;
