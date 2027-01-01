// Run from the repository root. Simulate one busy workspace, then replay
// corrections and merge the partitions in reverse order. No provider traffic.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createJiti } from "jiti";

const load = createJiti(resolve("check-usage.cjs"), { alias: { "@": resolve("src") } });
const { emptyCounters, usageShard, mergeCounters, countReceipt, usageTotals, SHARDS, START_SHARDS } =
  load("@/domain/usage/counters");
const metrics = ["run_started", "api_call", "mcp_call", "decision_fast", "step_completed",
  "decision_deliberate", "webhook_received"];
const blocks = Array.from({ length: SHARDS }, emptyCounters);
const days = Array.from({ length: 31 }, (_, i) => ({
  day: "2026-12-" + String(i + 1).padStart(2, "0"), runs: 0, steps: 0, calls: 0
}));
const independent = Object.fromEntries(metrics.map(k => [k, 0]));
const events = 1_000_000;
let cost = 0, changed = 0, removed = 0, rawBytes = 0;
const bytes = obj => Buffer.byteLength(JSON.stringify(obj));

for (let i = 0; i < events; i++) {
  const id = "use_" + i.toString(16).padStart(12, "0");
  const day = days[(i * 7 + Math.floor(i / 19)) % days.length];
  const at = day.day + "T18:00:00.000Z";
  const metric = metrics[(i * 3 + Math.floor(i / 13)) % metrics.length];
  const entry = { metric, at, month: "2026-12", quantity: 1 + i % 11, costMicros: 7 + i % 23 };
  const shard = usageShard(id, metric);
  assert.equal(shard < START_SHARDS, metric === "run_started");
  countReceipt(blocks[shard], entry);
  if (i % 41 === 0 || i % 127 === 0) {
    countReceipt(blocks[shard], entry, -1);
    if (i % 127 === 0) { removed++; continue; }
    changed++;
    entry.metric = metrics[(i + 2) % metrics.length];
    entry.quantity = 2;
    entry.costMicros = 31;
    countReceipt(blocks[usageShard(id, entry.metric)], entry);
  }
  // An independent ledger reads only the final event. It does not use
  // shard IDs, deltas, pricing code or the group lookup in the reducer.
  rawBytes += bytes(entry);
  const kind = entry.metric;
  independent[kind] += entry.quantity;
  if (kind.startsWith("decision_")) cost += entry.costMicros;
  else if (kind === "step_completed") day.steps += entry.quantity;
  else if (kind === "run_started") day.runs += entry.quantity;
  else day.calls += entry.quantity;
}
const total = emptyCounters();
for (const shard of blocks.reverse()) mergeCounters(total, shard);
const result = usageTotals(total);
assert.deepEqual(result, {
  totals: { runs: independent.run_started, steps: independent.step_completed,
    calls: independent.api_call + independent.mcp_call + independent.webhook_received },
  byMetric: independent, daily: days, decisions: {
    fast: independent.decision_fast, deliberate: independent.decision_deliberate, costMicros: cost
  }
});
assert.ok(blocks.every(b => b.daily.length === 31));
const encoded = bytes(total);
const stored = blocks.reduce((n, b) => n + bytes(b), 0);
assert.ok(encoded < 4096 && stored < 196608);
console.log(JSON.stringify({ scope: "Offline counter simulation. Payload bytes exclude database and transport overhead.",
  events, changed, removed, retained: events - removed, days: result.daily.length, totals: result.totals,
  decisions: result.decisions, shards: blocks.length, eventBytes: rawBytes, counterBytes: stored,
  monthlyResponseBytes: encoded, ratio: Math.floor(rawBytes / encoded) }, null, 2));
