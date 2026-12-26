// @ts-nocheck
import { mutation, query } from "./lib";
import { v } from "convex/values";
import { enqueueRecordEvent } from "./admetosOutbox";
import { assertDocumentWorkspace, listWorkspace } from "../src/lib/convex/documentScope";

const now = () => new Date().toISOString();

type Row = { kind: string; docId: string; workspaceId: string; refId?: string; data: unknown; createdAt: string; updatedAt: string };
const shape = (row: Row) => ({ kind: row.kind, id: row.docId, workspaceId: row.workspaceId, refId: row.refId, data: row.data, createdAt: row.createdAt, updatedAt: row.updatedAt });

export const get = query({
  args: { kind: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", args.kind).eq("docId", args.id)).first();
    return row ? shape(row) : null;
  }
});

export const put = mutation({
  args: { kind: v.string(), id: v.string(), workspaceId: v.string(), refId: v.optional(v.string()), data: v.any() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", args.kind).eq("docId", args.id)).first();
    assertDocumentWorkspace(existing, args.workspaceId);
    const ts = now();
    if (existing) {
      await ctx.db.patch(existing._id, { workspaceId: args.workspaceId, refId: args.refId, data: args.data, updatedAt: ts });
      return shape({ ...existing, workspaceId: args.workspaceId, refId: args.refId, data: args.data, updatedAt: ts });
    }
    const row = { kind: args.kind, docId: args.id, workspaceId: args.workspaceId, refId: args.refId, data: args.data, createdAt: ts, updatedAt: ts };
    await ctx.db.insert("documents", row);
    return shape(row);
  }
});

/** Subscription fingerprint only. The app server reauthorizes each subsequent data read. */
export const cloudHead = query({
  args: { workspaceId: v.string() },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    return Promise.all(["cloud_run_summary", "cloud_version_summary", "cloud_project_summary", "cloud_report_summary"].map(async (kind) => {
      const row = await ctx.db.query("documents").withIndex("by_kind_workspace_updated", (q) =>
        q.eq("kind", kind).eq("workspaceId", workspaceId)).order("desc").first();
      return row ? [row.docId, row.data.rev ?? 0, row.updatedAt] : null;
    }));
  }
});

export const recent = query({
  args: { kind: v.string(), workspaceId: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const count = Math.min(250, Math.max(1, Math.trunc(args.limit)));
    const rows = await ctx.db.query("documents").withIndex("by_kind_workspace_updated", (q) =>
      q.eq("kind", args.kind).eq("workspaceId", workspaceId)).order("desc").take(count);
    return rows.map(shape);
  }
});

export const list = query({
  args: { kind: v.string(), workspaceId: v.optional(v.string()), allWorkspaces: v.optional(v.literal(true)), refId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const rows = args.refId
      ? await ctx.db.query("documents").withIndex("by_kind_ref", (q) => q.eq("kind", args.kind).eq("refId", args.refId)).collect()
      : workspaceId
        ? await ctx.db.query("documents").withIndex("by_kind_workspace", (q) => q.eq("kind", args.kind).eq("workspaceId", workspaceId)).collect()
        : await ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", args.kind)).collect();
    return rows.filter((r) => !workspaceId || r.workspaceId === workspaceId).map(shape);
  }
});

export const remove = mutation({
  args: { kind: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", args.kind).eq("docId", args.id)).first();
    if (row) await ctx.db.delete(row._id);
  }
});

/**
 * Conditional commit. Convex mutations are serializable transactions, so the
 * read of the current rev, the compare and every write below happen as one
 * unit: if another commit moved the rev first, this one writes nothing.
 */
const docArg = { kind: v.string(), id: v.string(), workspaceId: v.string(), refId: v.optional(v.string()), data: v.any() };
export const commit = mutation({
  args: { put: v.object({ ...docArg, expectedRev: v.number() }), inserts: v.optional(v.array(v.object(docArg))), events: v.optional(v.array(v.any())), guard: v.optional(v.object({ kind: v.string(), id: v.string(), expectedRev: v.number() })) },
  handler: async (ctx, args) => {
    const find = (kind, id) => ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", kind).eq("docId", id)).first();
    const existing = await find(args.put.kind, args.put.id);
    const currentRev = existing ? Number(existing.data?.rev ?? 0) : -1;
    if (currentRev !== args.put.expectedRev) return { ok: false, currentRev };
    if (args.guard) {
      const parent = await find(args.guard.kind, args.guard.id);
      if (!parent || parent.workspaceId !== args.put.workspaceId || parent.data?.rev !== args.guard.expectedRev) return { ok: false, currentRev };
    }
    const ts = now();
    const { expectedRev, ...put } = args.put;
    const docs = [put, ...(args.inserts ?? [])];
    // Every document is checked before anything is written.
    for (const doc of docs) assertDocumentWorkspace(doc === put ? existing : await find(doc.kind, doc.id), doc.workspaceId);
    for (const doc of docs) {
      const found = doc === put ? existing : await find(doc.kind, doc.id);
      if (found) await ctx.db.patch(found._id, { workspaceId: doc.workspaceId, refId: doc.refId, data: doc.data, updatedAt: ts });
      else await ctx.db.insert("documents", { kind: doc.kind, docId: doc.id, workspaceId: doc.workspaceId, refId: doc.refId, data: doc.data, createdAt: ts, updatedAt: ts });
    }
    // The events commit with the change or not at all (convex/admetosOutbox.ts).
    for (const event of args.events ?? []) await enqueueRecordEvent(ctx, event, args.put.workspaceId);
    return { ok: true };
  }
});
