import type { AppContext } from "@/lib/repositories/contracts";
import { observeTrial, type Benchmark } from "./benchmark";
import { outcomeOf } from "./evidence";
import { taskCards } from "./directory";
import { projectEvent } from "./events";
import { TRIAL_KIND, TRIAL_SUMMARY, OUTCOME_KIND, EVENT_KIND, PROJECT_KIND, RECEIPT_KIND,
  PROJECT_SUMMARY, REVIEW_INDEX, QUEUE_INDEX } from "./kinds";
import { restrictions, type Restrictions } from "./duties";
import { invalid, type Plan } from "./plan";
import { projectInfo, type response } from "./records";
import { finalize, transition, type Change, type Command, type Context, type Project } from "./runtime";

export type Principal = Pick<AppContext, "workspaceId" | "userId" | "actorId" | "actorType" | "mcpTool"> & {providers?:import("./providers/check").Observation};
export type DispatchRequest = Principal & { project: string; cmd: Command; receiptId: string; digest: string; at: number };
export type DispatchResult = { result: ReturnType<typeof response>; guard?: import("./providers/guard-metrics").Decision } | { error: string; code: string } | { workflow: true } | { check: import("./providers/check").Requirement };

export type ProjectEvent = {
  projectId: string; rev: number; at: number; actor: string; actorType: AppContext["actorType"];
  changes: Change[]; state: Project["state"];
};
export type Receipt = { digest: string; rev: number; change: Change };
export const context = (ctx: Principal, plan: Plan, at: number): Context => ({ plan, actor: { type: ctx.actorType, id: ctx.actorId }, at,
  providers: { probe:true, sample:ctx.providers }
});
export const transitions = (ctx: Principal, p: Project, changes: Change[]) => ({
  kind: EVENT_KIND, id: p.id + "." + p.rev, refId: p.id, workspaceId: ctx.workspaceId,
  data: { projectId: p.id, rev: p.rev, at: p.updatedAt, actor: ctx.actorId, actorType: ctx.actorType, changes, state: p.state } satisfies ProjectEvent
});

import { nextExpiry } from "./signals/protocol";
export type QueueEntry = { restrictions?: Restrictions; id: string; rev: number; roles: string[]; readRoles?: string[]; measurementRoles?: string[]; turnRoles?:string[]; signalRoles?:string[]; timedRoles?:string[]; nextCheck: number; updatedAt: number };
export type ReviewEntry = { id: string; name: string; updatedAt: number; items: { id: string; title: string; kind: "review" | "uncertain" }[] };

export function summaries(ctx: Principal, p: Project, plan: Plan, suite?: Benchmark, hierarchy?: import("./hierarchy").Hierarchy) {
  const info = projectInfo(p, plan, p.updatedAt);
  const base = { id: p.id, workspaceId: ctx.workspaceId };
  const items: ReviewEntry["items"] = plan.tasks.flatMap((t): ReviewEntry["items"] => {
    if (info.uncertain.includes(t.id)) return [{ id: t.id, title: t.title, kind: "uncertain" }];
    if (p.state === "running" && info.reviews.includes(t.id)) return [{ id: t.id, title: t.title, kind: "review" }];
    return [];
  });
  const open = p.state === "running" || p.state === "paused";
  const eligible = p.state === "running" && info.active < plan.policy.parallelism
    ? plan.tasks.filter((t) => info.ready.includes(t.id) && t.costMicros <= info.remaining) : [];
  const ordinary=eligible.filter(t=>!t.measurement&&!t.turn&&!t.signal&&!t.timed);
  const timed=eligible.filter(t=>t.timed);
  const timedRoles=[...new Set(timed.map(t=>t.role))];
  const signals=eligible.filter(t=>t.signal);
  const signalRoles=[...new Set(signals.map(t=>t.role))];
  const turns=eligible.filter(t=>t.turn);
  const turnRoles=[...new Set(turns.map(t=>t.role))];
  const duties = restrictions(plan, p, [...ordinary,...turns,...signals,...timed]);
  const measurementRoles=[...new Set(eligible.filter(t=>t.measurement).map(t=>t.role))];
  const roles = [...new Set(ordinary.map((t) => t.role))];
  const readRoles = [...new Set(ordinary.filter((t) => t.kind === "agent" && t.effect === "read").map((t) => t.role))];
  const checks = Object.values(p.work).map((w) => w.until ?? (w.phase === "waiting" ? p.updatedAt + 10_000 : Infinity));
  return [
    ...(p.trial ? [{ ...base, kind: TRIAL_KIND, refId: p.trial.benchmark, data: observeTrial(p, plan, suite, hierarchy) }]
      : open ? [] : [{ ...base, kind: OUTCOME_KIND, refId: p.version, data: outcomeOf(p, plan) }]),
    p.trial ? { ...base, kind: TRIAL_SUMMARY, refId: open ? "open" : "closed", data: info }
      : { ...base, kind: PROJECT_SUMMARY, refId: p.version, data: info },
    { ...base, kind: REVIEW_INDEX, refId: open && items.length ? "pending" : "closed",
      data: { id: p.id, name: p.name, updatedAt: p.updatedAt, items } satisfies ReviewEntry },
    { ...base, kind: QUEUE_INDEX, refId: !open ? "closed" : eligible.length ? "ready" : "waiting",
      data: { id: p.id, rev: p.rev, updatedAt: p.updatedAt, roles, readRoles, ...(duties ? { restrictions: duties } : {}), ...(turnRoles.length?{turnRoles}:{}), ...(timedRoles.length?{timedRoles}:{}), ...(signalRoles.length?{signalRoles}:{}), ...(measurementRoles.length?{measurementRoles}:{}), nextCheck: Math.min(info.deadline, nextExpiry(plan,p), ...checks) } satisfies QueueEntry }
  ];
}

/** Identical state transitions for a server-side CAS and a database-local transaction. */
export function applyCommand(p: Project, cmd: Command, clock: Context, changes: Change[]): Change {
  const { plan } = clock;
  finalize(p, plan, changes, clock.at);
  const terminal = !["running", "paused"].includes(p.state);
  if (terminal && !changes.length && cmd.op === "sync") return { type: "sync" };
  const change = terminal && changes.length ? changes[changes.length - 1] : transition(p, cmd, clock, changes);
  if (change.type !== "idle" && change.type !== "busy" && change.type !== "sync" && !changes.includes(change)) changes.push(change);
  if (!changes.length) return change;
  finalize(p, plan, changes, clock.at);
  p.rev++;
  p.updatedAt = clock.at;
  return change;
}

export function writes(ctx: Principal, p: Project, plan: Plan, changes: Change[], change: Change, receiptId: string, digest: string, suite?: Benchmark, hierarchy?: import("./hierarchy").Hierarchy) {
  if (new TextEncoder().encode(JSON.stringify(p)).length > 850_000) invalid("Shorten the result and return a reference to the full artifact.");
  if (p.sharing?.enabled) p.sharing.at = Math.max(p.sharing.at + 1, p.updatedAt);
  const ack: Receipt = { digest, change, rev: p.rev };
  return {
    put: { kind: PROJECT_KIND, id: p.id, workspaceId: ctx.workspaceId, refId: p.version, expectedRev: p.rev - 1, data: p },
    inserts: [...summaries(ctx, p, plan, suite, hierarchy), transitions(ctx, p, changes),
      { kind: RECEIPT_KIND, id: receiptId, workspaceId: ctx.workspaceId, refId: p.id, data: ack }],
    events: [projectEvent(p, plan, changes), ...taskCards(p, plan, changes)]
  };
}
