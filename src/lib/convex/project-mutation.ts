import { decision } from "../../domain/cloud/providers/guard-metrics";
import { CheckRequired, MAX_AGE } from "../../domain/cloud/providers/check";
import { WORK_ACCESS, type CommitAccess } from "../../domain/cloud/design-access";
import type { MutationCtx, QueryCtx } from "../../../convex/_generated/server";
import { applyCommand, context, writes, type DispatchRequest, type DispatchResult, type Principal } from "../../domain/cloud/transaction";
import { advanceClock, commandSchema, type Project } from "../../domain/cloud/runtime";
import { response, type Version } from "../../domain/cloud/records";
import { BENCHMARK_KIND, PROJECT_KIND, RECEIPT_KIND, RELEASE_KIND } from "../../domain/cloud/kinds";
import { RunError } from "../../domain/runs/engine";
import { denied, identity, requireAccess } from "./project-access";

const missing = () => new RunError("not_found", "This record is unavailable in the current workspace.");

function lookup(ctx: QueryCtx, kind: string, id: string) {
  return ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", kind).eq("docId", id)).unique();
}

/** Recheck revocable grants at the storage boundary, including a queue wait or concurrent removal. */
export async function checkAccess(ctx: QueryCtx, request: Principal, requiresOpen: boolean, access: CommitAccess = WORK_ACCESS) {
  const { db } = ctx;
  const workspaceId = db.normalizeId("workspaces", request.workspaceId);
  const userId = db.normalizeId("users", request.userId);
  if (!workspaceId || !userId) throw denied();
  const [workspace, membership, stop] = await Promise.all([
    db.get("workspaces", workspaceId),
    db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId)).unique(),
    requiresOpen ? lookup(ctx, "rail_switch", "ws:" + workspaceId) : null
  ]);
  const orgId = workspace?.admetosOrgId;
  const observation=request.providers;
  if (observation && (observation.workspace!==request.workspaceId ||
      (observation.result==="checked" && (!orgId || orgId!==observation.org ||
        observation.at > Date.now() || observation.at < Date.now()-MAX_AGE)))) throw denied();
  const kind = identity(request);
  const tokenId = kind === "token" ? db.normalizeId("agent_tokens", request.actorId) : null;
  const blocked = kind === "agent" && orgId ? !!await db.query("admetos_agent_blocks").withIndex("by_org_agent", (q) =>
    q.eq("orgId", orgId).eq("agentId", request.actorId.slice("admetos:".length))).first() : false;
  requireAccess(request, { workspace, role: membership?.role, stop, blocked,
    issuer: membership ? { id: membership._id, createdAt: membership.createdAt } : undefined,
    token: tokenId && await db.get("agent_tokens", tokenId) }, access);
  return workspaceId;
}

type Batch = ReturnType<typeof writes>;
type Persist = (batch: Batch) => Promise<void>;
type Audit = Pick<DispatchRequest, "actorType" | "actorId"> & { action: string };
type Ack = import("../../domain/cloud/transaction").Receipt;

function failure(error: unknown) {
  if (error instanceof RunError) return { code: error.code, error: error.message };
  throw error;
}

/** Work on a copy so an invalid command cannot leave clock, participant or budget
 * changes for another actor in the batch. Report receipts replace their usage object. */
function copy(p: Project) {
  return { ...p, ...(p.sharing ? { sharing: { ...p.sharing } } : {}), ...(p.participants ? { participants: [...p.participants] } : {}),
    work: Object.fromEntries(Object.entries(p.work).map(([id, value]) => [id, { ...value }])) };
}

/** One project, separate identities and results. Only the last queue and summary are
 * needed. Every accepted transition still has its own event, audit and receipt.
 * Failed commands are excluded. Storage errors roll back the whole transaction.
 */
export async function applyInDatabase(ctx: MutationCtx, items: DispatchRequest[], persist: Persist): Promise<DispatchResult[]> {
  if (!items.length || items.length > 8) throw new Error("project_batch_size");
  const { workspaceId, project } = items[0];
  if (items.some((item) => item.workspaceId !== workspaceId || item.project !== project)) throw new Error("project_batch_scope");
  const access = await Promise.all(items.map(async (request) => {
    try {
      const parsed = commandSchema.safeParse(request.cmd);
      if (!parsed.success) throw new RunError("bad_request", "Invalid project command.");
      const cmd = parsed.data;
      const id = await checkAccess(ctx, request, ["claim", "renew", "begin", "resume", "decide"].includes(cmd.op));
      const prior = await lookup(ctx, RECEIPT_KIND, request.receiptId);
      if (prior && (prior.workspaceId !== workspaceId || prior.refId !== project)) throw missing();
      return { id, cmd, prior: prior?.data as Ack | undefined };
    } catch (error) { return failure(error); }
  }));
  const valid = access.find((item) => "id" in item);
  if (!valid) return access.map((item) => "error" in item ? item : failure(denied()));
  const row = await lookup(ctx, PROJECT_KIND, project);
  if (!row || row.workspaceId !== workspaceId || row.data.id !== project) {
    return access.map((item) => "error" in item ? item : failure(missing()));
  }
  let current: Project = row.data;
  const release = await lookup(ctx, RELEASE_KIND, current.version);
  if (!release || release.workspaceId !== workspaceId) return access.map((item) => "error" in item ? item : failure(missing()));
  const { plan, hierarchy } = release.data as Version;
  if (plan.tasks.some((task) => task.kind === "workflow")) return access.map((item) => "error" in item ? item : { workflow: true });
  const staged = new Map<string, Ack>();
  const inserts = new Map<string, Batch["inserts"][number]>();
  const events: Batch["events"] = [];
  const audits: Audit[] = [];
  const results: DispatchResult[] = [];
  const before = current.rev;
  let put: Batch["put"] | undefined;
  for (const [i, request] of items.entries()) {
    const checked = access[i];
    if ("error" in checked) { results.push(checked); continue; }
    const { receiptId, digest, actorId, actorType } = request;
    const at = Math.max(request.at, current.updatedAt, Date.now());
    try {
      const prior = checked.prior ?? staged.get(receiptId);
      if (prior) {
        if (prior.digest !== digest) throw new RunError("conflict", "This command key already has a different receipt.");
        results.push({ result: response(current, plan, prior.change, at, true, hierarchy) });
        continue;
      }
      const next = copy(current);
      const clock = context(request, plan, at);
      const changes = advanceClock(next, clock);
      const change = applyCommand(next, checked.cmd, clock, changes);
      const result = response(next, plan, change, at, false, hierarchy);
      if (!changes.length) { results.push({ result }); continue; }
      let suite;
      if (next.trial && (next.state === "completed" || (hierarchy?.feedback && (next.state === "failed" || next.state === "canceled")))) {
        const found = await lookup(ctx, BENCHMARK_KIND, next.trial.benchmark);
        if (!found || found.workspaceId !== workspaceId) throw missing();
        suite = found.data;
      }
      const batch = writes(request, next, plan, changes, change, receiptId, digest, suite, hierarchy);
      put = batch.put;
      for (const insert of batch.inserts) inserts.set(insert.kind + "/" + insert.id, insert);
      events.push(...batch.events);
      staged.set(receiptId, { digest, change, rev: next.rev });
      audits.push({ actorId, actorType, action: "project." + change.type });
      current = next;
      const guard=decision(changes);
      results.push({ result, ...(guard?{guard}:{}) });
    } catch (error) {
      if(error instanceof CheckRequired)results.push({check:error.requirement});
      else results.push(failure(error));
    }
  }
  if (put) {
    await persist({ put: { ...put, expectedRev: before }, inserts: [...inserts.values()], events });
    const createdAt = new Date().toISOString();
    await Promise.all(audits.map((audit) => ctx.db.insert("audit_events", { ...audit, workspaceId: valid.id,
      targetId: project, targetType: "project", outcome: "success", createdAt })));
  }
  return results;
}
