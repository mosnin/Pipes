import type { MutationCtx, QueryCtx } from "../../../convex/_generated/server";
import { FREE_MONTHLY_RUNS, runFits, START_METRIC, USAGE_KIND } from "../../domain/usage/admission";
import { countReceipt, emptyCounters, mergeCounters, SHARDS, START_SHARDS, usageShard, type UsageEvent } from "../../domain/usage/counters";

type Receipt = { kind: string; workspaceId: string; refId?: string; data: unknown; summarized?: boolean };
type Update = { workspaceId: string; refId: string; shard: number; event: UsageEvent; direction: 1 | -1 };

function change(row: Receipt, id: string, direction: 1 | -1): Update {
  const event = row.data as UsageEvent;
  if (!event || !/^\d{4}-(0[1-9]|1[0-2])$/.test(event.month) || row.refId !== row.workspaceId + ":" + event.month)
    throw new Error("invalid_usage_window");
  return { workspaceId: row.workspaceId, refId: row.refId, shard: usageShard(id, event.metric), event, direction };
}

/** Apply corrections, removals and legacy imports in the same mutation as
 * the source receipt. Each transaction reads each affected shard once. */
async function update(ctx: MutationCtx, changes: Update[]) {
  const groups = new Map<string, Update[]>();
  for (const delta of changes) {
    const key = JSON.stringify([delta.workspaceId, delta.refId, delta.shard]);
    const batch = groups.get(key);
    if (batch) batch.push(delta);
    else groups.set(key, [delta]);
  }
  await Promise.all([...groups.values()].map(async group => {
    const { workspaceId, refId, shard } = group[0];
    const current = await ctx.db.query("usage_totals").withIndex("by_month", q =>
      q.eq("workspaceId", workspaceId).eq("refId", refId).eq("shard", shard)).unique();
    const counts = current?.counts ?? emptyCounters();
    for (const { event, direction } of group) countReceipt(counts, event, direction);
    if (current) {
      if (Object.values(counts.byMetric).every(n => n === 0)) await ctx.db.delete(current._id);
      else await ctx.db.patch(current._id, { counts });
    } else await ctx.db.insert("usage_totals", { workspaceId, refId, shard, counts });
  }));
}

export async function updateUsage(ctx: MutationCtx, id: string, before: Receipt | null, after: Receipt | null) {
  const changes: Update[] = [];
  if (before?.kind === USAGE_KIND && before.summarized) changes.push(change(before, id, -1));
  if (after?.kind === USAGE_KIND) changes.push(change(after, id, 1));
  if (changes.length) await update(ctx, changes);
  return after?.kind === USAGE_KIND ? { summarized: true } : {};
}

function pending(ctx: QueryCtx, workspaceId: string, refId: string) {
  return ctx.db.query("documents").withIndex("by_usage_state", q =>
    q.eq("kind", USAGE_KIND).eq("summarized", undefined).eq("workspaceId", workspaceId).eq("refId", refId));
}

/** Both indexed ranges are read with the caller's write snapshot. */
export async function canAdmit(ctx: QueryCtx, workspaceId: string, refId: string) {
  const [shards, previous] = await Promise.all([
    ctx.db.query("usage_totals").withIndex("by_month", q =>
      q.eq("workspaceId", workspaceId).eq("refId", refId).lt("shard", START_SHARDS)).take(START_SHARDS + 1),
    pending(ctx, workspaceId, refId).filter(q => q.eq(q.field("data.metric"), START_METRIC)).take(FREE_MONTHLY_RUNS)
  ]);
  if (shards.length > START_SHARDS) throw new Error("invalid_usage_shards");
  return runFits([...previous, ...shards.map(row => ({ data: { quantity: row.counts.byMetric.run_started } }))]);
}

/** Never return partial usage. Months with more than 512 unindexed
 * receipts use the original reader until the migration catches up. */
export async function readUsage(ctx: QueryCtx, workspaceId: string, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("invalid_month");
  const refId = workspaceId + ":" + month;
  const [shards, previous] = await Promise.all([
    ctx.db.query("usage_totals").withIndex("by_month", q =>
      q.eq("workspaceId", workspaceId).eq("refId", refId)).take(SHARDS + 1),
    pending(ctx, workspaceId, refId).take(513)
  ]);
  if (shards.length > SHARDS) throw new Error("invalid_usage_shards");
  if (previous.length > 512) return null;
  const total = emptyCounters();
  for (const { counts } of shards) mergeCounters(total, counts);
  for (const row of previous) countReceipt(total, row.data as UsageEvent);
  return total;
}

/** One operator-initiated page. The index excludes completed rows, so
 * a retry after a lost reply cannot apply an old receipt twice. */
export async function reindexUsage(ctx: MutationCtx) {
  const rows = await ctx.db.query("documents").withIndex("by_usage_state", q =>
    q.eq("kind", USAGE_KIND).eq("summarized", undefined)).take(33);
  const selected = rows.slice(0, 32);
  await update(ctx, selected.map(row => change(row, row.docId, 1)));
  await Promise.all(selected.map(row => ctx.db.patch(row._id, { summarized: true })));
  return { indexed: selected.length, more: rows.length > selected.length };
}
