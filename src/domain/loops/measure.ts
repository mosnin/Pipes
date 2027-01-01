import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import type { LoopExecution } from "@/domain/runs/service";
import { wilson } from "@/domain/evals/estimators";
import { LOOP_RUN_KIND } from "./kinds";
import type { LoopVersion } from "./types";

function metrics(rows: LoopExecution[]) {
  const finished = rows.filter((r) => r.status === "completed" || r.status === "failed");
  const completed = finished.filter((r) => r.status === "completed").length;
  const canceled = rows.filter((r) => r.status === "canceled").length;
  const spent = finished.reduce((sum, r) => sum + r.costMicros, 0);
  const times = finished.flatMap((r) => r.endedAt ? [Math.max(0, Date.parse(r.endedAt) - Date.parse(r.startedAt))] : []).sort((a, b) => a - b);
  return {
    completed, failed: finished.length - completed, canceled, open: rows.length - finished.length - canceled,
    completionRate: finished.length ? completed / finished.length : null,
    p95Ms: times.length ? times[Math.ceil(times.length * 0.95) - 1] : null,
    costMicros: spent, costPerCompletionMicros: completed ? Math.round(spent / completed) : null
  };
}

type Metric = keyof ReturnType<typeof metrics>;

/** Local, fixed-duration windows only. A tool name or JSON path in user data is never executed. */
function windowSize(value: string) {
  const parts = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  const [weeks, days, hours, minutes, seconds] = parts ? parts.slice(1).map((v) => Number(v || 0)) : [0, 0, 0, 0, 0];
  const ms = ((((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000;
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null;
}

export function loopResults(version: LoopVersion, runs: LoopExecution[], now: number, more = false) {
  const rows = runs.filter((r) => r.loop === version.loopId && r.version === version.id);
  const summary = metrics(rows);
  const observations = version.content.measures.map(({ id, source, direction, horizon, target }) => {
    const key = source.path.match(/^\$\.metrics\.([a-zA-Z]+)$/)?.[1] as Metric | undefined;
    const period = windowSize(horizon);
    if (!["measure_loop", "pipes_measure_loop"].includes(source.tool) || Object.keys(source.args).length ||
        !period || !key || !Object.hasOwn(summary, key)) return { id, state: "external" as const };
    const window = (until: number) => rows.filter((r) => {
      const at = Date.parse(r.startedAt);
      return at <= until && at > until - period;
    });
    const current = window(now);
    const prior = window(now - period);
    const observed = current.length ? metrics(current)[key] : null;
    const directional = direction === "up" || direction === "down" || direction === "unchanged";
    const benchmark = directional ? (prior.length ? metrics(prior)[key] : null) : target ?? null;
    const stats = { id, observed, benchmark, samples: current.length, previousSamples: prior.length };
    // With a truncated window some values could be missing, so withhold a pass.
    if (more) return { ...stats, state: "partial" as const };
    if (observed === null || benchmark === null) return { ...stats, state: "pending" as const };
    const met = direction === "at_least" ? observed >= benchmark : direction === "at_most" ? observed <= benchmark :
      direction === "up" ? observed > benchmark : direction === "down" ? observed < benchmark : observed === benchmark;
    return { ...stats, state: met ? "met" as const : "missed" as const };
  });
  const n = summary.completed + summary.failed;
  return { loopId: version.loopId, versionId: version.id, at: now, count: rows.length, more, metrics: summary,
    reliability: n ? wilson(summary.completed, n) : null, observations, runs: rows };
}

export async function readLoopResults(repos: RepositorySet, ctx: AppContext, version: LoopVersion) {
  const scope = { workspaceId: ctx.workspaceId, refId: version.id };
  const store = repos.documents;
  const all = store.recent ? await store.recent<LoopExecution>(LOOP_RUN_KIND, ctx.workspaceId, 151, version.id)
    : (await store.list<LoopExecution>(LOOP_RUN_KIND, scope)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const rows = all.filter((r) => r.workspaceId === ctx.workspaceId && r.refId === version.id);
  return loopResults(version, rows.slice(0, 150).map((r) => r.data), Date.now(), rows.length > 150);
}
