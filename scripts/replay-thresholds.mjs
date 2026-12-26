#!/usr/bin/env node
// Synthetic policies, no real traffic or providers. Same random draws across conditions.
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) }, fsCache: false });
const { thresholdStudy, thresholdPlan, thresholdRoutes } = await load.import("../src/domain/cloud/threshold-study.ts");
const { seededUniform } = await load.import("../src/domain/evals/estimators.ts");
const { invoicePlan } = await load.import("../src/app/preview/invoice-fixture.ts");
const { decide } = await load.import("../src/domain/cloud/rule.ts");
const { planOf } = await load.import("../src/domain/cloud/plan.ts");
const plan = planOf(invoicePlan);
const parameters = { seed: 260126, cohorts: 512, cases: 24, futureCases: 256, agentAccuracy: 0.96, threshold: 1300 };
const { seed, cohorts, cases, futureCases, agentAccuracy, threshold } = parameters;
const routes = ["review", "standard"];
const candidates = [900, 1100, 1300, 1500, 1700];
const fixtures = [
  { name: "Stable" },
  { name: "Unknown threshold", values: [900, 1100, 1500, 1700] },
  { name: "Ambiguous", values: [...candidates, 1299] },
  { name: "Rare exceptions", exception: .02 },
  { name: "Frequent exceptions", exception: .10 },
  { name: "Policy change", future: 1500 },
  { name: "Missing field", missing: .08 }
];

function run({ name, exception = 0, values = candidates, future = threshold, missing = 0 }) {
  const actions = { invalid: 0, keep: 0, check: 0, proposal: 0 };
  let correct = 0, original = 0, halted = 0, worse = 0, gains = 0, losses = 0;
  const thresholds = { field: "amount", op: "gte", values };
  const info = { id: "synthetic", output: "threshold", grader: "route", repetitions: 1, cases, trials: cases, thresholds };
  const label = (amount, boundary, draw) => routes[Number((amount >= boundary) === (draw() < exception))];
  for (let i = 0; i < cohorts; i++) {
    const draw = seededUniform(seed + i);
    const seen = new Map();
    const rows = Array.from({ length: cases }, (_, slot) => {
      // Cover each hundred-dollar band on both sides of the original policy.
      const amount = (slot + 1) * 100 + Math.floor(draw() * 100);
      const expected = label(amount, threshold, draw);
      const pass = draw() < agentAccuracy;
      seen.set(slot, { slot, pass, route: pass ? expected : routes.find((r) => r !== expected),
        state: "completed", closed: true, decision: { spent: 900 } });
      return { input: JSON.stringify({ amount }), expected };
    });
    let order;
    try { order = thresholdRoutes({ ...info, cases: rows }, plan); }
    catch (err) {
      assert.match(err.message, /at least three examples/);
      actions.invalid++;
      continue;
    }
    const result = thresholdStudy(info, { info, cases: rows, thresholdRoutes: order }, seen);
    actions[result.state]++;
    if (!result.origin) continue;
    const [task] = thresholdPlan(plan, result.origin).tasks;
    let difference = 0;
    for (let row = 0; row < futureCases; row++) {
      const amount = 100 + Math.floor(draw() * 2400);
      const expected = label(amount, future, draw);
      // The agent receives context about exceptions, missing fields and the current policy.
      const pass = draw() < agentAccuracy;
      const outcome = decide(task.rule, JSON.stringify(draw() < missing ? {} : { amount }));
      if (outcome.error) halted++;
      const right = !outcome.error && routes[Number(!outcome.matches)] === expected;
      correct += Number(right);
      original += Number(pass);
      gains += Number(right && !pass);
      losses += Number(!right && pass);
      difference += Number(right) - Number(pass);
    }
    if (difference < 0) worse++;
  }
  assert.equal(Object.values(actions).reduce((a, b) => a + b), cohorts);
  assert.equal(correct - original, gains - losses);
  const n = actions.proposal * futureCases;
  const fraction = (x) => n ? Number((x / n).toFixed(5)) : null;
  if (name === "Stable") {
    assert.equal(actions.proposal, cohorts);
    assert.equal(correct, n);
  }
  if (name === "Unknown threshold") assert.equal(n, 0);
  if (name === "Policy change") assert.ok(worse > cohorts / 2);
  return { name, actions, worse, futureOnProposals: { n, correct, original, gains, losses, halted,
    agent: fraction(original), rule: fraction(correct), change: fraction(correct - original) } };
}
console.log(JSON.stringify({ synthetic: true, parameters, candidates, fixtures, results: fixtures.map(run) }, null, 2));
