import { START_METRIC } from "./admission";

/** Everything Pipes meters. Each event is one unit unless `quantity` says otherwise. */
export type UsageMetric = "run_started" | "step_completed" | "api_call" | "mcp_call" | "webhook_received" | "decision_fast" | "decision_deliberate";

export type UsageEvent = {
  metric: UsageMetric;
  quantity: number;
  at: string;
  month: string;
  systemId?: string;
  runId?: string;
  actorType?: string;
  /** What the event cost Pipes, in integer micro-dollars (decisions report model spend). */
  costMicros?: number;
};

/** Billable groups. Decisions are metered on their own (count and model spend) and are not in a group. */
const METRIC_GROUP: Partial<Record<UsageMetric, "runs" | "steps" | "calls">> = {
  run_started: "runs",
  step_completed: "steps",
  api_call: "calls",
  mcp_call: "calls",
  webhook_received: "calls"
};

export type UsageCounters = {
  byMetric: Record<UsageMetric, number>;
  daily: Array<{ day: string; runs: number; steps: number; calls: number }>;
  costMicros: number;
};

// Keep starts separate. A Free plan start reads the start shards without
// conflicting with concurrent requests for tools, steps and decisions.
export const START_SHARDS = 16;
export const SHARDS = 64;

export function usageShard(id: string, metric: UsageMetric): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(31, h) + id.charCodeAt(i)) >>> 0;
  return metric === START_METRIC ? h % START_SHARDS : START_SHARDS + h % (SHARDS - START_SHARDS);
}

export function emptyCounters(): UsageCounters {
  return {
    byMetric: { run_started: 0, step_completed: 0, api_call: 0, mcp_call: 0, webhook_received: 0,
      decision_fast: 0, decision_deliberate: 0 },
    daily: [], costMicros: 0
  };
}

function checked(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("invalid_usage_count");
  return n;
}

function dayRow(counters: UsageCounters, day: string) {
  const found = counters.daily.find(x => x.day === day);
  if (found) return found;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || counters.daily.length >= 32) throw new Error("invalid_usage_day");
  const row = { day, runs: 0, steps: 0, calls: 0 };
  counters.daily.push(row);
  return row;
}

/** Apply a receipt or reverse it when the source row is corrected. */
export function countReceipt(counters: UsageCounters, event: UsageEvent, direction: 1 | -1 = 1) {
  const { metric, quantity } = event;
  if (!Object.hasOwn(counters.byMetric, metric) || checked(quantity) < 1) throw new Error("invalid_usage_metric");
  const amount = direction * quantity;
  counters.byMetric[metric] = checked(counters.byMetric[metric] + amount);
  if (metric === "decision_fast" || metric === "decision_deliberate") {
    counters.costMicros = checked(counters.costMicros + direction * checked(event.costMicros ?? 0));
    return;
  }
  const group = METRIC_GROUP[metric]!;
  const row = dayRow(counters, event.at.slice(0, 10));
  row[group] = checked(row[group] + amount);
  if (!row.runs && !row.steps && !row.calls) counters.daily.splice(counters.daily.indexOf(row), 1);
}

export function mergeCounters(result: UsageCounters, shard: UsageCounters) {
  for (const key of Object.keys(result.byMetric) as UsageMetric[]) {
    result.byMetric[key] = checked(result.byMetric[key] + checked(shard.byMetric[key]));
  }
  for (const item of shard.daily) {
    const row = dayRow(result, item.day);
    for (const key of ["runs", "steps", "calls"] as const) row[key] = checked(row[key] + checked(item[key]));
  }
  result.costMicros = checked(result.costMicros + checked(shard.costMicros));
}

export function usageTotals({ byMetric, daily, costMicros }: UsageCounters) {
  return {
    totals: { runs: byMetric.run_started, steps: byMetric.step_completed,
      calls: checked(byMetric.api_call + byMetric.mcp_call + byMetric.webhook_received) },
    byMetric,
    daily: [...daily].sort((a, b) => a.day.localeCompare(b.day)),
    decisions: { fast: byMetric.decision_fast, deliberate: byMetric.decision_deliberate, costMicros }
  };
}
