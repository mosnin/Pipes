// @ts-nocheck
import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { BusTokenCache, admetosBusConfig } from "../src/lib/admetos/bus";
import type { AdmetosChange, RecordChange } from "../src/lib/admetos/events-contract";
import { OUTBOX_BATCH, claimDueRows, drainOutbox, isPrunable, recordOutboxRow, settleRow, systemOutboxRow } from "../src/lib/admetos/outbox";

// The Admetos event outbox in Convex. `enqueueSystemEvent` runs inside the
// mutation that changes the system, so the row commits with the change or not
// at all, and schedules a drain in that same transaction. A cron drains every
// minute as well, which is what recovers a row whose drain never ran or died
// mid-publish. The rules (claims, backoff, dead letters, retention) are in
// src/lib/admetos/outbox.ts, shared with the mock store.
//
// The drain publishes from here, so the bus settings (ADMETOS_EVENTS_URL,
// ADMETOS_ISSUER, ADMETOS_CLIENT_ID, ADMETOS_CLIENT_SECRET) must be set on the
// Convex deployment. Without them nothing is enqueued.

const tokens = new BusTokenCache();

/** Convex stores no undefined fields. */
const defined = (row) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));

const toRow = (doc) => ({
  eventId: doc.eventId,
  orgId: doc.orgId,
  workspaceId: doc.workspaceId,
  envelope: doc.envelope,
  traceparent: doc.traceparent,
  status: doc.status,
  attempts: doc.attempts,
  nextAttemptAt: doc.nextAttemptAt,
  claimId: doc.claimId,
  lastError: doc.lastError,
  createdAt: doc.createdAt,
  sentAt: doc.sentAt
});

/** Called from a mutation that changed a system: records its event in the same transaction. */
export async function enqueueSystemEvent(ctx, change: AdmetosChange, system: { id: string; workspaceId: string; name: string }, at: number, version?: string) {
  if (!admetosBusConfig(process.env)) return;
  const workspaceId = ctx.db.normalizeId("workspaces", system.workspaceId);
  const workspace = workspaceId ? await ctx.db.get(workspaceId) : null;
  if (!workspace?.admetosOrgId) return;
  const row = await systemOutboxRow({ change, system, orgId: workspace.admetosOrgId, at, version });
  const existing = await ctx.db.query("admetos_outbox").withIndex("by_event", (q) => q.eq("eventId", row.eventId)).first();
  if (existing) return;
  await ctx.db.insert("admetos_outbox", defined(row));
  await ctx.scheduler.runAfter(0, internal.admetosOutbox.drain, {});
}

/** Called from a mutation that changed any other record Pipes publishes (a loop): same rules. */
export async function enqueueRecordEvent(ctx, record: RecordChange, workspaceIdText: string) {
  if (!admetosBusConfig(process.env)) return;
  const workspaceId = ctx.db.normalizeId("workspaces", workspaceIdText);
  const workspace = workspaceId ? await ctx.db.get(workspaceId) : null;
  if (!workspace?.admetosOrgId) return;
  const row = await recordOutboxRow({ record, orgId: workspace.admetosOrgId, workspaceId: workspaceIdText });
  const existing = await ctx.db.query("admetos_outbox").withIndex("by_event", (q) => q.eq("eventId", row.eventId)).first();
  if (existing) return;
  await ctx.db.insert("admetos_outbox", defined(row));
  await ctx.scheduler.runAfter(0, internal.admetosOutbox.drain, {});
}

/**
 * Claims due rows. A mutation is serializable, so two drains claiming at once
 * cannot both take a row: the second sees the first's lease.
 */
export const claim = internalMutation({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const now = Date.now();
    const docs = await ctx.db.query("admetos_outbox").withIndex("by_status_due", (q) => q.eq("status", "pending").lte("nextAttemptAt", now)).take(limit);
    const rows = docs.map(toRow);
    const claimed = claimDueRows(rows, now, limit, crypto.randomUUID());
    for (const row of claimed) {
      const doc = docs.find((d) => d.eventId === row.eventId);
      await ctx.db.patch(doc._id, { claimId: row.claimId, nextAttemptAt: row.nextAttemptAt });
    }
    return claimed;
  }
});

/** Records an attempt, only while the caller's claim still holds the row. */
export const settle = internalMutation({
  args: { eventId: v.string(), claimId: v.string(), settlement: v.any() },
  handler: async (ctx, { eventId, claimId, settlement }) => {
    const doc = await ctx.db.query("admetos_outbox").withIndex("by_event", (q) => q.eq("eventId", eventId)).first();
    if (!doc) return false;
    const row = toRow(doc);
    if (!settleRow(row, claimId, settlement)) return false;
    await ctx.db.replace(doc._id, defined(row));
    return true;
  }
});

/** Deletes sent rows past retention, a bounded batch per run. Dead letters stay. */
export const prune = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const docs = await ctx.db.query("admetos_outbox").withIndex("by_status_sent", (q) => q.eq("status", "sent")).take(500);
    let removed = 0;
    for (const doc of docs) {
      if (!isPrunable(toRow(doc), now)) continue;
      await ctx.db.delete(doc._id);
      removed += 1;
    }
    return removed;
  }
});

export const drain = internalAction({
  args: {},
  handler: async (ctx) => {
    const cfg = admetosBusConfig(process.env);
    if (!cfg) return null;
    const store = {
      claim: (_now, limit) => ctx.runMutation(internal.admetosOutbox.claim, { limit }),
      settle: (eventId, claimId, settlement) => ctx.runMutation(internal.admetosOutbox.settle, { eventId, claimId, settlement }),
      prune: () => ctx.runMutation(internal.admetosOutbox.prune, {})
    };
    const result = await drainOutbox(store, cfg, { fetch, now: Date.now, cache: tokens }, OUTBOX_BATCH);
    // A full batch may mean more are due: carry on without waiting for the cron.
    if (result.claimed === OUTBOX_BATCH) await ctx.scheduler.runAfter(0, internal.admetosOutbox.drain, {});
    return result;
  }
});
