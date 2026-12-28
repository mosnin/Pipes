import { z } from "zod";
import { check, requiresBegin, supportedTools,offerAfter, type Check, type ProviderReceipt } from "./providers/check";
import { acceptSignal, reviewSignal } from "./signals/round";
import { nextExpiry, memberReview, signalGuard, type Sample } from "./signals/protocol";
import { acceptTurn, canReviewTurns, type TurnChoice } from "./turns";
import { timedGuard, groupFor } from "./timed/protocol";
import { observe, reviewTimed, type Review as TimedReview } from "./timed/events";
import { dutyHistory } from "./duties";
import { gate } from "./paths";
import { RunError } from "@/domain/runs/engine";
import { classifyMeasurement, ticketFor } from "./measurement";
import { decide } from "./rule";
import { tally } from "./majority";
import { failureLimit, CLOUD_LIMITS, rankTasks, type Plan, type Task } from "./plan";

export type TaskPhase = "pending" | "leased" | "waiting" | "uncertain" | "done" | "failed" | "rejected" | "skipped";
const tokenCount = z.number().int().min(0).max(10000000);
export const usageSchema = z.strictObject({ inputTokens: tokenCount, outputTokens: tokenCount, cachedTokens: tokenCount.optional() })
  .refine((v) => (v.cachedTokens ?? 0) <= v.inputTokens, "Cached tokens cannot exceed input tokens.");
export type TokenUsage = z.infer<typeof usageSchema>;
export type Meter = TokenUsage & { receipts: number };
/** Count only measured attempts. An unmetered receipt is not evidence of zero consumption. */
export function combineMeters(...meters: (Meter | undefined)[]): Meter {
  const total: Meter = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, receipts: 0 };
  for (const item of meters) if (item) {
    total.inputTokens += item.inputTokens;
    total.outputTokens += item.outputTokens;
    total.cachedTokens = (total.cachedTokens ?? 0) + (item.cachedTokens ?? 0);
    total.receipts += item.receipts;
  }
  return total;
}

export type WorkState = {
  connection?: ProviderReceipt;
  begunAt?: number;
  ruleError?: string;
  joinedFrom?:string;
  trial?:string;
  turn?:TurnChoice;
  sample?:Sample;
  issuedAt?:number;
  signalNote?:string;
  timedReview?:TimedReview;
  evidence?:string;
  votes?: string[];
  route?: string;
  usage?: Meter;
  phase: TaskPhase;
  attempt: number;
  holder?: string;
  /** Hold separation through retries, lost leases and successive votes. */
  workers?: string[];
  until?: number;
  charged: number;
  result?: string;
  runId?: string;
  finishedAt?: number;
  firstClaimedAt?: number;
};

export type Project = {
  // Pseudonymous Admetos task references rotate on each new grant. The authorizer stays in a private record.
  sharing?: { enabled: boolean; generation: number; at: number };
  trial?: import("./benchmark").Trial;
  id: string;
  name: string;
  version: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  input: string;
  rev: number;
  state: "running" | "paused" | "completed" | "failed" | "canceled";
  reason?: string;
  work: Record<string, WorkState>;
  participants?: string[];
  assessment?: {
    outcome: "accepted" | "needs_changes" | "unsafe"; notes: string;
    reviewer: string; independent: boolean; at: number; endedAt: number;
  };
};

export type Identity = { id: string; type: "user" | "agent" };
const id = z.string().min(1).max(128);
const result = z.string().trim().min(1).max(CLOUD_LIMITS.result);
const money = z.number().int().min(0).max(1_000_000_000_000);
const lease = z.number().int().min(15).max(CLOUD_LIMITS.leaseSeconds).default(120);
const taskFields = { taskId: id, attempt: z.number().int().min(1) };
export const commandSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("claim"), toolkits:supportedTools.optional(), measurement:z.boolean().optional(), turn:z.boolean().optional(), signal:z.boolean().optional(), signalGuard:signalGuard.optional(), timed:z.boolean().optional(), timedGuard:timedGuard.optional(), role: id.optional(), taskId: id.optional(), readOnly: z.boolean().optional(), leaseSeconds: lease }),
  z.strictObject({ op: z.literal("begin"), ...taskFields }),
  z.strictObject({ op: z.literal("renew"), ...taskFields, leaseSeconds: lease }),
  z.strictObject({ op: z.literal("report"), ...taskFields, result, costMicros: money, success: z.boolean(), route: z.string().min(1).max(48).optional(), usage: usageSchema.optional() }),
  z.strictObject({ op: z.literal("decide"), taskId: id, approve: z.boolean(), result }),
  z.strictObject({ op: z.literal("reconcile"), ...taskFields, result, costMicros: money, outcome: z.enum(["confirmed", "not_performed", "failed"]) }),
  z.strictObject({ op: z.literal("pause") }),
  z.strictObject({ op: z.literal("resume") }),
  z.strictObject({ op: z.literal("cancel"), reason: z.string().max(300).optional() }),
  z.strictObject({ op: z.literal("assess"), outcome: z.enum(["accepted", "needs_changes", "unsafe"]), notes: z.string().trim().min(1).max(500) }),
  z.strictObject({ op: z.literal("sync") })
]);

export type Command = z.infer<typeof commandSchema>;
export type Change = { type: string; connection?: ProviderReceipt; taskId?: string; attempt?: number; costMicros?: number; usage?: TokenUsage };
export type Context = { providers?: Check; actor: Identity; at: number; plan: Plan };

export function startProject(input: { id: string; version: string; input: string }, { actor, at, plan }: Context, changes?: Change[]): Project {
  const project: Project = {
    ...input, name: plan.name, createdBy: actor.id, participants: actor.type === "user" ? [actor.id] : [], createdAt: at, updatedAt: at, rev: 0, state: "running",
    work: Object.fromEntries(plan.tasks.map((task) => [task.id, { phase: "pending", attempt: 0, charged: 0 }]))
  };
  if (plan.tasks.some((t) => t.rule)) finalize(project, plan, changes, at);
  return project;
}

const terminal = (project: Project) => ["completed", "canceled", "failed"].includes(project.state);
export const isReady = (p: Project, t: Task) => t.kind !== "rule" && t.kind !== "merge" && p.work[t.id]?.phase === "pending" && gate(t, p.work) === "ready";
/** Check when taking the lease, with the same principal as receipt ownership.
 * Rejecting a claim must not depend on whether the other side succeeded. */
export function eligibleDuty(p: Project, plan: Plan, task: Task, actor: Identity) {
  if (!task.duties&&!task.timed) return true;
  const principal = actor.type + ":" + actor.id;
  return !dutyHistory(plan, p)(task).some(pool => pool.has(principal));
}

export function capacity(p: Project, plan: Plan) {
  let spent = 0;
  let reserved = 0;
  let active = 0;
  let completed = 0;
  let skipped = 0;
  for (const task of plan.tasks) {
    const item = p.work[task.id];
    spent += item.charged;
    if (item.phase === "done") completed++;
    if (item.phase === "skipped") skipped++;
    if (["leased", "waiting", "uncertain"].includes(item.phase)) {
      reserved += task.costMicros;
      active++;
    }
  }
  return { spent, reserved, remaining: plan.policy.budgetMicros - spent - reserved, active, completed, ...(skipped ? { skipped } : {}), total: plan.tasks.length };
}

export function status(p: Project, plan: Plan, at: number) {
  const usage = capacity(p, plan);
  const ready = plan.tasks.filter((t) => isReady(p, t));
  const reviews = ready.filter((t) => t.kind === "approval").map((t) => t.id);
  const uncertain = plan.tasks.filter((t) => p.work[t.id].phase === "uncertain").map((t) => t.id);
  const expired = plan.tasks.filter((t) => (p.work[t.id].until ?? Infinity) <= at).map((t) => t.id);
  return { ...usage, reviews, uncertain, expired, deadline: p.createdAt + plan.policy.deadlineMs,
    ready: ready.filter((t) => t.kind !== "approval").map((t) => t.id) };
}

function stop(p: Project, state: Project["state"], reason: string) {
  p.state = state;
  p.reason = reason;
}

const conflict = (message: string): never => { throw new RunError("conflict", message); };
function human(actor: Identity) {
  if (actor.type !== "user") throw new RunError("not_allowed", "Only a person can make this decision.");
}

function settle(p: Project, task: Task, plan: Plan, at: number, success: boolean, output: string, charged: number) {
  const item = p.work[task.id];
  if (charged > task.costMicros) conflict("The reported cost exceeds the reserved task budget.");
  item.charged += charged;
  item.result = output;
  delete item.until;
  if (success) {
    item.phase = "done";
    item.finishedAt = at;
  } else if (item.attempt - (item.votes?.length ?? 0) < failureLimit(task, plan.policy)) {
    item.phase = "pending";
    delete item.holder;
  } else {
    item.phase = "failed";
    stop(p, "failed", `Task failed: ${task.title}`);
  }
}

/** Each caller supplies a clock. Expiry of an effectful task cannot grant a new attempt. */
export function advanceClock(p: Project, { at, plan }: Context): Change[] {
  if (terminal(p)) return [];
  const changes: Change[] = [];
  for (const task of plan.tasks) {
    const item = p.work[task.id];
    if (item.phase !== "leased" || !item.until || item.until > at) continue;
    delete item.until;
    if (task.effect === "external" || task.kind === "workflow") {
      item.phase = "uncertain";
    } else {
      // A lost read can have consumed its reservation. Charge the cap before retrying.
      settle(p, task, plan, at, false, "Lease expired without a receipt.", task.costMicros);
    }
    changes.push({ type: item.phase === "uncertain" ? "held" : "expired", taskId: task.id, attempt: item.attempt });
  }
  if (!terminal(p) && at >= nextExpiry(plan,p)) {
    stop(p,"failed","A shared signal expired before independent review. Collect fresh readings in a new round.");
    changes.push({type:"signal_expired"});
  }
  if (!terminal(p) && at >= p.createdAt + plan.policy.deadlineMs) {
    stop(p, "failed", "Project deadline reached.");
    changes.push({ type: "deadline" });
  }
  return changes;
}

export function finalize(p: Project, plan: Plan, changes?: Change[], at = p.updatedAt) {
  if (terminal(p)) return;
  // One topological pass propagates a decision through every dependent task.
  // No lease, cost, output or synthetic success is generated for an inactive branch.
  if (plan.tasks.some((t) => t.when || t.kind==="merge")) for (const task of plan.tasks) {
    const step = p.work[task.id];
    if (step.phase !== "pending") continue;
    const state = gate(task, p.work);
    if (state === "skipped") {
      step.phase = "skipped";
      changes?.push({ type: "skipped", taskId: task.id });
    } else if (task.kind==="merge" && state==="ready" && p.state==="running") {
      if (task.guard) {
        const verdict = decide(task.guard, p.work[task.guard.source!].result);
        if ("error" in verdict || !verdict.matches) {
          step.phase = "failed";
          step.finishedAt = at;
          step.ruleError = "error" in verdict ? verdict.error : "review_not_met";
          changes?.push({type:"rule_failed",taskId:task.id});
          stop(p, "failed", step.ruleError === "review_not_met"
            ? "Final review did not meet the requirement. No answer was released."
            : "Invalid final review (" + step.ruleError.replaceAll("_", " ") + "). No answer was released.");
          return;
        }
      }
      // gate() already proved that exactly one shared alternative completed.
      // Preserve only its result. Never grant an approval or create a lease.
      const source=task.merge!.find(id=>p.work[id].phase==="done")!;
      step.phase="done";
      step.finishedAt=at;
      step.joinedFrom=source;
      step.result=p.work[source].result??"";
      changes?.push({type:"merged",taskId:task.id});
    } else if (task.rule && state === "ready" && p.state === "running") {
      const source = task.rule.source ? p.work[task.rule.source]?.result : p.input;
      const decision = decide(task.rule, source);
      step.finishedAt = at;
      if ("error" in decision) {
        step.phase = "failed";
        step.ruleError = decision.error;
        changes?.push({ type: "rule_failed", taskId: task.id });
        stop(p, "failed", "Check the input for " + task.title + " (" + decision.error.replaceAll("_", " ") + ").");
        return;
      }
      step.phase = "done";
      step.route = task.routes![decision.matches ? 0 : 1];
      step.result = step.route;
      changes?.push({ type: "routed", taskId: task.id });
    }
  }
  const totals = capacity(p, plan);
  if (totals.completed + (totals.skipped ?? 0) === plan.tasks.length) {
    p.state = "completed";
    delete p.reason;
  } else if (p.state === "running" && totals.active === 0 && !plan.tasks.some((t) => isReady(p, t) && (t.kind === "approval" || t.costMicros <= totals.remaining))) {
    stop(p, "failed", "The remaining budget cannot cover another ready task.");
  }
}

export function attachedRun(p: Project, task: Task, runId: string) {
  const item = p.work[task.id];
  if (task.kind !== "workflow" || item.phase !== "leased") conflict("This workflow is no longer leased.");
  item.runId = runId;
  item.phase = "waiting";
  delete item.until;
}

export function finishChild(p: Project, task: Task, plan: Plan, at: number, run: { id: string; status: string; costMicros?: number }) {
  const item = p.work[task.id];
  if (item.phase !== "waiting" || run.id !== item.runId || !["completed", "failed", "canceled"].includes(run.status)) return false;
  settle(p, task, plan, at, run.status === "completed", run.id, run.costMicros ?? 0);
  return true;
}

/** Mutates only the caller's private copy. Publication requires the project revision to match. */
export function transition(p: Project, cmd: Command, { actor, at, plan, providers }: Context, preceding?:Change[]): Change {
  if (cmd.op === "assess") {
    human(actor);
    if (p.state !== "completed" || p.assessment) conflict("Only a completed, ungraded project can receive an outcome.");
    // Legacy projects lack complete participation history. Never attest to independence for them.
    const independent = !!p.participants && !p.participants.includes(actor.id);
    p.assessment = { outcome: cmd.outcome, notes: cmd.notes, reviewer: actor.id, independent, at, endedAt: p.updatedAt };
    return { type: "assessed" };
  }
  if (terminal(p)) conflict("This project has ended.");
  if (actor.type === "user" && p.participants && !p.participants.includes(actor.id) &&
    ["claim", "decide", "reconcile", "pause", "resume"].includes(cmd.op)) p.participants.push(actor.id);
  if (cmd.op === "sync") return { type: "sync" };
  if (cmd.op === "cancel") {
    human(actor);
    stop(p, "canceled", cmd.reason || "Stopped by an operator.");
    return { type: "canceled" };
  }
  if (cmd.op === "pause" || cmd.op === "resume") {
    human(actor);
    if ((cmd.op === "pause") !== (p.state === "running")) conflict("The project state changed. Refresh before continuing.");
    p.state = cmd.op === "pause" ? "paused" : "running";
    return { type: p.state };
  }
  // Work in flight can still return a receipt while a project is paused.
  if (p.state !== "running" && !["report", "reconcile"].includes(cmd.op)) conflict("This project is paused.");
  if (cmd.op === "claim") {
    if(cmd.timed&&(cmd.turn||cmd.signal||cmd.measurement||!cmd.readOnly||cmd.toolkits?.length))
      conflict("Choose timed observations separately with readOnly set.");
    if(cmd.timedGuard&&(!cmd.timed||(cmd.timedGuard.attempt!==undefined||cmd.timedGuard.before!==undefined)&&!cmd.taskId))
      conflict("Use a handoff guard only for a timed claim. Pin a task for an attempt or deadline guard.");
    if(cmd.signalGuard&&!cmd.signal)conflict("Use a signal guard only on signal work.");
    const pass=cmd.signalGuard?.pass;
    if(pass&&(!cmd.taskId||!cmd.role||!cmd.readOnly))conflict("Name a read-only task and role for this signal pass.");
    if(cmd.signal && (cmd.turn||cmd.measurement)) conflict("Use signal work separately.");
    if(cmd.turn && cmd.measurement) conflict("Select either measurements or turns for a claim.");
    const totals = capacity(p, plan);
    if (totals.active >= plan.policy.parallelism) return { type: "busy" };
    const rank = rankTasks(plan);
    const capable=cmd.toolkits?new Set(cmd.toolkits):undefined;
    const candidates = plan.tasks
      // A polling agent opts into connected work. A named claim explicitly
      // requests a particular task. Neither form bypasses a fresh check.
      .filter(t=>!t.toolkit||((capable?capable.has(t.toolkit):!!cmd.taskId)&&
        (!!cmd.taskId||at>=offerAfter(p.work[t.id].connection))))
      .filter(t=>{
        if(cmd.timedGuard){
          if(t.timed?.kind!=="observe")return false;
          const pin=cmd.timedGuard,group=groupFor(plan,t);
          return (pin.before===undefined||at<pin.before)&&pin.expected===group.program.request.expected&&pin.version===p.version&&t.costMicros<=pin.cap&&
            (!pin.review||group.review.id===pin.review)&&(!pin.attempt||p.work[t.id].attempt+1===pin.attempt);
        }
        const guard=cmd.signalGuard;
        if(!guard)return true;
        const review=memberReview(plan,t);
        if(!review||t.costMicros>guard.cap||review.signal.request.expected!==guard.expected)return false;
        return !pass||(pass.version===p.version&&pass.review===review.id&&at<pass.before&&
          p.work[t.id]?.attempt+1===pass.attempt);
      })
      .filter((t) => !!t.timed===!!cmd.timed && !!t.signal===!!cmd.signal && !!t.turn===!!cmd.turn && !!t.measurement===!!cmd.measurement && t.kind !== "approval" && (!cmd.readOnly || (t.kind === "agent" && t.effect === "read")) && isReady(p, t) && eligibleDuty(p, plan, t, actor) && (!cmd.role || t.role === cmd.role) && (!cmd.taskId || t.id === cmd.taskId) && t.costMicros <= totals.remaining)
      .sort((a, b) => rank.get(b.id)! - rank.get(a.id)!);
    // An unavailable provider must not starve an independent task.
    const holds:Change[]=[];
    let connection: ProviderReceipt | undefined;
    const task = candidates.find(t => {
      connection = check(t, p, plan, at, "claim", providers);
      if (!connection || connection.status === "available") return true;
      p.work[t.id].connection=connection;
      holds.push({type:"connection_hold",taskId:t.id,connection});
      return false;
    });
    // Keep a receipt for each decision, including when a different
    // eligible task was leased in the same transaction.
    const refusal=task?undefined:holds.shift();
    preceding?.push(...holds);
    if (!task) return refusal??{type:"idle"};
    const item = p.work[task.id];
    if (connection) item.connection = connection;
    delete item.begunAt;
    item.phase = "leased";
    item.attempt++;
    if(task.signal)item.issuedAt=at;
    item.firstClaimedAt ??= at;
    item.holder = actor.type + ":" + actor.id;
    if ((task.duties||task.timed) && !item.workers?.includes(item.holder)) (item.workers ??= []).push(item.holder);
    item.until = Math.min(at + cmd.leaseSeconds * 1000, p.createdAt + plan.policy.deadlineMs);
    delete item.result;
    return { type: "claimed", taskId: task.id, attempt: item.attempt, ...(connection ? {connection} : {}) };
  }
  const task = plan.tasks.find((t) => t.id === cmd.taskId);
  if (!task) throw new RunError("not_found", "No such task in this project.");
  const item = p.work[task.id];
  if (cmd.op === "decide") {
    human(actor);
    if (task.kind !== "approval" || !isReady(p, task)) conflict("This approval is no longer pending.");
    if(!canReviewTurns(plan,p,task,actor.id))conflict("Ask a person who did not claim a turn to review this order.");
    const summary=task.signal?reviewSignal(plan,p,task,actor.id,at):undefined;
    const finding=task.timed?reviewTimed(plan,p,task,actor.id,cmd.approve,cmd.result):undefined;
    if(finding){
      item.timedReview=finding.record;
      item.evidence=finding.record.evidence;
      if(finding.reason){
        item.holder=actor.type+":"+actor.id;
        item.phase="rejected";
        item.finishedAt=at;
        item.result=finding.reason;
        stop(p,"failed",finding.reason);
        return {type:"rejected",taskId:task.id};
      }
    }
    item.phase = cmd.approve ? "done" : "rejected";
    item.holder = actor.type + ":" + actor.id;
    item.result = finding?.summary??(summary && cmd.approve ? summary : cmd.result);
    if(task.signal)item.signalNote=cmd.result;
    item.finishedAt = at;
    if (!cmd.approve) stop(p, "failed", `Approval rejected: ${task.title}`);
    return { type: cmd.approve ? "approved" : "rejected", taskId: task.id };
  }
  if (item.attempt !== cmd.attempt) conflict("That attempt has ended. Read the latest task.");
  if (cmd.op === "reconcile") {
    human(actor);
    if (item.phase !== "uncertain") conflict("There is no unresolved effect to reconcile.");
    if (cmd.outcome !== "not_performed" && requiresBegin(task) && item.begunAt === undefined)
      conflict("A reservation that never began can only be returned as never performed.");
    if (cmd.outcome === "not_performed") {
      delete item.begunAt;
      if (cmd.costMicros !== 0) conflict("A task that never ran must have zero cost.");
      item.phase = "pending";
      delete item.holder;
      item.result = cmd.result;
    } else {
      settle(p, task, plan, at, cmd.outcome === "confirmed", cmd.result, cmd.costMicros);
    }
    return { type: "reconciled", taskId: task.id, attempt: item.attempt, costMicros: cmd.costMicros };
  }
  if (item.phase !== "leased" || item.holder !== actor.type + ":" + actor.id || !item.until || item.until <= at) {
    conflict("Only the current lease holder can report or renew this attempt.");
  }
  if (cmd.op === "begin" || cmd.op === "renew") {
    if (cmd.op === "begin" && (!requiresBegin(task) || item.begunAt !== undefined))
      conflict("Only an unstarted external connection step may begin once per attempt.");
    const connection = check(task,p,plan,at,cmd.op,providers);
    if (connection) {
      item.connection = connection;
      if (connection.status !== "available")
        return {type:"connection_hold",taskId:task.id,attempt:item.attempt,connection};
    }
    if (cmd.op === "begin") {
      item.begunAt = at;
      return {type:"begun",taskId:task.id,attempt:item.attempt,connection:connection!};
    }
    item.until = Math.min(p.createdAt + plan.policy.deadlineMs, at + cmd.leaseSeconds * 1000);
    return { type: "renewed", taskId: task.id, attempt: item.attempt, ...(connection ? {connection} : {}) };
  }
  if (requiresBegin(task) && item.begunAt === undefined)
    conflict("Check the workspace connection with begin before acting.");
  if (task.kind === "workflow") conflict("Report the child workflow through its run journal.");
  if (cmd.costMicros > task.costMicros) conflict("The reported cost exceeds the reserved task budget.");
  // A worker supplies a measurement and its provenance. Only the server
  // classifies it. Rejected reports leave the lease and cost untouched.
  if(task.measurement && cmd.route!==undefined) conflict("Fabric1 derives the route from the reported reading.");
  const reading=task.timed&&cmd.success?observe(plan,p,task,cmd.result):undefined;
  const signal=task.signal && cmd.success?acceptSignal(plan,p,task,cmd.result,at):undefined;
  const response=task.turn && cmd.success?acceptTurn(plan,p,task,cmd.result):undefined;
  const measured=task.measurement && cmd.success?
    classifyMeasurement(task.measurement,ticketFor(p.id,task.id,item.attempt),cmd.result,Object.values(p.work)):undefined;
  if (task.routes && !task.measurement && cmd.success) {
    if (!cmd.route || !task.routes.includes(cmd.route)) conflict("Choose one of this task’s declared routes.");
  } else if (cmd.route !== undefined) conflict("Only a successful decision can choose a route.");
  const metering = cmd.usage ? { usage: cmd.usage } : {};
  if (cmd.usage) item.usage = combineMeters(item.usage, { ...cmd.usage, receipts: 1 });
  if(reading){
    item.evidence=reading.record.evidence;
    if(reading.reason){
      item.charged+=cmd.costMicros;
      item.phase="failed";
      item.result=JSON.stringify(reading.record);
      item.finishedAt=at;
      delete item.until;
      stop(p,"failed",reading.reason);
      return {type:"failed",taskId:task.id,attempt:item.attempt,costMicros:cmd.costMicros,...metering};
    }
  }
  if(response)item.turn=response.choice;
  if(signal){
    item.evidence=signal.evidence;
    if(signal.sample)item.sample=signal.sample;
  }
  if(measured) {
    item.trial=measured.record.trial;
    item.evidence=measured.record.evidence;
    if(!measured.route){
      // A well-formed but unexplained reading is evidence. Record its cost
      // and stop here, even when the plan still has automatic retries.
      item.charged+=cmd.costMicros;
      item.phase="failed";
      item.result=JSON.stringify(measured.record);
      item.finishedAt=at;
      delete item.until;
      stop(p,"failed","No model explains the reading for "+task.title+". Review the trial and assumptions.");
      return {type:"failed",taskId:task.id,attempt:item.attempt,costMicros:cmd.costMicros,...metering};
    }
    item.route=measured.route;
  }
  if (cmd.success && cmd.route) {
    if (task.voteLimit) {
      (item.votes ??= []).push(cmd.route);
      const decision = tally(item.votes, task.voteLimit);
      if (decision.state !== "chosen") {
        item.charged += cmd.costMicros;
        delete item.until;
        delete item.holder;
        delete item.result;
        const split = decision.state === "split";
        item.phase = split ? "failed" : "pending";
        if (split) stop(p, "failed", "No majority on " + task.title + ". Review the decision before starting again.");
        return { type: split ? "no_majority" : "vote_recorded", taskId: task.id,
          attempt: item.attempt, costMicros: cmd.costMicros, ...metering };
      }
      // The decisive receipt supplies the supporting evidence passed downstream.
      item.route = decision.route;
    } else item.route = cmd.route;
  }
  if (!cmd.success && task.effect === "external") {
    item.phase = "uncertain";
    item.result = cmd.result;
    delete item.until;
    return { type: "held", taskId: task.id, attempt: item.attempt, ...metering };
  }
  settle(p, task, plan, at, cmd.success, task.timed?(reading?JSON.stringify(reading.record):"Handoff observation failed."):measured?JSON.stringify(measured.record):response?.result??signal?.result??(task.signal?"Signal attempt failed.":cmd.result), cmd.costMicros);
  return { type: cmd.success ? "completed" : "failed", taskId: task.id, attempt: item.attempt, costMicros: cmd.costMicros, ...metering };
}
