import { assemble, type Assembly } from "../assemble";
import { sameContent } from "../composition";
import { evaluate, type Result } from "../evaluate";
import { BOUNDS, fail } from "../format";
import { duration, rate, type Scale, timeScale, type ScaleInput } from "./scale";
import { translate } from "./translate";

export const tolerance = 1e-8;
export type Comparison = {
  caseId: string; rows: number; ticks: number; checks: number; passed: number;
  values: number; events: number; highest: number; at: string; step: number;
};

function trace(run: Result) {
  const events = run.events;
  if (!events) return null;
  return {
    id: events.id, final: events.final, missed: events.missed, active: events.active,
    attempts: events.attempts.map(e => [e.command, e.event, e.step, e.result]),
    violations: events.violations.map(e => [e.step, e.rule, e.attempt])
  };
}

function compare(input: Assembly, s: Scale, a: Result, b: Result, caseId: string): Comparison {
  const { run: before } = a, { run: after } = b;
  const row: Comparison = {
    caseId, rows: Object.keys(before.series).length, ticks: before.times.length,
    checks: a.tested, passed: a.passed, values: 0, events: a.events?.attempts.length ?? 0,
    highest: 0, at: "", step: 0
  };
  function check(x: number, y: number, name: string, step: number) {
    const delta = Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
    if (!(delta <= tolerance)) fail("Clock replay differs in " + caseId + " at " + name + ", sample " + step + ".");
    ++row.values;
    if (delta > row.highest) Object.assign(row, { highest: delta, at: name, step });
  }
  // Normalize the new values back into the author's units for the
  // comparison. This keeps absolute error near zero in those same units.
  function series(x: number[], y: number[], name: string, back?: (v: number) => number) {
    if (!y || x.length !== y.length) fail("Clock conversion changed the sample count for " + name + ".");
    for (let i = 0; i < x.length; i++) check(x[i], back ? back(y[i]) : y[i], name, i);
  }
  const backTime = (v: number) => rate(s, v);
  const backRate = (v: number) => duration(s, v);
  series(before.times, after.times, "time", backTime);
  for (const [path, xs] of Object.entries(before.series)) series(xs, after.series[path], path);
  series(before.boundary, after.boundary, "boundary", backRate);
  series(before.transit, after.transit, "in transit");
  const material = new Set(input.wires.filter(w => w.delay && w.kind === "material").map(w => w.id));
  for (const [edge, xs] of Object.entries(before.delayed))
    series(xs, after.delayed[edge], edge, material.has(edge) ? backRate : undefined);
  for (const [i, x] of a.readings.entries()) {
    const y = b.readings[i];
    if (!y || x.variable !== y.variable || x.pass !== y.pass)
      fail("The result of " + x.name + " changed on the target clock.");
    check(x.value, x.reading === "integral" ? backTime(y.value) : y.value, x.variable, i);
  }
  const verdicts = (r: Result) => r.timing?.map(t => [
    t.path, t.status, t.activated, t.failures, t.unanswered, t.inactive, t.counts
  ]) ?? [];
  if (a.readings.length !== b.readings.length || !sameContent(verdicts(a), verdicts(b)) ||
      !sameContent(trace(a), trace(b)) || !sameContent(a.demands, b.demands) ||
      !sameContent(a.negatives.map(v => v.path), b.negatives.map(v => v.path)))
    fail("A timing, event, capacity or stock decision changed on the target clock.");
  return row;
}

export function convert(input: Assembly, options: ScaleInput) {
  const scale = timeScale(input.book.time.unit, options);
  const { target, changes } = translate(input, scale);
  const pairs = [{ a: input, b: target, name: "Baseline" }];
  for (const [i, v] of (input.book.family?.variants ?? []).entries()) {
    pairs.push({ a: assemble(v.model), b: assemble(target.book.family!.variants[i].model), name: "Option " + v.id });
  }
  const work = pairs.reduce((sum, { a, b }) => sum + (a.work + b.work) * (1 + (a.book.scenarios?.length ?? 0)), 0);
  if (work > BOUNDS.studyWork) fail("Shorten the study or extract one component. The paired clock checks exceed the sample budget.");
  const comparisons: Comparison[] = [];
  for (const { a, b, name } of pairs) {
    for (const exercise of [undefined, ...(a.book.scenarios ?? []).map(test => test.id)]) {
      const original = evaluate(a, {}, false, false, exercise);
      const moved = evaluate(b, {}, false, false, exercise);
      comparisons.push(compare(a, scale, original, moved, exercise ? "Scenario " + exercise : name));
    }
  }
  const summary = {
    scale, before: input.book.time, after: target.book.time,
    systems: input.scopes.size, definitions: input.book.definitions.length, options: pairs.length - 1,
    scenarios: input.book.scenarios?.length ?? 0, work, tolerance, cases: comparisons.length,
    values: comparisons.reduce((n, v) => n + v.values, 0),
    highest: Math.max(...comparisons.map(v => v.highest)), rates: changes.flows.length
  };
  return { summary, target, changes, comparisons };
}

export type Converted = ReturnType<typeof convert>;
