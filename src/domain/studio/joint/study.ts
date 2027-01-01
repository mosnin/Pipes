import type { Assembly } from "../assemble";
import { fail } from "../format";
import { decimal, zero, type Q } from "../invariance/fraction";
import { compileJoint, type Pins, type Problem } from "./model";
import { Budget, dot, oracle, slack, type Answer } from "./simplex";
import { project } from "./project";

export type Pair = readonly [string, string];
export function inspect(problem: Problem, values: Q[]) {
  if (values.length !== problem.axes.length) fail("Supply one value per control.");
  const margins = problem.rows.map(r => slack(r, values));
  const failures = margins.flatMap((v, i) => v.n < 0n ? [i] : []);
  const binding = margins.flatMap((v, i) => v.n ? [] : [i]);
  return { values, cost: dot(problem.costs, values), failures, binding, margins };
}
export type Evaluation = ReturnType<typeof inspect>;

export function study(a: Assembly, design?: unknown, pins: Pins = {}) {
  const problem = compileJoint(a, design, pins);
  const { rows, costs, original } = problem;
  const start = inspect(problem, original);
  const work = new Budget();
  const answer: Answer = oracle(rows, costs.length, work)(costs);
  const best = answer.status === "optimal" ? inspect(problem, answer.x) : undefined;
  return { problem, start, answer, best, work, external_action_authorized: false as const };
}
export type Study = ReturnType<typeof study>;

// With all other supporting rows retained, this row's left side has a
// certified lower bound b + gap / weight. This is necessary for a one-row
// repair, never a guarantee that changing a requirement is sufficient.
export function separation(s: Study, row: number) {
  const { answer, problem: p } = s;
  if (answer.status !== "infeasible") return;
  const weight = answer.dual.find(t => t.row === row)?.multiplier;
  if (!weight) return;
  const shortfall = answer.gap.over(weight);
  const selected = p.rows[row];
  const minimum = selected.b.plus(shortfall);
  const indices = selected.a.flatMap((v, i) => v.n ? [i] : []);
  if (indices.length !== 1) return { shortfall, minimum };
  const i = indices[0], k = selected.a[i];
  return {
    shortfall, minimum, single: {
      path: p.axes[i].path, direction: k.n > 0n ? "upper" : "lower",
      required: selected.b.over(k), opposing: minimum.over(k)
    }
  };
}


export function projection(study: Study, pair: Pair) {
  const { rows, axes } = study.problem;
  const [i, j] = pair.map(k => axes.findIndex(q => q.path === k));
  if (!study.best) fail("The limits conflict. Check the conflicting requirements before projecting.");
  const work = new Budget();
  return { ...project(oracle(rows, axes.length, work), axes.length, i, j), work };
}

// Only offer finite, exactly rechecked decimal commands. For recurring
// fractions, first try a short decimal then the full round-trip precision.
// An exact optimum can be valid without any decimal representation.
export function commands(study: Study, values = study.best?.values) {
  if (!values) return;
  const { problem } = study;
  for (const digits of [12, 15, 17]) {
    const proposed = values.map(q => Number(q.approx().toPrecision(digits)));
    if (!proposed.every(Number.isFinite)) continue;
    const result = inspect(problem, proposed.map(decimal));
    if (result.failures.length) continue;
    const settings = Object.fromEntries(problem.axes.map((q, i) => [q.path, proposed[i]]));
    const extra = result.cost.minus(study.best?.cost ?? zero);
    return { result, extra, settings };
  }
}
