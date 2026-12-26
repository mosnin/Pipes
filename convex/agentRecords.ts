import { v } from "convex/values";
import { mutation, query } from "./lib";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  EvaluationRecordSchema, LearningArtifactSchema, PatternDemotionRecordSchema, PatternPromotionRecordSchema,
  SkillPerformanceRecordSchema, StrategyPerformanceRecordSchema
} from "../src/domain/agent_builder/evaluation";
import {
  ApprovalParticipantRecordSchema, HandoffRecordSchema, ReviewCommentSchema, ReviewDecisionRecordSchema,
  ReviewThreadSchema, RevisionRequestSchema, RunReviewerSchema, SharedRunVisibilityStateSchema
} from "../src/domain/agent_builder/collaboration";
import {
  AgentPolicySchema, EscalationRecordSchema, PolicyDecisionRecordSchema, RunPolicySnapshotSchema, RuntimeUsageRecordSchema
} from "../src/domain/agent_builder/policy";

/**
 * All access goes through ./lib's server key guard. This is a finite set of record
 * schemas, not an arbitrary table proxy. Writes check the run's and workflow's
 * home workspace inside the same transaction that stores the record.
 */
const schemas = {
  evaluation: EvaluationRecordSchema, lesson: LearningArtifactSchema,
  promotion: PatternPromotionRecordSchema, demotion: PatternDemotionRecordSchema,
  strategy: StrategyPerformanceRecordSchema, skill: SkillPerformanceRecordSchema,
  reviewer: RunReviewerSchema, visibility: SharedRunVisibilityStateSchema, thread: ReviewThreadSchema,
  comment: ReviewCommentSchema, decision: ReviewDecisionRecordSchema, participant: ApprovalParticipantRecordSchema,
  handoff: HandoffRecordSchema, revision: RevisionRequestSchema, policy: AgentPolicySchema,
  snapshot: RunPolicySnapshotSchema, usage: RuntimeUsageRecordSchema, policyDecision: PolicyDecisionRecordSchema,
  escalation: EscalationRecordSchema
};
export type AgentRecordKind = keyof typeof schemas;
type Kind = AgentRecordKind;
type Key = { workspaceId: Id<"workspaces">; systemId?: Id<"systems">; runId?: Id<"agent_runs"> };
type Row = { _id: Id<"agent_records">; data: Record<string, unknown> };
const unpack = (row: Row) => ({ ...row.data, id: row._id });

function schema(kind: string) {
  if (!Object.hasOwn(schemas, kind)) throw new Error("Unknown record type.");
  return schemas[kind as Kind];
}

function safeRecord(kind: Kind, input: Record<string, unknown>) {
  if (JSON.stringify(input).length > 150_000) throw new Error("Record too large.");
  const parsed = schema(kind).safeParse({ ...input, id: "pending" });
  if (!parsed.success) throw new Error("Invalid " + kind + " record.");
  const { id: _id, ...data } = parsed.data;
  return data;
}

function byKey(ctx: QueryCtx, workspaceId: Id<"workspaces">, kind: Kind, singleton: string) {
  return ctx.db.query("agent_records").withIndex("by_singleton", (q) => q.eq("workspaceId", workspaceId)
    .eq("kind", kind).eq("singleton", singleton)).unique();
}

async function checkLinks(ctx: QueryCtx, { workspaceId, runId, systemId }: Key) {
  if (runId) {
    const run = await ctx.db.get(runId);
    if (run?.workspaceId !== workspaceId || (systemId && run.systemId !== systemId)) throw new Error("Run not found.");
  } else if (systemId) {
    if ((await ctx.db.get(systemId))?.workspaceId !== workspaceId) throw new Error("Workflow not found.");
  } else if (!await ctx.db.get(workspaceId)) throw new Error("Workspace not found.");
}

const keyArgs = { workspaceId: v.id("workspaces"), runId: v.optional(v.id("agent_runs")), systemId: v.optional(v.id("systems")) };
export const write = mutation({
  args: { kind: v.string(), ...keyArgs, input: v.any() },
  handler: async (ctx: MutationCtx, args: Key & { kind: Kind; input: Record<string, unknown> }) => {
    const { kind, workspaceId, runId, systemId } = args;
    schema(kind);
    await checkLinks(ctx, args);
    const who = String(args.input.userId);
    const singleton = kind === "policy" ? systemId || "workspace"
      : kind === "snapshot" || kind === "usage" ? runId
      : kind === "visibility" || kind === "reviewer" ? JSON.stringify([runId, who]) : undefined;
    const previous = singleton ? await byKey(ctx, workspaceId, kind, singleton) : null;
    if (previous && kind === "snapshot") return unpack(previous);
    if (kind === "policy" && args.input.expectedUpdatedAt !== undefined &&
      (previous?.data.updatedAt ?? new Date(0).toISOString()) !== args.input.expectedUpdatedAt) throw new Error("agent_policy_changed");
    const at = kind === "policy" && previous
      ? new Date(Math.max(Date.now(), Date.parse(String(previous.data.updatedAt)) + 1)).toISOString() : new Date().toISOString();
    const stamps = kind === "policy" || kind === "usage" ? { createdAt: previous?.data.createdAt ?? at, updatedAt: at }
      : kind === "visibility" ? { viewedAt: at, updatedAt: at } : kind === "reviewer" ? { updatedAt: at } : {};
    const data = safeRecord(kind, { ...args.input, workspaceId, runId, systemId, ...stamps });
    if (kind === "policy" && "scope" in data && data.scope !== (systemId ? "system_override" : "workspace")) {
      throw new Error("Invalid policy scope.");
    }
    if (kind === "comment" && "threadId" in data) {
      const id = ctx.db.normalizeId("agent_records", data.threadId);
      const thread = id && await ctx.db.get(id);
      if (!thread || thread.kind !== "thread" || thread.workspaceId !== workspaceId || thread.runId !== runId) {
        throw new Error("Review thread not found.");
      }
    }
    if (previous) {
      await ctx.db.patch(previous._id, { data });
      return { id: previous._id, ...data };
    }
    const id = await ctx.db.insert("agent_records", { kind, workspaceId, systemId, runId, singleton, data });
    return { id, ...data };
  }
});

const columns = ["scope", "skillId", "strategyId", "patternArtifactId", "targetType", "targetId", "status", "threadId", "approvalRequestId", "batchId"];
export const read = query({
  args: { kind: v.string(), ...keyArgs, workspaceId: v.optional(v.id("workspaces")), filters: v.any() },
  handler: async (ctx: QueryCtx, args: Partial<Key> & { kind: Kind; filters: Record<string, unknown> }) => {
    const { kind, runId, systemId, filters } = args;
    schema(kind);
    const run = runId ? await ctx.db.get(runId) : null;
    const workspaceId = args.workspaceId ?? run?.workspaceId;
    if (!workspaceId || (runId && run?.workspaceId !== workspaceId)) return [];
    if (kind === "policy") {
      const selected = (systemId && await byKey(ctx, workspaceId, kind, systemId)) || await byKey(ctx, workspaceId, kind, "workspace");
      return selected ? [unpack(selected)] : [];
    }
    if ((kind === "snapshot" || kind === "usage") && runId) {
      const selected = await byKey(ctx, workspaceId, kind, runId);
      return selected ? [unpack(selected)] : [];
    }
    const table = ctx.db.query("agent_records");
    const rows = runId ? table.withIndex("by_run", (q) => q.eq("runId", runId).eq("kind", kind))
      : systemId ? table.withIndex("by_workflow", (q) => q.eq("workspaceId", workspaceId).eq("kind", kind).eq("systemId", systemId))
      : table.withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId).eq("kind", kind));
    const selected = [];
    let scanned = 0;
    // An active run is indexed independently of the workspace-wide history.
    for await (const row of rows.order("desc")) {
      if (++scanned > 1000) break;
      if (row.workspaceId !== workspaceId || (systemId && row.systemId !== systemId)) continue;
      if (columns.some((k) => filters[k] !== undefined && row.data[k] !== filters[k])) continue;
      selected.push(unpack(row));
      if (selected.length >= 250) break;
    }
    return selected;
  }
});

export const change = mutation({
  args: { workspaceId: v.id("workspaces"), kind: v.string(), id: v.string(), status: v.string(),
    actor: v.optional(v.string()), at: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args: { workspaceId: Id<"workspaces">; kind: Kind; id: string; status: string; actor?: string; at?: string }) => {
    const { kind, workspaceId, status } = args;
    if (kind !== "revision" && kind !== "thread" && kind !== "handoff") return false;
    const id = ctx.db.normalizeId("agent_records", args.id);
    const previous = id && await ctx.db.get(id);
    if (!previous || previous.kind !== kind || previous.workspaceId !== workspaceId) return false;
    const at = args.at ?? new Date().toISOString();
    const change = kind === "handoff" ? { respondedAt: at } : kind === "thread" ? { resolvedAt: at, resolvedBy: args.actor } : { resolvedAt: at };
    const data = safeRecord(kind, { ...previous.data, status, ...change });
    await ctx.db.patch(previous._id, { data });
    return true;
  }
});
