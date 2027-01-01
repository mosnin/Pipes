// Run from the repository root with a trusted build of the Systems Pro
// simulator. See docs/product/reporting-delay.md for the pinned revision.
// No requests, private sources, worker credentials or hosted models.
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { accessSync, constants, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const load = createJiti(import.meta.url, { alias: { "@": resolve("src") } });
const { tableFor, boundsPacket } = load("@/domain/studio/schedules/reporting/model");
const { solve, boundsWitness } = load("@/domain/studio/schedules/reporting/solve");
const { reportingStudy, reportingBundle } = load("@/domain/studio/schedules/reporting/study");
const { reportingBook } = load("@/domain/studio/schedules/reporting/component");
const { reportingProof } = load("@/domain/studio/schedules/reporting/proof");
const { assemble } = load("@/domain/studio/assemble");
const { example } = load("@/domain/studio/examples");
const { study } = load("@/domain/studio/study");
const { dispatch } = load("@/domain/studio/schedules/dispatch");
const { startingOrders } = load("@/domain/studio/schedules/seed");
const { decide } = load("@/domain/studio/schedules/authority");

const pin = "4eb3c2e36cce139c995b851d9d2020fdd409e7e3";
const root = process.env.SYSTEMS_PRO_BIN;
assert.ok(root, "Set SYSTEMS_PRO_BIN to the directory containing systems and replay.");
const systems = resolve(root, "systems"), replay = resolve(root, "replay");
for (const exe of [systems, replay]) accessSync(exe, constants.X_OK);
const lean = process.env.LEAN;
if (lean) accessSync(lean, constants.X_OK);
const env = { LANG: "C.UTF-8", PATH: process.env.PATH, LEAN_NUM_THREADS: "1" };
const range = n => Array.from({ length: n }, (_, i) => i);
const count = { cases: 0, optimal: 0, empty_domain: 0, observation_conflict: 0, resource_limit: 0,
  regret: 0, oracle: 0, baseline: 0, worlds: 0, paths: 0, decisions: 0, optimalWitnesses: 0,
  changedWitnessesRejected: 0, stoppedSearches: 0, proofs: 0, falseClaimsRejected: 0, systems: 0 };
let seed = 325191;
function int(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor(seed * n / 4294967296);
}

function run(file, args, input, status = 0) {
  const child = spawnSync(file, args, { env, input, encoding: "utf8", timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
  if (child.error) throw child.error;
  assert.equal(child.status, status, (child.stderr + child.stdout).slice(0, 600));
  return child.stdout;
}

// Independent oracle. Take one successful order per complete outside
// assignment. Compare every pair of selected orders directly. A discrepancy
// at a controlled slot requires a distinguishing past report by that slot.
// No solver data structures, normalized words or prefix intersections.
function brute(game, control, terms) {
  const start = game.fixed.length, free = game.slots - start;
  const owns = range(free).map(k => control.includes(k + start + 1));
  const histories = new Map();
  for (const [index, verdict] of game.outcomes.entries()) {
    let radix = index;
    const suffix = range(free).map(() => {
      const lane = radix % game.width;
      radix = Math.trunc(radix / game.width);
      return lane;
    });
    const outside = suffix.filter((_, i) => !owns[i]).join("");
    if (!histories.has(outside)) histories.set(outside, []);
    if (verdict !== "pass") continue;
    const order = game.fixed.concat(suffix);
    let cost = 0, load = 0, changes = 0;
    for (const [i, lane] of order.entries()) {
      cost += terms.prices?.[lane] ?? 1;
      load += terms.capacity?.loads[lane] ?? 0;
      if (i && lane !== order[i - 1]) {
        changes++;
        cost += terms.change ?? 0;
        load += terms.capacity?.change ?? 0;
      }
    }
    if (cost > (terms.budget ?? Infinity) || load > (terms.capacity?.limit ?? Infinity)
      || changes > (terms.changes ?? Infinity)) continue;
    histories.get(outside).push({ suffix, cost });
  }
  const domains = [...histories.values()].sort((a, b) => a.length - b.length);
  if (!domains[0].length) return { cost: null, perfect: null };
  const perfect = Math.max(...domains.map(d => Math.min(...d.map(p => p.cost))));
  const selected = [];
  let cheapest = Infinity;
  function compatible(a, b) {
    const first = owns.findIndex((own, i) => !own && a[i] !== b[i]);
    return owns.every((own, i) => !own || a[i] === b[i] || (first >= 0 && first + (terms.delay ?? 0) < i));
  }
  function visit(i, price) {
    if (price >= cheapest || cheapest === perfect) return;
    if (i === domains.length) { cheapest = price; return; }
    for (const { suffix, cost } of domains[i]) {
      if (selected.some(previous => !compatible(suffix, previous))) continue;
      selected.push(suffix);
      visit(i + 1, Math.max(price, cost));
      selected.pop();
    }
  }
  visit(0, 0);
  return { cost: cheapest === Infinity ? null : cheapest, perfect };
}

const batch = [];
function flush() {
  if (!batch.length) return;
  const input = batch.map(({ packet }) => JSON.stringify({ action: "bounds", input: packet })).join("\n") + "\n";
  const lines = run(replay, [], input).trim().split("\n");
  assert.equal(lines.length, batch.length);
  for (const [i, { packet, result }] of batch.entries()) {
    const answer = JSON.parse(lines[i]);
    assert.equal(answer.status, "hold");
    assert.equal(answer.externalActionAuthorized, false);
    assert.equal(answer.scope, "supplied_success_paths");
    assert.equal(answer.reason, result.reason);
    assert.equal(answer.worstCost, result.cost);
    assert.equal(answer.perfectLowerBound, result.perfect);
    assert.equal(answer.solution, result.cost === null ? "infeasible" : "optimal");
    if (result.cost === null) {
      assert.equal(answer.policy, null);
      continue;
    }
    // Tie breaking may differ. Check both policies against all complete
    // histories, including histories where reports arrive after the horizon.
    for (const witness of [answer, boundsWitness(result)]) {
      const decisions = new Map(witness.policy.map(r => [r.seen.join(""), r.action]));
      assert.equal(decisions.size, witness.policy.length);
      const used = new Set();
      const costs = packet.worlds.map(w => {
        const selected = w.seen.map((_, t) => {
          const seen = w.seen.slice(0, t + 1).join("");
          used.add(seen);
          assert(decisions.has(seen));
          return decisions.get(seen);
        });
        const path = w.paths.find(p => p.actions.join("") === selected.join(""));
        assert(path);
        assert(path.usage.every((v, j) => v <= packet.limits[j]));
        for (const { limit, weights } of packet.coupled)
          assert(weights.reduce((v, weight, j) => v + BigInt(weight) * BigInt(path.usage[j]), 0n) <= BigInt(limit));
        return path.usage[0];
      });
      assert.equal(Math.max(...costs), result.cost);
      assert.equal(used.size, decisions.size);
      count.decisions += decisions.size;
    }
  }
  batch.length = 0;
}

function compare(game, control, terms, oracle = true) {
  const table = tableFor(game, control, terms);
  const result = solve(table);
  const packet = boundsPacket(table);
  count.cases++;
  count[result.cost === null ? result.reason : "optimal"]++;
  if (result.cost > result.perfect) count.regret++;
  count.worlds += table.worlds.length;
  count.paths += table.worlds.reduce((n, w) => n + w.paths.length, 0);
  if (oracle) {
    const gold = brute(game, control, terms);
    assert.deepEqual({ cost: result.cost, perfect: result.perfect }, gold);
    count.oracle++;
  }
  if (!terms.delay && !terms.capacity && terms.budget === undefined && terms.changes === undefined) {
    assert.equal(result.cost !== null, decide(game, control).status === "pass");
    count.baseline++;
  }
  batch.push({ packet, result });
  if (batch.length >= (game.slots === 4 && game.width === 2 ? 1024 : 256)) flush();
}

function enumerate(depth, arity) {
  const size = 2 ** depth;
  const masks = range(size).map(mask => range(depth).filter(i => mask & (1 << i)).map(i => i + 1));
  for (let f = 0; f < arity ** size; f++) {
    if (depth === 4 && f && f % 1024 === 0) console.error("Verified", f, "of", arity ** size, "four-turn tables");
    const outcomes = range(size).map(i => ["fail", "pass", "unknown"][Math.trunc(f / arity ** i) % arity]);
    const game = { width: 2, slots: depth, fixed: [], outcomes };
    for (const control of masks) for (let delay = 0; delay < depth; delay++) {
      const prices = [3, 5];
      compare(game, control, { prices, change: 2, delay });
      if (depth <= 3) compare(game, control, {
        delay, change: 8, prices: [2, 1], budget: 20,
        changes: 2, capacity: { loads: [3, 1], change: 1, limit: 8 }
      });
    }
  }
  flush();
}

function stress(n) {
  for (let trial = 0; trial < n; trial++) {
    const width = int(3) + 2;
    const free = 1 + int(width === 2 ? 6 : 3);
    const fixed = range(int(13 - free)).map(() => int(width));
    const outcomes = range(width ** free).map(() => ["unknown", "fail", "pass", "pass", "pass"][int(5)]);
    const game = { slots: free + fixed.length, width, fixed, outcomes };
    const control = range(free).filter(() => int(2)).map(t => fixed.length + t + 1);
    const unit = trial % 5 === 0 ? 1_000_000 : 7;
    const prices = range(width).map(() => int(unit + 1));
    const change = int(unit + 1);
    const delay = int(free);
    const capacity = { loads: range(width).map(() => int(unit + 1)), change: int(unit + 1), limit: int((2 * game.slots - 1) * unit + 1) };
    const terms = { prices, change, delay, ...(trial % 3 ? { capacity } : {}),
      ...(trial % 4 ? {} : { changes: int(game.slots), budget: int((2 * game.slots - 1) * unit + 1) }) };
    compare(game, control, terms, outcomes.length <= 16 || control.length === 0 || free - control.length <= 1);
  }
  flush();
}

function checkFile(folder, label, d, terms) {
  const report = reportingStudy(d, terms);
  const bundle = reportingBundle(d, report);
  const { packet, witness, summary } = bundle;
  const file = name => join(folder, label + "-" + name);
  const write = (name, value) => { writeFileSync(file(name), JSON.stringify(value)); return file(name); };
  const input = write("packet.json", packet);
  const answer = JSON.parse(run(systems, ["bounds", input], undefined, witness ? 0 : 1));
  assert.equal(answer.worstCost, summary.cost);
  assert.equal(answer.reason, summary.reason);
  assert.equal(answer.perfectLowerBound, summary.perfect);
  assert.equal(answer.status, "hold");
  assert.equal(answer.externalActionAuthorized, false);
  if (witness) {
    const saved = write("witness.json", witness);
    const verified = JSON.parse(run(systems, ["verify-bounds", input, saved]));
    assert.deepEqual(verified, { verified: true, status: "hold", externalActionAuthorized: false });
    count.optimalWitnesses++;
    const model = reportingBook(report);
    assert.equal(model.root, "reporting");
    count.systems++;
    for (const changed of [
      { ...witness, worstCost: witness.worstCost + 1 },
      { ...witness, perfectLowerBound: witness.perfectLowerBound + 1 },
      { ...witness, policy: witness.policy.slice(1) },
      { ...witness, policy: [...witness.policy, witness.policy[0]] },
      { ...witness, policy: [{ ...witness.policy[0], action: "unavailable" }, ...witness.policy.slice(1)] },
      { ...witness, externalActionAuthorized: true }
    ]) {
      run(systems, ["verify-bounds", input, write("changed.json", changed)], undefined, 2);
      count.changedWitnessesRejected++;
    }
    const limited = JSON.parse(run(systems, ["bounds", input, "1"], undefined, 1));
    assert.equal(limited.solution, "exhausted");
    assert.equal(limited.policy, null);
    assert.equal(limited.worstCost, null);
    count.stoppedSearches++;
  }
  if (lean) {
    const source = reportingProof(d.game, report);
    const check = (text, code) => {
      const path = file("proof.lean");
      writeFileSync(path, text);
      const log = run(lean, ["-j1", "-DwarningAsError=true", path], undefined, code);
      if (code) {
        assert.match(log, /decide|type mismatch|false|reduced/i);
        assert.doesNotMatch(log, /heartbeats|out of memory|unknown identifier|unexpected token|timed out/i);
      } else {
        assert.doesNotMatch(log, /sorryAx|native_decide|Lean\.ofReduceBool/);
        assert.match(log, witness ? /Reporting.minimum/ : /Reporting.impossible/);
      }
    };
    check(source, 0);
    count.proofs++;
    if (label === "Fleet") {
      for (const n of [33, 35]) {
        check(source.replace("def optimum := 34", "def optimum := " + n), 1);
        count.falseClaimsRejected++;
      }
      check(source.replace("(rules.lookup history).getD 0", "(rules.lookup history).getD 0 + 1"), 1);
      count.falseClaimsRejected++;
    }
    if (label === "Late") {
      check(source.replace("def delay := 4", "def delay := 0"), 1);
      count.falseClaimsRejected++;
    }
  }
  return { label, controls: d.control, cost: summary.cost, floor: summary.perfect,
    reason: summary.reason, delays: report.delays.map(t => t.cost), best: summary.recommendation?.control ?? null };
}

function examples() {
  const a = assemble(example("bursts")), b = assemble(example("shifts"));
  const fleet = study(a, startingOrders(a)), press = study(b, startingOrders(b));
  const base = dispatch(fleet, "both");
  const prices = { prices: [3, 5], change: 2 };
  const best = reportingStudy(base, prices).summary.recommendation;
  assert.deepEqual(best.control, [1, 4, 5, 6]);
  const folder = mkdtempSync(join(tmpdir(), "fabric1-reporting-"));
  try {
    const results = [
      ["Fleet", base, prices],
      ["Late", base, { ...prices, delay: 4 }],
      ["Last", base, { ...prices, delay: 3 }],
      ["Limit", base, { ...prices, budget: 33 }],
      ["Loads", base, { ...prices, capacity: { loads: [1, 2], change: 1, limit: 18 } }],
      ["Better", dispatch(fleet, "both", { control: best.control }), prices],
      ["All", dispatch(fleet, 1), prices],
      ["Press", dispatch(press, "both"), prices]
    ].map(args => checkFile(folder, ...args));
    assert.deepEqual(results.map(r => r.cost), [34, null, 34, null, 34, 28, 34, 20]);
    return results;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

enumerate(2, 3);
enumerate(3, 2);
stress(8192);
if (process.argv.includes("--all-four")) enumerate(4, 2);
const scenarios = examples();
console.log(JSON.stringify({ version: "fabric1.reporting.review.v1", pro: pin,
  allFour: process.argv.includes("--all-four"), count, scenarios }, null, 2));
