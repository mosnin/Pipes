// @ts-nocheck
import { currentAuthority, mutation, query } from "./lib";
import { v } from "convex/values";
import { startWindow, USAGE_KIND } from "../src/domain/usage/admission";
import { canAdmit, readUsage, reindexUsage as indexPage, updateUsage } from "../src/lib/convex/usage";
import { screenHead } from "../src/domain/studio/sweep/read";
import { documentAccess, SCREEN_ACCESS, SWEEP_KIND, PART_KIND } from "../src/domain/cloud/design-access";
import { applyInDatabase, checkAccess } from "../src/lib/convex/project-mutation";
import { ADMISSION_LIMIT, MAX_REVIEWED_RELEASES, matchesAuthority, stillReviewed, sameRelease } from "../src/lib/convex/authority";
import { eligible, positions, selector } from "../src/lib/convex/workOffers";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { ALERTS, signal, HISTORY, WIDTH, METRICS, initialize, principal as metricPrincipal, reduceMetrics } from "../src/domain/cloud/metrics";
import { SHADOW_LIMIT, shadow } from "../src/domain/cloud/shadow";
import { VERSION_SUMMARY, QUEUE_INDEX, PROJECT_SUMMARY, RELEASE_KIND, PROJECT_KIND, OUTCOME_KIND } from "../src/domain/cloud/kinds";
import { admetosBusConfig } from "../src/lib/admetos/bus";
import { DIRECTORY } from "../src/domain/cloud/directory";
import { enqueueRecordEvent, enqueueRecordBatch } from "./admetosOutbox";
import { assertDocumentWorkspace, listWorkspace } from "../src/lib/convex/documentScope";

const now = () => new Date().toISOString();

type Row = { kind: string; docId: string; workspaceId: string; refId?: string; data: unknown; createdAt: string; updatedAt: string };
const shape = (row: Row) => ({ kind: row.kind, id: row.docId, workspaceId: row.workspaceId, refId: row.refId, data: row.data, createdAt: row.createdAt, updatedAt: row.updatedAt });

/** Maintain compact role and deadline memberships atomically with the work record.
 * A renewal normally touches only the deadline. Keep active roles at the original FIFO position. */
async function syncOffers(ctx, row) {
  if (row.kind !== QUEUE_INDEX) return;
  const { workspaceId, id: projectId } = row;
  const next = positions(row.data, row.refId === "closed");
  const old = await ctx.db.query("workOffers").withIndex("by_project", (q) =>
    q.eq("workspaceId", workspaceId).eq("projectId", projectId)).collect();
  for (const item of old) {
    const position = next.get(item.selector);
    if (position === undefined) await ctx.db.delete(item._id);
    else if (item.selector === "due" && position !== item.position) await ctx.db.patch(item._id, { position });
    next.delete(item.selector);
  }
  for (const [selector, position] of next) await ctx.db.insert("workOffers", { workspaceId, projectId, selector, position });
}

/** Upgrade pre-index queues in bounded pages. Missing read eligibility must never widen a claim. */
export const reindexWork = internalMutation({
  args: { after: v.optional(v.string()) },
  handler: async (ctx, { after }) => {
    const rows = await ctx.db.query("documents").withIndex("by_kind_doc", (q) =>
      q.eq("kind", QUEUE_INDEX).gt("docId", after ?? "")).take(9);
    for (const row of rows.slice(0, 8)) {
      const lookup = (kind, id) => ctx.db.query("documents").withIndex("by_kind_doc", (q) =>
        q.eq("kind", kind).eq("docId", id)).unique();
      if (row.refId === "ready" && !row.data.readRoles) {
        const summary = await lookup(PROJECT_SUMMARY, row.docId);
        const release = summary?.data.version ? await lookup(RELEASE_KIND, summary.data.version) : undefined;
        if (summary?.workspaceId !== row.workspaceId || release?.workspaceId !== row.workspaceId) throw new Error("incomplete_queue");
        const roles = new Set(release.data.plan.tasks.filter((task) => summary.data.ready.includes(task.id) &&
          task.kind === "agent" && task.effect === "read" && task.costMicros <= summary.data.remaining).map((task) => task.role));
        row.data = { ...row.data, readRoles: row.data.roles.filter((role) => roles.has(role)) };
        await ctx.db.patch(row._id, { data: row.data });
      }
      await syncOffers(ctx, { ...row, id: row.docId });
    }
    return { processed: Math.min(8, rows.length), after: rows.length > 8 ? rows[7].docId : null };
  }
});

/** Single consistent snapshot. Never send a project input to the API process. */
export const compareDecision = query({
  args: { workspaceId: v.string(), version: v.string() },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const load = async (kind: string, id: string, refId?: string) => {
      const doc = await ctx.db.query("documents").withIndex("by_kind_doc",
        (q) => q.eq("kind", kind).eq("docId", id)).first();
      if (doc?.workspaceId !== workspaceId || doc.data.id !== id || refId && doc.refId !== refId) return null;
      return doc.data;
    };
    const version = await load(RELEASE_KIND, args.version);
    if (!version?.threshold || !version.parent || !await load(RELEASE_KIND, version.parent)) return null;
    const outcomes = await ctx.db.query("documents").withIndex("by_kind_workspace_ref_updated", (q) =>
      q.eq("kind", OUTCOME_KIND).eq("workspaceId", workspaceId).eq("refId", version.parent))
      .order("desc").take(SHADOW_LIMIT + 1);
    const rows = await Promise.all(outcomes.slice(0, SHADOW_LIMIT).map((r) => load(PROJECT_KIND, r.docId, version.parent)));
    return shadow(version, rows, outcomes.length > SHADOW_LIMIT);
  }
});

export const findWork = query({
  args: { workspaceId: v.string(), toolkits:v.optional(v.array(v.string())),role: v.optional(v.string()), readOnly: v.boolean(), measurement: v.optional(v.boolean()), turn:v.optional(v.boolean()), signal:v.optional(v.boolean()), timed:v.optional(v.boolean()),
    limit: v.number(), now: v.number(), principal: v.optional(v.string()), cursor: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const n = Math.max(1, Math.min(Math.trunc(args.limit), 30));
    const offers = (name: string, due = false) => ctx.db.query("workOffers").withIndex("by_selector", (q) => {
      const scope = q.eq("workspaceId", workspaceId).eq("selector", name);
      return due ? scope.lte("position", args.now) : scope;
    }).order("asc");
    // Keep scanning past the worker's own reviews. Bound document reads even if
    // every result is blocked. The resume cursor is for this role's index only.
    const [window, due] = await Promise.all([
      offers(selector(args.role, args.readOnly, args.measurement, args.turn, args.signal,args.timed)).paginate({ cursor: args.cursor ?? null, numItems: 48 }),
      offers("due", true).take(n + 1)
    ]);
    const ready = [];
    let start = 0;
    while (ready.length < n && start < window.page.length) {
      const chunk = window.page.slice(start, start + (start ? Math.max(12, n - ready.length) : n));
      const rows = await Promise.all(chunk.map((item) => ctx.db.query("documents").withIndex("by_kind_doc",
        (q) => q.eq("kind", QUEUE_INDEX).eq("docId", item.projectId)).first()));
      for (const row of rows) {
        const job = row?.workspaceId === workspaceId && row.refId === "ready" &&
          eligible(row.data, args.role, args.readOnly, args.measurement, args.principal, args.turn,args.toolkits,args.now,args.signal,args.timed);
        if (job) ready.push(job);
      }
      start += chunk.length;
    }
    const more = ready.length > n || start < window.page.length || !window.isDone || due.length > n;
    return { ready: ready.slice(0, n), due: due.slice(0, n).map((item) => item.projectId), more,
      ...(!window.isDone && ready.length < n ? { cursor: window.continueCursor } : {}) };
  }
});

export const get = query({
  args: { kind: v.string(), id: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", args.kind).eq("docId", args.id)).first();
    return row ? shape(row) : null;
  }
});

export const monthlyUsage = query({
  args: { workspaceId: v.string(), month: v.string() },
  handler: (ctx, args) => readUsage(ctx, listWorkspace(args), args.month)
});

export const reindexUsage = internalMutation({ args: {}, handler: ctx => indexPage(ctx) });

export const put = mutation({
  args: { kind: v.string(), id: v.string(), workspaceId: v.string(), refId: v.optional(v.string()), data: v.any() },
  handler: async (ctx, args) => {
    if (args.kind === QUEUE_INDEX) await syncOffers(ctx, args);
    const existing = await ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", args.kind).eq("docId", args.id)).first();
    assertDocumentWorkspace(existing, args.workspaceId);
    const marker = args.kind === USAGE_KIND ? await updateUsage(ctx, args.id, existing, args) : {};
    const ts = now();
    if (existing) {
      await ctx.db.patch(existing._id, { ...marker, workspaceId: args.workspaceId, refId: args.refId, data: args.data, updatedAt: ts });
      return shape({ ...existing, workspaceId: args.workspaceId, refId: args.refId, data: args.data, updatedAt: ts });
    }
    const row = { ...marker, kind: args.kind, docId: args.id, workspaceId: args.workspaceId, refId: args.refId, data: args.data, createdAt: ts, updatedAt: ts };
    await ctx.db.insert("documents", row);
    return shape(row);
  }
});

/** Subscription fingerprint only. The app server reauthorizes each subsequent data read. */
export const cloudHead = query({
  args: { workspaceId: v.string() },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    return Promise.all(["loop", "cloud_run_summary", "cloud_version_summary", "cloud_project_summary", "cloud_report_summary", "cloud_benchmark_summary", "cloud_trial_summary", ALERTS].map(async (kind) => {
      const row = await ctx.db.query("documents").withIndex("by_kind_workspace_updated", (q) =>
        q.eq("kind", kind).eq("workspaceId", workspaceId)).order("desc").first();
      return row ? [row.docId, row.data.rev ?? 0, row.updatedAt] : null;
    }));
  }
});

/** The implicit _creationTime suffix preserves admission order even after a late correction. */
/** A single tenant-scoped snapshot of publication headers without loading plans. */
export const releaseHeaders = query({
  args: { workspaceId: v.string(), ids: v.array(v.string()) },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    if (args.ids.length > MAX_REVIEWED_RELEASES) throw new Error("release_limit");
    const rows = await Promise.all(args.ids.map((id) => ctx.db.query("documents").withIndex("by_kind_doc",
      (q) => q.eq("kind", VERSION_SUMMARY).eq("docId", id)).first()));
    return rows.flatMap((row) => row?.workspaceId === workspaceId && row.docId === row.data.id ?
      [{ id: row.docId, state: row.data.state, rev: row.data.rev }] : []);
  }
});

export const byCreation = query({
  args: { kind: v.string(), workspaceId: v.string(), refId: v.string(), limit: v.number(), order: v.union(v.literal("asc"), v.literal("desc")) },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const rows = await ctx.db.query("documents").withIndex("by_kind_workspace_ref", (q) =>
      q.eq("kind", args.kind).eq("workspaceId", workspaceId).eq("refId", args.refId))
      .order(args.order).take(Math.min(250, Math.max(1, Math.trunc(args.limit))));
    return rows.map(shape);
  }
});

export const recent = query({
  args: { kind: v.string(), workspaceId: v.string(), limit: v.number(), refId: v.optional(v.string()), oldest: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const count = Math.min(250, Math.max(1, Math.trunc(args.limit)));
    const base = ctx.db.query("documents");
    const indexed = args.refId === undefined
      ? base.withIndex("by_kind_workspace_updated", (q) => q.eq("kind", args.kind).eq("workspaceId", workspaceId))
      : base.withIndex("by_kind_workspace_ref_updated", (q) => q.eq("kind", args.kind).eq("workspaceId", workspaceId).eq("refId", args.refId));
    const rows = await indexed.order(args.oldest ? "asc" : "desc").take(count);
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
    if (row?.kind === QUEUE_INDEX) await syncOffers(ctx, { ...row, id: row.docId, refId: "closed" });
    if (row?.kind === USAGE_KIND) await updateUsage(ctx, row.docId, row, null);
    if (row) await ctx.db.delete(row._id);
  }
});

/**
 * Conditional commit. Convex mutations are serializable transactions, so the
 * read of the current rev, the compare and every write below happen as one
 * unit: if another commit moved the rev first, this one writes nothing.
 */
const level = v.union(v.literal("Admin"), v.literal("Editor"));
const authority = v.object({ userId: v.string(), member: v.string(), organization: v.string(), level });

export const automationAuthority = query({
  args: { workspaceId: v.string(), level, userId: v.optional(v.string()) },
  handler: async (ctx, args) => currentAuthority(ctx, args.workspaceId, args.level, args.userId)
});

const docArg = { kind: v.string(), id: v.string(), workspaceId: v.string(), refId: v.optional(v.string()), data: v.any() };
const providers = v.optional(v.object({
  workspace:v.string(), version:v.string(), org:v.optional(v.string()), at:v.number(), usable:v.array(v.string()),
  result:v.union(v.literal("checked"),v.literal("unconfigured"),v.literal("unknown"))
}));
const principal = { providers, mcpTool: v.optional(v.string()), actorId: v.string(), actorType: v.union(v.literal("user"), v.literal("agent")), userId: v.string(), workspaceId: v.string() };

/** Compact replay path. No grant is inherited from another call. The
 * application supplies readAt to vary the query as time passes. Only the
 * storage clock decides grant expiry. Ownership, lease and search state
 * come from the same snapshot. */
export const screenStatus = query({
  args: { actor: v.object(principal), id: v.string(), key: v.string(), part: v.number(), readAt: v.number() },
  handler: async (ctx, args) => {
    await checkAccess(ctx, args.actor, false, SCREEN_ACCESS);
    const find = (kind, id) => ctx.db.query("documents").withIndex("by_kind_doc", (q) =>
      q.eq("kind", kind).eq("docId", id)).unique();
    const [parent, group] = await Promise.all([find(SWEEP_KIND,args.id),find(PART_KIND,args.key)]);
    return screenHead(args,parent,group);
  }
});

async function commitBatch(ctx, args) {
  const find = (kind, id) => ctx.db.query("documents").withIndex("by_kind_doc", (q) => q.eq("kind", kind).eq("docId", id)).first();
  const existing = await find(args.put.kind, args.put.id);
  const currentRev = existing ? Number(existing.data?.rev ?? 0) : -1;
  if (currentRev !== args.put.expectedRev) return { ok: false, currentRev };
  if (args.put.kind === DIRECTORY && args.put.data.enabled && !admetosBusConfig()) return { ok: false, currentRev };
  if (args.dispatch) {
    if (args.dispatch.workspaceId !== args.put.workspaceId) throw new Error("workspace_mismatch");
    await checkAccess(ctx, args.dispatch, args.dispatch.requiresOpen, documentAccess(args.put));
  }
  if (args.guard) {
    if (args.guard.notAfter !== undefined && Date.now() >= args.guard.notAfter) return { ok: false, currentRev };
    const a = args.guard.authority;
    if (a && !matchesAuthority(await currentAuthority(ctx, args.put.workspaceId, a.level, a.userId), a)) return { ok: false, currentRev };
    const releases = args.guard.releases;
    if (releases) {
      if (releases.versions.length > MAX_REVIEWED_RELEASES) return { ok: false, currentRev };
      const rows = await Promise.all(releases.versions.map((item) => find(releases.kind, item.id)));
      if (releases.versions.some((v, i) => !sameRelease(args.put.workspaceId, v, rows[i]))) return { ok: false, currentRev };
    }
    const admissions = args.guard.admissions;
    if (admissions) {
      const rows = await ctx.db.query("documents").withIndex("by_kind_workspace_ref", q =>
        q.eq("kind", admissions.kind).eq("workspaceId", args.put.workspaceId).eq("refId", admissions.refId))
        .order("desc").take(ADMISSION_LIMIT);
      if (!stillReviewed(admissions.keys, rows.map(shape))) return { ok: false, currentRev };
    }
    const parent = await find(args.guard.kind, args.guard.id);
    if (!parent || parent.workspaceId !== args.put.workspaceId || (parent.data?.rev ?? 0) !== args.guard.expectedRev) return { ok: false, currentRev };
  }
  if (args.freeStart) {
    // The index range and the new usage row belong to this transaction.
    // Concurrent launches contending for the final slot must serialize.
    const workspace = args.put.workspaceId;
    const refId = startWindow(workspace, args.inserts);
    if (!(await canAdmit(ctx, workspace, refId))) return { ok: false, currentRev, limit: "runs" };
  }
  const ts = now();
  const { expectedRev, ...put } = args.put;
  const docs = [put, ...(args.inserts ?? [])];
  // Validate all targets before applying the batch. Reuse index lookups for unique targets.
  const rows = await Promise.all(docs.map((doc) => doc === put ? existing : find(doc.kind, doc.id)));
  for (const [i, doc] of docs.entries()) assertDocumentWorkspace(rows[i], doc.workspaceId);
  const applied = new Set();
  for (const [i, doc] of docs.entries()) {
    const key = JSON.stringify([doc.kind, doc.id]);
    const found = applied.has(key) ? await find(doc.kind, doc.id) : rows[i];
    assertDocumentWorkspace(found, doc.workspaceId);
    if (found && doc.kind === USAGE_KIND && doc !== put) throw new Error("usage_receipt_exists");
    const marker = doc.kind === USAGE_KIND ? await updateUsage(ctx, doc.id, found, doc) : {};
    if (found) await ctx.db.patch(found._id, { ...marker, workspaceId: doc.workspaceId, refId: doc.refId, data: doc.data, updatedAt: ts });
    else await ctx.db.insert("documents", { ...marker, kind: doc.kind, docId: doc.id, workspaceId: doc.workspaceId, refId: doc.refId, data: doc.data, createdAt: ts, updatedAt: ts });
    applied.add(key);
  }
  for (const doc of docs) if (doc.kind === QUEUE_INDEX) await syncOffers(ctx, doc);
  if (args.events?.length) await enqueueRecordBatch(ctx, args.events, args.put.workspaceId);
  return { ok: true };
}

export const commit = mutation({
  args: { freeStart: v.optional(v.literal(true)), put: v.object({ ...docArg, expectedRev: v.number() }), inserts: v.optional(v.array(v.object(docArg))), events: v.optional(v.array(v.any())),
    dispatch: v.optional(v.object({ ...principal, requiresOpen: v.boolean() })),
    guard: v.optional(v.object({ kind: v.string(), id: v.string(), expectedRev: v.number(), notAfter: v.optional(v.number()), authority: v.optional(authority),
      releases: v.optional(v.object({ kind: v.string(), versions: v.array(v.object({ id: v.string(), state: v.string(), rev: v.number() })) })),
      admissions: v.optional(v.object({ kind: v.string(), refId: v.string(), keys: v.array(v.string()) }))
    })) },
  handler: commitBatch
});

export const applyProject = mutation({
  args: { items: v.array(v.object({ ...principal, project: v.string(), receiptId: v.string(), cmd: v.any(), digest: v.string(), at: v.number() })) },
  handler: (ctx, args) => applyInDatabase(ctx, args.items, async (batch) => {
    if (!(await commitBatch(ctx, batch)).ok) throw new Error("project_revision_changed");
  })
});

export const eventsReady = query({ args: {}, handler: () => Boolean(admetosBusConfig()) });

/** Coarse workspace delivery metrics. Never return event bodies, authentication data or provider failures. */
export const deliveryStats = query({
  args: { workspaceId: v.string() },
  handler: async (ctx, args) => {
    const workspaceId = listWorkspace(args);
    const id = ctx.db.normalizeId("workspaces", workspaceId);
    const workspace = id ? await ctx.db.get(id) : null;
    const [pending, dead, sent] = await Promise.all(["pending", "dead", "sent"].map((status) =>
      ctx.db.query("admetos_outbox").withIndex("by_workspace_status_created", (q) =>
        q.eq("workspaceId", workspaceId).eq("status", status)).order("desc").take(101)));
    return {
      configured: !!admetosBusConfig(), linked: !!workspace?.admetosOrgId,
      pending: pending.length, dead: dead.length, sent: sent.length,
      lastSentAt: sent.reduce((last, row) => Math.max(last, row.sentAt ?? 0), 0)
    };
  }
});

/** Keep one bounded record per workspace. Convex runs the close even when an application
 * instance goes to sleep. The second wake-up removes idle aggregates after retention. */
async function sample(ctx, request) {
  const { workspaceId, update } = request;
  if (update.op === "batch" && update.samples.length > 128) throw new Error("Batch too large");
  const id = ctx.db.normalizeId("workspaces", workspaceId);
  const ws = id && await ctx.db.get(id);
  if (!ws || ws.admetosEndedAt != null) return "denied";
  const row = await ctx.db.query("documents").withIndex("by_kind_doc", (q) =>
    q.eq("kind", METRICS).eq("docId", workspaceId)).first();
  if (row && row.workspaceId !== workspaceId) return "denied";
  const state = row?.data ?? initialize();
  const previous = signal(state)?.id;
  const actor = metricPrincipal(state, update);
  const authority = actor ? await currentAuthority(ctx, workspaceId, "Admin", actor) : null;
  const now = Date.now();
  const { result, save, events, audit, schedule } = reduceMetrics(request, state, authority,
    Boolean(ws.admetosOrgId), Boolean(admetosBusConfig(process.env)), now);
  if (!save) return result;
  const timestamp = new Date(now).toISOString();
  if (row) await ctx.db.patch(row._id, { data: save, updatedAt: timestamp });
  else await ctx.db.insert("documents", { kind: METRICS, docId: workspaceId, workspaceId, data: save, createdAt: timestamp, updatedAt: timestamp });
  if (audit) await ctx.db.insert("audit_events", audit);
  const next = signal(save);
  if (previous !== next?.id) {
    const alert = await ctx.db.query("documents").withIndex("by_kind_doc", (q) =>
      q.eq("kind", ALERTS).eq("docId", workspaceId)).first();
    if (alert && alert.workspaceId !== workspaceId) throw new Error("workspace_mismatch");
    if (alert && !next) await ctx.db.delete(alert._id);
    else if (alert) await ctx.db.patch(alert._id, { data: next, updatedAt: timestamp });
    else if (next) await ctx.db.insert("documents", { kind: ALERTS, docId: workspaceId, workspaceId, data: next, createdAt: timestamp, updatedAt: timestamp });
  }
  for (const event of events ?? []) await enqueueRecordEvent(ctx, event, workspaceId);
  if (schedule && save.open) {
    const start = save.open.start;
    const job = { workspaceId, epoch: save.epoch, start };
    await ctx.scheduler.runAt(start + WIDTH, internal.documents.checkpointMetrics, job);
    await ctx.scheduler.runAt(start + (HISTORY + 1) * WIDTH, internal.documents.checkpointMetrics, job);
  }
  return result;
}

export const metrics = mutation({
  args: { workspaceId: v.string(), update: v.any() },
  handler: sample
});
export const checkpointMetrics = internalMutation({
  args: { workspaceId: v.string(), epoch: v.string(), start: v.number() },
  handler: (ctx, { workspaceId, epoch, start }) => sample(ctx, { workspaceId, update: { op: "checkpoint", epoch, start } })
});
