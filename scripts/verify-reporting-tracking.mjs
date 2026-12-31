// Compare the browser's private numeric export with the local reader.
// Install connectors/mlflow/requirements.txt in the chosen Python first.
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const py = process.env.MLFLOW_PYTHON || "python3";
const load = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { assignment } = load("@/domain/studio/schedules/dispatch");
const { reportingStudy } = load("@/domain/studio/schedules/reporting/study");
const { reportingMetrics } = load("@/domain/studio/schedules/reporting/metrics");
const stats = { cases: 0, covered: 0, noOrders: 0, limits: 0, conflict: 0, unresolved: 0,
  histories: 0, comparisons: 0, retained: 0, recommended: 0, bytes: 0, largest: 0 };

const range = n => Array.from({ length: n }, (_, i) => i);
let seed = 1304647;
function draw(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(seed * n / 4294967296);
}
const lines = [];
function check(game, control, outside, terms) {
  const d = { ...assignment(game, { control, outside }), game, verified: false, exposure: 0,
    paired: false, ids: [0, 1], streams: range(game.width).map(i => "Private " + i) };
  const r = reportingStudy(d, terms);
  const text = JSON.stringify(reportingMetrics(d, r));
  assert(!text.includes("Private"));
  assert(text.length <= 32768);
  lines.push(text);
  stats.cases++;
  stats.bytes += text.length;
  stats.largest = Math.max(stats.largest, text.length);
  stats.histories += r.rows.length;
  stats.retained += r.frontier.length;
  stats.comparisons += r.options.length * r.delays.length;
  if (r.summary.recommendation) stats.recommended++;
  if (r.summary.status === "unresolved") stats.unresolved++;
  stats[({ guaranteed: "covered", observation_conflict: "conflict", resource_limit: "limits", empty_domain: "noOrders" })[r.summary.reason]]++;
}

for (let i = 0; i < 81; i++) {
  const outcomes = range(4).map(k => ["fail", "pass", "unknown"][Math.floor(i / 3 ** k) % 3]);
  const game = { width: 2, fixed: [], slots: 2, outcomes };
  for (let mask = 0; mask < 4; mask++) {
    const control = [1, 2].filter(t => mask & (1 << (t - 1)));
    for (let delay = 0; delay < 2; delay++) {
      check(game, control, [], { delay, prices: [3, 5], change: 2 });
      check(game, control, [], { delay, prices: [0, 2], budget: 0, changes: 0 });
    }
  }
}

for (let n = 0; n < 2048; n++) {
  const width = 2 + draw(3), free = 1 + draw(width === 2 ? 6 : 3);
  const fixed = range(draw(13 - free)).map(() => draw(width));
  const slots = fixed.length + free;
  const turns = range(free).map(i => fixed.length + 1 + i);
  const control = turns.filter(() => draw(2));
  const reserved = turns.filter(t => !control.includes(t) && draw(2));
  const outcomes = range(width ** free).map(() => ["pass", "pass", "unknown", "fail"][draw(4)]);
  const game = { fixed, slots, width, outcomes };
  const cap = n % 4 ? 10 : 1_000_000;
  const price = () => draw(cap + 1);
  const limit = () => draw(cap * (2 * slots - 1) + 1);
  check(game, control, reserved, {
    delay: n % 8 ? draw(free) : draw(13), prices: range(width).map(price), change: price(),
    ...(n % 3 ? {} : { changes: draw(slots), budget: limit() }),
    ...(n % 2 ? {} : { capacity: { loads: range(width).map(price), change: price(), limit: limit() } })
  });
}

const code = `
import json
import sys
from import_reporting import analyze, unique
comparisons = 0
for i, line in enumerate(sys.stdin):
    try:
        study, digest = analyze(json.loads(line, object_pairs_hook=unique))
        comparisons += study.report["comparisons"]
    except Exception as exc:
        raise RuntimeError(f"Ledger {i} disagreed.") from exc
print(comparisons)
`;
const result = spawnSync(py, ["-B", "-c", code], {
  cwd: resolve("connectors/mlflow"),
  input: lines.join("\n") + "\n", encoding: "utf8", timeout: 900000, maxBuffer: 4096,
  env: { PATH: process.env.PATH, LANG: "C.UTF-8" }
});
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr);
assert.equal(Number(result.stdout.trim()), stats.comparisons);
console.log(JSON.stringify({ schema: "fabric1.reporting-tracking-review.v1", ...stats }, null, 2));
