import { z } from "zod";
import { wilson } from "@/domain/evals/estimators";
import type { Benchmark, BenchmarkInfo, BenchmarkSpec, Observation } from "./benchmark";
import { inputsFor, invalid, planOf, type Plan } from "./plan";
import { compare, readField, ruleIssue, ruleSchema } from "./rule";

export const thresholdSchema = z.strictObject({
  field: ruleSchema.shape.field.unwrap().min(1),
  op: z.enum(["gte", "gt", "lte", "lt"]),
  values: z.array(z.number().int()).min(1).max(12)
});
export type Thresholds = z.infer<typeof thresholdSchema>;
export type ThresholdOrigin = Omit<Thresholds, "values"> & {
  value: number; benchmark: string; task: string; method: "field-threshold.v1";
};
type Routes = [string, string];

export function thresholdTarget(plan: Plan, output: string) {
  const task = plan.tasks.find((t) => t.id === output);
  if (task?.kind !== "agent" || task.needs.length || task.skills.length ||
    task.measurement || task.effect !== "read" || task.routes?.length !== 2 || task.voteLimit) return;
  // Removing the agent also removes its explanation. No other task may read it.
  if (plan.tasks.some((t) => inputsFor(t).includes(output))) return;
  return task;
}

export function thresholdPlan(plan: Plan, origin: ThresholdOrigin) {
  const task = thresholdTarget(plan, origin.task);
  if (!task) invalid("The decision needs two routes and no consumers of its answer.");
  const { field, op, value } = origin;
  return planOf({ ...plan, tasks: plan.tasks.map((t) => t.id !== task.id ? t : {
    id: t.id, title: t.title, routes: t.routes, kind: "rule", rule: { field, op, value }
  }) });
}

function condition({ field, op }: Thresholds, value: number) { return { field, op, value }; }
export function thresholdInput(spec: Thresholds, input: string) {
  const read = readField(condition(spec, 0), input);
  return "value" in read && typeof read.value === "number" ? read.value : undefined;
}
function ordered(cases: Benchmark["cases"], spec: Thresholds) {
  const rows = cases.map(({ input, expected }, index) => {
    const value = thresholdInput(spec, input);
    if (value === undefined) invalid("Case " + (index + 1) + " needs a whole number at the selected field in valid JSON.");
    return { value, expected, index };
  });
  if (new Set(rows.map((r) => r.value)).size !== cases.length) invalid("Use distinct field values for every case. Use repetitions to test the same value again.");
  return rows.sort((a, b) => a.value - b.value);
}

/** Freeze the direction, candidates and branch order before dispatch. Do not
 * infer a candidate threshold from a private input or export example values. */
export function thresholdRoutes(spec: BenchmarkSpec, plan: Plan): Routes | undefined {
  const t = spec.thresholds;
  if (!t) return;
  if (spec.grader !== "route" || spec.baseline) invalid("Use a single candidate and route grading to test a field rule.");
  if (spec.cases.length < 16) invalid("Use at least 16 distinct cases to test a field rule.");
  if (new Set(t.values).size !== t.values.length) invalid("Remove repeated thresholds.");
  const issue = ruleIssue(condition(t, 0));
  if (issue) invalid(issue);
  const routes = thresholdTarget(plan, spec.output)?.routes;
  if (!routes) invalid("Select a single-call entry agent with two routes and no skills. Use wait-only dependencies for consumers of the decision.");
  const rows = ordered(spec.cases, t);
  for (const route of routes) for (const half of [0, 1]) {
    if (rows.filter((row, i) => i % 2 === half && row.expected === route).length < 3)
      invalid("Sort by field value. Include at least three examples of each route in both the odd and even positions.");
  }
  return [routes[0], routes[1]];
}

type Score = {
  value: number; cases: number; correct: number; agent: number; gains: number; losses: number;
};
export type ThresholdStudy = {
  state: "ineligible" | "keep" | "check" | "proposal";
  reason: string;
  routes: Routes;
  fit?: Score[];
  confirmation?: Score;
  interval?: ReturnType<typeof wilson>;
  decision?: { calls: number; costMicros: number; tokens: number | null };
  origin?: ThresholdOrigin;
};

export function thresholdStudy(info: BenchmarkInfo, suite: Benchmark | undefined,
  seen: Map<number, Observation>): ThresholdStudy | undefined {
  const t = info.thresholds, routes = suite?.thresholdRoutes;
  if (!t || !suite || !routes || suite.info.id !== info.id || info.baseline || info.grader !== "route") return;
  const passed = Array<number>(info.cases).fill(0);
  let costMicros = 0, tokens = 0, metered = true;
  for (let slot = 0; slot < info.trials; slot++) {
    const row = seen.get(slot);
    if (!row?.decision || row.state !== "completed" || !row.route || !routes.includes(row.route) || row.pass === undefined) {
      return { state: "ineligible", routes, reason: "Finish every project with one decision, no retry on that step and a cost record." };
    }
    if (row.pass) passed[slot % info.cases]++;
    costMicros += row.decision.spent;
    if (row.decision.tokens === undefined) metered = false;
    else tokens += row.decision.tokens;
  }
  const rows = ordered(suite.cases, t);
  const selection = rows.filter((_, i) => i % 2 === 0);
  function score(value: number, group: typeof rows): Score {
    let correct = 0, agent = 0, gains = 0, losses = 0;
    for (const row of group) {
      const decision = compare(condition(t!, value), row.value);
      if ("error" in decision) invalid("Invalid comparison.");
      const pass = routes![decision.matches ? 0 : 1] === row.expected;
      const consistent = passed[row.index] === info.repetitions;
      if (pass) correct++;
      if (consistent) agent++;
      if (pass && !consistent) gains++;
      if (!pass && consistent) losses++;
    }
    return { value, cases: group.length, correct, agent, gains, losses };
  }
  const fit = t.values.map((v) => score(v, selection));
  const winners = fit.filter((s) => s.correct === s.cases);
  if (!winners.length) return { state: "keep", routes, fit, reason: "Every proposed rule missed a selection case. Keep the agent." };
  if (winners.length > 1) return { state: "keep", routes, fit, reason: "Several rules fit equally well. Collect cases near the boundary before changing the agent." };

  // Exactly one frozen rule reaches confirmation. Never pick a fallback on this evidence.
  const value = winners[0].value;
  const confirmation = score(value, rows.filter((_, i) => i % 2 === 1));
  const interval = wilson(confirmation.correct, confirmation.cases);
  const result = { routes, fit, confirmation, interval };
  if (confirmation.correct !== confirmation.cases)
    return { ...result, state: "check", reason: "The selected rule missed a held-out case. Keep the agent." };
  return { ...result, state: "proposal", reason: "One rule matched every expected route in both groups. Review the input contract and test on fresh cases.",
    decision: { calls: info.trials, costMicros, tokens: metered ? tokens : null },
    origin: { benchmark: info.id, task: info.output, method: "field-threshold.v1", field: t.field, op: t.op, value } };
}
