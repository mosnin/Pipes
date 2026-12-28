import { requiresBegin } from "./providers/check";
import { canonicalJson } from "@/domain/runs/version";
import { feedbackContext } from "./feedback-log";
import { instanceOf,shape,type Hierarchy } from "./hierarchy";
import { testable } from "./benchmark";
import type { CutoffOrigin } from "./cutoff-study";
import type { ThresholdOrigin } from "./threshold-study";
import type { VoteOrigin } from "./vote-study";
import type { ReplayOrigin } from "./learning";
import type { Study } from "./synthesis";
import type { Evaluation } from "./evaluation";
import { inputsFor, type Plan } from "./plan";
import { nextExpiry } from "./signals/protocol";
import { timedRequest } from "./timed/events";
import { signalRequest } from "./signals/round";
import { turnRequest } from "./turns";
import { observationRequest, ticketFor } from "./measurement";
import { status, type Project, type Change } from "./runtime";

// Pure projections shared by the service, workers and isolated interactive samples.
export type Version = {
  hierarchy?:Hierarchy;
  pool?:import("./reservations/draft").Reservation;
  stress?:import("./stress/assess").StressEvidence;
  placement?: import("./placement-plan").PlacementOrigin;
  upgrade?:import("./upgrade").ChangeOrigin;
  turns?:import("./turn-plan").TurnOrigin;
  measuring?:import("./measurement-plan").MeasurementOrigin;
  measurementSpec?:import("@/domain/studio/decision/simulate").Decision;
  reviewing?: import("./study-review").ReviewOrigin;
  id: string; plan: Plan; pins: Record<string, string>; parent?: string; voting?: VoteOrigin; threshold?: ThresholdOrigin; cutoff?: CutoffOrigin; replay?: ReplayOrigin; study?: Study; sources?: string[];
  state: "draft" | "testing" | "published" | "retired"; rev: number;
  testing?: import("./testing").TestWindow;
  createdAt: number; createdBy: string; reviewedAt?: number; reviewedBy?: string; evaluationId?: string;
};
// Carry the authoritative study through policy, priority and estimate edits.
// The procedure, including its input sharing, routing and review, must match.
const procedure=(p:Plan)=>canonicalJson([p.goal,p.tasks.map(({
  durationMs:_duration,costMicros:_charge,failureRate:_risk,priorityMs:_priority,...task
})=>task)]);

export function retainedPlacement(previous: Version | null, plan: Plan) {
  return previous?.placement && procedure(previous.plan) === procedure(plan) ? { placement: previous.placement } : {};
}
export function placementSummary(origin: NonNullable<Version["placement"]>) {
  const { source, expected, spec, price, sites, states, status, rank } = origin;
  return { source, expected, price, sites, states, status, rank, kind: spec.kind };
}

/** Independent reservations describe per-turn load on a declared calendar.
 * Scheduling policy and timing estimates may change. Sharing, membership,
 * order, duties, turn choices and workflow pins must still match exactly.
 * A joint agreement lives directly in the tasks and never inherits this
 * separate independent calendar. */
export function retainedPool(previous: Version | null, plan: Plan, pins: Version["pins"]) {
  if (!previous?.pool || plan.tasks.some(t => t.turn?.agreement)) return {};
  if (procedure(previous.plan) !== procedure(plan) || canonicalJson(previous.pins) !== canonicalJson(pins)) return {};
  return {pool: previous.pool};
}

export function retainedTurns(previous:Version|null,plan:Plan) {
  return previous?.turns && procedure(previous.plan)===procedure(plan)?{turns:previous.turns}:{};
}

export function retainedMeasurement(previous:Version|null,plan:Plan) {
  if(!previous?.measuring || !previous.measurementSpec)return {};
  return procedure(previous.plan)===procedure(plan)?
    {measuring:previous.measuring,measurementSpec:previous.measurementSpec}:{};
}

export type Report = { id: string; version: string; createdAt: number; report: Evaluation; rev: 0 };
export type VersionInfo = Omit<Version, "plan" | "study" | "hierarchy" | "measurementSpec" | "placement" | "pool" | "stress"> & { placement?: ReturnType<typeof placementSummary>; structure?: ReturnType<typeof shape>; testable?: boolean; name: string; goal: string; count: number; policy: Plan["policy"] };
export type ReportInfo = Omit<Report, "report"> & { heldPaths?: number; trials: number; passed: number; lower: number; regressions: number; verdict: string; costMicros: number };

export function versionInfo(v: Version): VersionInfo {
  const { plan, study: _screening, hierarchy, measurementSpec:_spec, pool:_pool, stress:_stress, placement, ...fields } = v;
  return { ...fields, ...(placement ? { placement: placementSummary(placement) } : {}), ...(hierarchy ? {structure:shape(hierarchy)}:{}), testable: testable(plan), name: plan.name, goal: plan.goal, count: plan.tasks.length, policy: plan.policy };
}
export function reportInfo(r: Report): ReportInfo {
  const { report, ...fields } = r;
  return { ...fields, ...(report.byPath ? { heldPaths: report.byPath.filter((p) => !p.control.meets).length } : {}), trials: report.trials, passed: report.control.passed, lower: report.control.interval.lower,
    regressions: report.regressions, verdict: report.verdict, costMicros: report.control.meanCostMicros };
}

export function projectInfo(p: Project, plan: Plan, at: number) {
  const { id, name, version, rev, state, createdAt, updatedAt, reason } = p;
  return { id, name, version, rev, state, createdAt, updatedAt, reason, ...(p.trial ? { trial: p.trial } : {}), ...status(p, plan, at) };
}

export type ProjectInfo = ReturnType<typeof projectInfo>;

export function packet(p: Project, plan: Plan, taskId: string, hierarchy?: Hierarchy) {
  const instance=instanceOf(hierarchy,taskId);
  const task = plan.tasks.find((t) => t.id === taskId)!;
  const item = p.work[taskId];
  const feedback = feedbackContext(hierarchy,task,plan);
  const turn=task.turn?turnRequest(plan,p,task):undefined;
  const signal=signalRequest(plan,p,task);
  const timed=timedRequest(plan,p,task);
  const hide=!!timed||!!signal||turn?.owner==="dispatcher";
  const inputs = inputsFor(task).filter((id) => p.work[id].phase === "done").map((id) => ({ id, output: p.work[id].result,
    ...(p.work[id].route ? { route: p.work[id].route } : {}) }));
  return { taskId, ...(feedback.length ? {feedback}:{}), ...(task.skills.includes("place-channels") ? { placementSystem: instance?.version ?? p.version } : {}), ...(instance ? {instance}:{}), attempt: item.attempt, until: item.until, ...(item.runId ? { runId: item.runId } : {}),
    title: task.title, instructions: task.instructions ?? task.title, doneWhen: task.doneWhen,
    ...(timed?{timed}:{}),
    ...(signal?{signal}:{}),
    ...(turn?{turn}:{}),
    ...(task.measurement?{measurement:observationRequest(task.measurement,ticketFor(p.id,taskId,item.attempt))}:{}),
    ...(!task.measurement && task.routes?{routes:task.routes}:{}),
    ...(task.voteLimit ? { voteLimit: task.voteLimit } : {}),
    ...(task.toolkit?{toolkit:task.toolkit}:{}),
    role: task.role, skills: task.skills, effect: task.effect, costLimitMicros: task.costMicros,
    goal: timed?"Check one job against the observed record. No external action.":signal?"Review a modeled decision. No external action.":plan.goal, input: hide?"":p.input, inputs:hide?[]:inputs };
}

export function response(p: Project, plan: Plan, change: Change, at: number, replayed = false, hierarchy?:Hierarchy) {
  const item = change.taskId ? p.work[change.taskId] : undefined;
  const task = change.taskId ? plan.tasks.find(t=>t.id===change.taskId) : undefined;
  const active = task && item && item.attempt === change.attempt && p.state === "running" && at < nextExpiry(plan,p) &&
    (item.phase === "waiting" || (item.phase === "leased" && (item.until ?? 0) > at));
  const reserve = active && change.type === "claimed" && requiresBegin(task) && item.begunAt===undefined;
  // Historical acknowledgements never yield a new provider work packet.
  const deliver = task && (!task.toolkit || !replayed) &&
    (change.type==="begun" || (change.type==="claimed" && !requiresBegin(task)));
  const work = active && deliver ? packet(p, plan, task.id,hierarchy) : undefined;
  return { projectId: p.id, state: p.state, rev: p.rev, change, replayed, ...(work ? { work } : {}),
    ...(reserve ? {reservation:{taskId:task.id,attempt:item.attempt,toolkit:task.toolkit,until:item.until,next:"begin" as const}}:{}) };
}
