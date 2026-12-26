#!/usr/bin/env node
// Synthetic sensitivity study. No model calls, user records or external credentials.
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const load = createJiti(import.meta.url, { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) }, fsCache: false });
const { voteStudy } = await load.import("../src/domain/cloud/vote-study.ts");
const { tally } = await load.import("../src/domain/cloud/majority.ts");
const { seededUniform } = await load.import("../src/domain/evals/estimators.ts");
const parameters = { seed: 20261226, cohorts: 512, cases: 24, repeats: 5, futureCases: 256 };
const fixtures = [
  { name: "Independent", accuracy: .70, shared: 0 },
  { name: "Shared mistakes", accuracy: .70, shared: .75 },
  { name: "Identical answers", accuracy: .70, shared: 1 },
  { name: "High initial accuracy", accuracy: .95, shared: 0 },
  { name: "Changed inputs", accuracy: .80, shared: 0, future: .35, oneAlternative: true }
];
const { seed, cohorts, cases, repeats, futureCases } = parameters;
const info = { id: "synthetic", grader: "route", repetitions: repeats, output: "pick", cases };
const slots = Array.from({ length: cases * repeats }, (_, slot) => ({
  slot, index: slot % cases, baseline: false, repetition: 1 + Math.floor(slot / cases)
}));
const fraction = (n, d) => d ? Number((n / d).toFixed(5)) : null;

function simulate(fixture) {
  const { accuracy, shared, future = accuracy, oneAlternative = false } = fixture;
  function sample(draw, strength) {
    // Fixed number of draws in every condition. A common shock couples a whole
    // case, never the independent selection, confirmation and future case sets.
    const identical = draw() < shared;
    const panel = Array.from({ length: repeats }, () => {
      const correct = draw() < strength;
      const error = draw() < .5 || oneAlternative ? "A" : "B";
      return correct ? "correct" : error;
    });
    if (identical) panel.fill(panel[0]);
    return panel;
  }
  const actions = { keep: 0, check: 0, three: 0, five: 0 };
  let correct = 0, original = 0, calls = 0, splits = 0, losses = 0, gains = 0, worse = 0;
  for (let i = 0; i < cohorts; i++) {
    const draw = seededUniform(seed + i);
    const originalData = Array.from({ length: cases }, () => sample(draw, accuracy));
    const seen = new Map(slots.map(({ index, slot, repetition }) => {
      const route = originalData[index][repetition - 1];
      return [slot, { route, state: "completed", pass: route === "correct", decision: { spent: 1 } }];
    }));
    const study = voteStudy(info, slots, seen);
    if (!study.origin) {
      assert.ok(study.state === "keep" || study.state === "check");
      actions[study.state]++;
      continue;
    }
    const limit = study.origin.limit;
    actions[limit === 3 ? "three" : "five"]++;
    const futureDraw = seededUniform(seed + 1000000 + i);
    let change = 0;
    for (let j = 0; j < futureCases; j++) {
      const answers = sample(futureDraw, future);
      const baseline = answers[0] === "correct";
      const votes = [];
      for (const route of answers.slice(0, limit)) {
        votes.push(route);
        if (tally(votes, limit).state !== "pending") break;
      }
      const result = tally(votes, limit);
      assert.notEqual(result.state, "pending");
      const right = result.route === "correct";
      original += Number(baseline);
      correct += Number(right);
      calls += votes.length;
      splits += Number(result.state === "split");
      gains += Number(right && !baseline);
      losses += Number(!right && baseline);
      change += Number(right) - Number(baseline);
    }
    if (change < 0) worse++;
  }
  const proposed = actions.three + actions.five;
  const n = proposed * futureCases;
  assert.equal(proposed + actions.keep + actions.check, cohorts);
  assert.equal(correct - original, gains - losses);
  assert.ok(calls <= n * repeats && calls >= n * 2);
  if (shared === 1) assert.equal(proposed, 0);
  return { ...fixture, actions, proposed, worse, futureOnProposals: {
    n, original, correct, gains, losses, splits, calls, firstAccuracy: fraction(original, n),
    panelAccuracy: fraction(correct, n), change: fraction(correct - original, n), callsPerCase: fraction(calls, n)
  } };
}
console.log(JSON.stringify({ synthetic: true, parameters, results: fixtures.map(simulate) }, null, 2));
