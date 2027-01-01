// @vitest-environment node
import { expect, it } from "vitest";
import { benchmarkResult, prepareBenchmark, validateBenchmark, type BenchmarkSpec, type Observation } from "@/domain/cloud/benchmark";
import { thresholdPlan, thresholdStudy, thresholdTarget } from "@/domain/cloud/threshold-study";
import { planOf } from "@/domain/cloud/plan";
import { decide } from "@/domain/cloud/rule";
import { invoiceCases, invoiceChoice, invoicePlan, invoiceThresholds } from "@/app/preview/invoice-fixture";

const id = "bp_" + "1".repeat(32);
const book = { id: "bench_" + "2".repeat(32), createdAt: 1, source: "agent" as const };
const candidate = { id, plan: planOf(invoicePlan), pins: {}, state: "published" as const, rev: 1, createdAt: 1, createdBy: "editor" };
const input: BenchmarkSpec = {
  name: "Assess thresholds", version: id, output: "threshold", grader: "route", repetitions: 3,
  cases: invoiceCases, thresholds: invoiceThresholds
};
function suite(changes: Partial<BenchmarkSpec> = {}, version = candidate) {
  return prepareBenchmark(validateBenchmark({ ...input, ...changes }), book, version);
}
function trials(s = suite()): Observation[] {
  return Array.from({ length: s.info.trials }, (_, slot) => {
    const row = s.cases[slot % s.info.cases];
    const route = invoiceChoice(row.input);
    return { slot, project: "p" + slot, state: "completed", closed: true, elapsedMs: 120,
      costMicros: 1600, reserved: 0, route, pass: row.expected === route, decision: { spent: 900, tokens: 20 } };
  });
}
function study(changes: Partial<BenchmarkSpec> = {}) {
  const data = suite(changes);
  return benchmarkResult(data.info, trials(data), undefined, data);
}
it("selects the rule without peeking at order or counting repeated passes as new cases", () => {
  const result = study();
  const s = result.threshold!;
  expect(s.state).toBe("proposal");
  expect(s.confirmation).toEqual({ value: 1000, cases: 12, correct: 12, agent: 11, gains: 1, losses: 0 });
  expect(s.interval?.lower).toBeCloseTo(0.7575, 3);
  expect(s.decision).toEqual({ calls: 72, costMicros: 64800, tokens: 1440 });
  expect(s.origin).toMatchObject({ value: 1000, op: "gte", benchmark: book.id, task: "threshold", field: "amount" });
  expect(study({ cases: [...invoiceCases].reverse() }).threshold).toEqual(s);
  expect(result).not.toHaveProperty("voting");
  expect(JSON.stringify(result)).not.toMatch(/"(?:input|expected)":|amount\\":|invoiceExample/);
  const changed = thresholdPlan(candidate.plan, s.origin!);
  expect(changed.tasks.slice(1)).toEqual(candidate.plan.tasks.slice(1));
  expect(changed.policy).toEqual(candidate.plan.policy);
  expect(changed.tasks[0]).toMatchObject({ role: "Fabric1", kind: "rule", costMicros: 0 });
  expect(changed.tasks[0].instructions).toBeUndefined();
  expect(candidate.plan.tasks[0].kind).toBe("agent");
  for (const item of invoiceCases) {
    const actual = decide(changed.tasks[0].rule!, item.input);
    expect(actual).toEqual({ matches: item.expected === "review" });
  }
});

it("withholds a decision until all projects finish and fails closed on skipped evidence or retries", () => {
  const s = suite();
  const rows = trials(s);
  expect(benchmarkResult(s.info, rows.slice(1), undefined, s)).not.toHaveProperty("threshold");
  rows[0].decision = { spent: 900 };
  expect(benchmarkResult(s.info, rows, undefined, s).threshold?.decision?.tokens).toBeNull();
  rows[0].decision = undefined;
  expect(benchmarkResult(s.info, rows, undefined, s).threshold?.state).toBe("ineligible");
  const seen = new Map(trials(s).map((t) => [t.slot, t]));
  seen.delete(67);
  expect(thresholdStudy(s.info, s, seen)?.state).toBe("ineligible");
});

it("keeps the original on ties, missed training cases and held-out noise", () => {
  const tied = study({ thresholds: { ...invoiceThresholds, values: [1000, 975] } }).threshold!;
  expect(tied.state).toBe("keep");
  expect(tied.confirmation).toBeUndefined();
  const miss = study({ thresholds: { ...invoiceThresholds, values: [1400, 1500] } }).threshold!;
  expect(miss.state).toBe("keep");
  const noise = study({ cases: invoiceCases.map((r) => r.input === '{"amount":1050}' ? { ...r, expected: "standard" } : r) }).threshold!;
  expect(noise.state).toBe("check");
  expect(noise.confirmation).toMatchObject({ value: 1000, correct: 11, losses: 1 });
  expect(noise.origin).toBeUndefined();
});

it("rejects underpowered and malformed registrations before anyone can launch", () => {
  const cases = [...invoiceCases];
  expect(() => suite({ cases: cases.slice(0, 15) })).toThrow(/16/);
  expect(() => suite({ cases: cases.map((c) => ({ ...c, expected: "standard" })) })).toThrow(/three/);
  for (const value of ['{"amount":"123"}', '{}', '{"amount":1.2}', '{"amount":1,"amount":123}', '{"amount":1e-1000}'])
    expect(() => suite({ cases: [{ input: value, expected: "review" }, ...cases.slice(1)] })).toThrow(/whole/);
  expect(() => suite({ cases: [{ input: '{"amount":650,"id":"copy"}', expected: "review" }, ...cases.slice(1)] })).toThrow(/distinct/);
  for (const values of [[100, 100], Array.from({ length: 13 }, (_, i) => i), [], [1.2], [Number.MAX_SAFE_INTEGER + 1]])
    expect(() => suite({ thresholds: { ...invoiceThresholds, values } })).toThrow();
  expect(() => suite({ grader: "label" })).toThrow(/route grading/);
  expect(() => suite({ thresholds: { ...invoiceThresholds, field: "constructor" } })).toThrow(/plain/);
});

it("never discards an explanation that another task receives or changes a specialized worker", () => {
  const reads = planOf({ ...invoicePlan, tasks: invoicePlan.tasks.map((v) => ({ ...v, waitOnly: [] })) });
  expect(() => suite({}, { ...candidate, plan: reads })).toThrow(/wait-only/);
  expect(() => thresholdPlan(reads, study().threshold!.origin!)).toThrow(/consumers/);
  for (const change of [{ skills: ["policy-reader"] }, { voteLimit: 3 as const }]) {
    const plan = planOf({ ...invoicePlan, tasks: [{ ...invoicePlan.tasks[0], ...change }, ...invoicePlan.tasks.slice(1)] });
    expect(thresholdTarget(plan, "threshold")).toBeUndefined();
  }
});

it("uses the declared direction and nested paths, including reversed comparisons", () => {
  for (const [op, value] of [["lt", -999], ["lte", -1000], ["gt", 999], ["gte", 1000]] as const) {
    const cases = invoiceCases.map((c) => ({ ...c, input: JSON.stringify({ data: [{ value: JSON.parse(c.input).amount * (op.startsWith("l") ? -1 : 1) }] }) }));
    const result = study({ cases, thresholds: { op, field: "data.0.value", values: [value] } });
    expect(result.threshold?.origin).toMatchObject({ value, op });
  }
});
