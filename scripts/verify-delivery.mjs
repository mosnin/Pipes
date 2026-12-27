// Run locally with Node and Python 3.11+ and a reviewed Agent Core Pro checkout.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { createJiti } from "jiti";

const get = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { compareDeliveries } = get("@/domain/evals/delivery");
const seed = 421208;
const agent = resolve(process.env.AGENT_CORE_PRO || "../agent-core-pro");
const revision = "89032f3b99e2bc22b1795d90995b0d96d647a344";
const git = (...args) => spawnSync("git", ["-C", agent, ...args], { encoding: "utf8" }).stdout.trim();
assert.equal(git("rev-parse", "HEAD"), revision);
assert.equal(git("status", "--porcelain", "--", "agent_core"), "");
let state = seed;
const draw = (n) => Math.floor(((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32) * n);
const outcomes = ["delivered", "corrected", "failed", "canceled", "open"];

const cases = Array.from({ length: 4096 }, (_, k) => {
  const size = 5 + draw(96);
  const groups = 1 + draw(5);
  const threshold = Array.from({ length: groups }, () => 10 + draw(80));
  function populate(later) {
    return Array.from({ length: size }, (_, i) => {
      const pick = draw(groups);
      const g = later && k % 7 === 0 ? pick + 1 : pick;
      const outcome = k % 3 === 0 && draw(8) === 0 ? "open" :
        draw(100) < threshold[pick] ? "delivered" : outcomes[1 + draw(3)];
      return { id: String(i), group: String(g), outcome, costMicros: draw(50_000) };
    });
  }
  const before = populate(false), after = populate(true);
  const r = compareDeliveries(before, after);
  const packet = (rows, result) => ({
    rows: rows.map(({ group, outcome, costMicros }) => [group, outcome, costMicros]),
    result: [result.delivered, result.corrected, result.failed, result.canceled, result.open, result.costMicros]
  });
  return { earlier: packet(before, r.before), later: packet(after, r.after), ...r.comparison };
});
const child = spawnSync("python3", ["-B", "scripts/delivery-oracle.py", agent], {
  encoding: "utf8", input: JSON.stringify(cases), maxBuffer: 32 * 1024 ** 2
});
if (child.status !== 0) throw Error(child.stderr);
const check = JSON.parse(child.stdout);
assert.equal(check.windows, 8192);
console.log(JSON.stringify({ format: "fabric1.delivery-windows.v1", seed, revision, comparisons: cases.length, ...check }, null, 2));
