import { z } from "zod";
import {agreementSchema,agreementStudy,familySchema,labelId,normalizeFamily,validateFamilies} from "./agreement";
import type { Hierarchy } from "./hierarchy";
import { cutoffStudy, freezeCutoffs, type CutoffContract } from "./cutoff-study";
import { feedbackExit } from "./feedback";
import { roundResults, scoreFeedback, type FeedbackGrades } from "./feedback-log";
import { checkedJson } from "./rule";
import { tally } from "./majority";
import { thresholdInput, thresholdSchema, thresholdStudy, thresholdRoutes } from "./threshold-study";
import { voteStudy } from "./vote-study";
import { pathsOf } from "./paths";
import { wilson } from "@/domain/evals/estimators";
import { canonicalJson } from "@/domain/runs/version";
import { attemptsFor, CLOUD_LIMITS, invalid, parse, type Plan } from "./plan";
import { capacity, combineMeters, type Project } from "./runtime";
import type { Version } from "./records";

export const CASE_LIMIT = 64;
export const TRIAL_LIMIT = 120;
export const GRADER = "answer.v1";
export const graders = ["text", "label", "number", "json", "route"] as const;
const version = z.string().regex(/^bp_[0-9a-f]{32}$/);
const task = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/);
export const cutoffSchema = z.array(z.number().int()).min(1).max(12).describe("Other integer review cutoffs to compare on recorded rounds.");
export const benchmarkSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  version, output: task, baseline: version.optional(), baselineOutput: task.optional(),
  agreement: agreementSchema.optional(),
  thresholds: thresholdSchema.optional(),
  cutoffs: cutoffSchema.optional(),
  grader: z.enum(graders), tolerance: z.number().finite().min(0).optional(),
  repetitions: z.number().int().min(1).max(5),
  cases: z.array(z.strictObject({
    input: z.string().trim().min(1).max(CLOUD_LIMITS.inputs),
    family: familySchema.optional(),
    expected: z.string().trim().min(1).max(CLOUD_LIMITS.result)
  })).min(1).max(CASE_LIMIT)
});
export type BenchmarkSpec = z.infer<typeof benchmarkSchema>;
export type BenchmarkInfo = Omit<BenchmarkSpec, "cases"> & {
  id: string; createdAt: number; source: "user" | "agent"; cases: number;
  trials: number; maxCostMicros: number; method: typeof GRADER; normalizedDuplicates?: number; retestOf?: string;
  testing?: { revision: number; expiresAt: number };
};
export type Benchmark = { info: BenchmarkInfo; cases: BenchmarkSpec["cases"]; rev: 0; reviewRule?: CutoffContract; thresholdRoutes?: [string, string]; retest?: ReturnType<typeof inputOverlap> };

function inputKeys(rows: BenchmarkSpec["cases"]) {
  return rows.map(({ input }) => {
    const parsed = /^[{[]/.test(input) ? checkedJson(input) : undefined;
    return (parsed === undefined ? input : canonicalJson(parsed)).normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ");
  });
}

/** Compare on the server. Never give a caller a list of cases or their expected labels. */
function inputOverlap(cases: BenchmarkSpec["cases"], prior: Benchmark) {
  // A changed request ID does not make the observed amount new.
  const spec = prior.info.thresholds;
  const keys = (rows: BenchmarkSpec["cases"]) => spec
    ? rows.map((c) => thresholdInput(spec, c.input)?.toString() ?? "invalid") : inputKeys(rows);
  const known = new Set(keys(prior.cases)), current = keys(cases);
  const families=new Set(prior.cases.flatMap(c=>c.family?[normalizeFamily(c.family)]:[]));
  const sharedFamilies=new Set(cases.flatMap(c=>c.family&&families.has(normalizeFamily(c.family))?[normalizeFamily(c.family)]:[])).size;
  return { source: prior.info.id, ...(sharedFamilies?{sharedFamilies}:{}), ...(spec ? { field: spec.field } : {}), repeated: current.filter((key) => known.has(key)).length,
    duplicates: cases.length - new Set(current).size };
}

export function retestSource(spec: BenchmarkSpec, candidate: Version) {
  const cut = candidate.cutoff;
  if (cut && candidate.parent === cut.parent && spec.baseline === cut.parent &&
      spec.grader === cut.grader && (spec.tolerance ?? 0) === (cut.tolerance ?? 0) &&
      spec.output === cut.output && spec.baselineOutput === cut.output) return cut.benchmark;
  const origin = candidate.voting ?? candidate.threshold;
  if (origin && spec.grader === "route" && spec.baseline && candidate.parent === spec.baseline &&
    spec.output === origin.task && spec.baselineOutput === origin.task) return origin.benchmark;
}
type Rule = Pick<BenchmarkSpec, "grader" | "tolerance">;

function numeric(text: string) {
  if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n))) return null;
  if (n === 0 && /[1-9]/.test(text.split(/[eE]/)[0])) return null;
  return n;
}

function jsonValue(text: string) {
  const value = checkedJson(text);
  return value === undefined ? null : canonicalJson(value);
}

export function matches(rule: Rule, actual: string, expected: string): boolean {
  const a = actual.trim(), b = expected.trim();
  if (!a || !b) return false;
  switch (rule.grader) {
    case "route": return task.safeParse(a).success && a === b;
    case "text": return a === b;
    case "label": return a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
    case "json": {
      const x = jsonValue(a);
      return x !== null && x === jsonValue(b);
    }
    case "number": {
      const x = numeric(a), y = numeric(b);
      return x !== null && y !== null && Math.abs(x - y) <= (rule.tolerance ?? 0);
    }
  }
}

export function validateBenchmark(raw: unknown) {
  const spec = parse(benchmarkSchema, raw);
  validateFamilies(spec,spec.agreement?inputKeys(spec.cases):[]);
  if (spec.baseline === spec.version || Boolean(spec.baseline) !== Boolean(spec.baselineOutput))
    invalid("Choose a different baseline version and select its output task.");
  if (spec.grader !== "number" && spec.tolerance !== undefined) invalid("Only numeric answers take an absolute tolerance.");
  if (new Set(spec.cases.map((c) => c.input)).size !== spec.cases.length) invalid("Use distinct inputs. Select repetitions to retry the same case.");
  if (spec.cases.length * spec.repetitions * (spec.baseline ? 2 : 1) > TRIAL_LIMIT) invalid("Reduce repetitions or split the cases. One test can contain up to 120 projects.");
  for (const [i, row] of spec.cases.entries()) {
    if (!matches(spec, row.expected, row.expected)) invalid("Expected answer " + (i + 1) + " is invalid for this grading rule.");
  }
  return spec;
}

export function maximumCost(plan: Plan) {
  return Math.min(plan.policy.budgetMicros, plan.tasks.reduce((n, t) => n + t.costMicros * attemptsFor(t, plan.policy), 0));
}
export const testable = (plan: Plan) => plan.tasks.every((t) => t.kind !== "workflow" && t.effect === "read") && plan.tasks.some((t) => t.kind === "agent" || t.kind === "rule");

export function eligibleOutputs(plan: Plan, grader: BenchmarkSpec["grader"]) {
  const skipped = new Set(pathsOf(plan).flatMap((p) => p.skipped));
  return plan.tasks.filter((t) => (t.kind === "agent" || t.kind === "merge" || t.kind === "rule" && grader === "route") && !skipped.has(t.id) && (grader !== "route" || t.routes));
}

export function prepareBenchmark(spec: BenchmarkSpec, context: { id: string; createdAt: number; source: BenchmarkInfo["source"] }, candidate: Version, baseline?: Version, source?: Benchmark): Benchmark {
  const { cases, ...design } = spec;
  function check(v: Version | undefined, id: string, output?: string) {
    const testing = id === spec.version && v?.state === "testing" ? v.testing : undefined;
    if (testing && (context.createdAt >= testing.expiresAt || testing.limit - testing.started < cases.length * spec.repetitions))
      invalid("This test exceeds the remaining authorization. Check the time and project allowance.");
    if (!v || v.id !== id || (!testing && v.state !== "published") || !testable(v.plan))
      invalid("Choose a published or test-only candidate and a published baseline. Only read-only agents and optional human approvals qualify.");
    if (!v.plan.tasks.some((t) => t.id === output && (t.kind === "agent" || t.kind === "merge" || t.kind === "rule" && spec.grader === "route"))) invalid(spec.grader === "route" ? "Select a decision task." : "Select an agent or result merge task.");
    const selected = eligibleOutputs(v.plan, spec.grader).find((t) => t.id === output);
    if (!selected) invalid(spec.grader === "route" ? "Choose a decision that runs on every path." : "Choose an agent or result merge task that runs on every path.");
    if (spec.grader === "route" && cases.some((row) => !selected.routes?.includes(row.expected))) {
      invalid("Each expected route must be declared by every selected decision.");
    }
    return maximumCost(v.plan);
  }
  const bound = check(candidate, spec.version, spec.output);
  const reviewRule = freezeCutoffs(spec, candidate, bound);
  const cost = bound + (spec.baseline ? check(baseline, spec.baseline, spec.baselineOutput) : 0);
  const routes = thresholdRoutes(spec, candidate.plan);
  const count = cases.length * spec.repetitions;
  const grant = candidate.state === "testing" ? candidate.testing : undefined;
  const duplicates = spec.grader === "route" || reviewRule ? cases.length - new Set(inputKeys(cases)).size : 0;
  const retest = source && source.info.id === retestSource(spec, candidate) && source.info.version === spec.baseline &&
    source.info.output === spec.output ? inputOverlap(cases, source) : undefined;
  if (retest && (reviewRule || spec.thresholds)) invalid("Keep the fresh comparison separate from a rule search.");
  return { ...(reviewRule ? { reviewRule } : {}), ...(routes ? { thresholdRoutes: routes } : {}), ...(retest ? { retest } : {}), info: { ...design, ...context,
    ...(retest ? { retestOf: retest.source } : {}),
    ...(grant ? { testing: { revision: grant.revision, expiresAt: grant.expiresAt } } : {}), ...(duplicates ? { normalizedDuplicates: duplicates } : {}), method: GRADER, cases: cases.length, trials: count * (spec.baseline ? 2 : 1),
    maxCostMicros: count * cost }, cases, rev: 0 };
}

/** Case order cycles on each repetition. Alternate which version gets the first slot. */
export function assignment(info: BenchmarkInfo, slot: number) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= info.trials) invalid("Select a trial in this test.");
  const pair = info.baseline ? Math.floor(slot / 2) : slot;
  const baseline = !!info.baseline && (pair + slot) % 2 === 1;
  return { slot, index: pair % info.cases, repetition: Math.floor(pair / info.cases) + 1, baseline,
    version: baseline ? info.baseline! : info.version, output: baseline ? info.baselineOutput! : info.output };
}

export type Trial = { benchmark: string; slot: number; window?: number };
export function trialOf(info: BenchmarkInfo, slot: number): Trial {
  return { benchmark: info.id, slot, ...(!assignment(info, slot).baseline && info.testing ? { window: info.testing.revision } : {}) };
}
export function observeTrial(p: Project, plan: Plan, suite?: Benchmark, hierarchy?: Hierarchy) {
  const { slot } = p.trial!;
  const completed = p.state === "completed", closed = completed || p.state === "failed" || p.state === "canceled";
  let pass = false;
  let route: string | undefined;
  let decision: { spent: number; tokens?: number } | undefined;
  let feedback: FeedbackGrades | undefined;
  let category:number|undefined;
  if (completed || (closed && suite && hierarchy?.feedback)) {
    if (!suite || p.trial!.benchmark !== suite.info.id) invalid("Missing grading rule.");
    const { version, index, output } = assignment(suite.info, slot);
    const row = suite.cases[index];
    if (p.version !== version || p.input !== row.input) invalid("The project does not match its registered case.");
    if (hierarchy?.feedback && output === feedbackExit(hierarchy.feedback) && suite.info.grader !== "route")
      feedback = scoreFeedback(hierarchy, p, value => matches(suite.info, value, row.expected));
    if (suite.info.grader === "route" && completed) {
      const work = p.work[output];
      route = work?.route;
      const task = plan.tasks.find((t) => t.id === output);
      if (task?.kind === "agent" && !task.measurement && !task.turn && !task.needs.length && !task.voteLimit && work?.attempt === 1) {
        decision = { spent: work.charged, ...(work.usage?.receipts === 1 ? { tokens: work.usage.inputTokens + work.usage.outputTokens } : {}) };
      }
      pass = matches(suite.info, route ?? "", row.expected);
    } else if (completed) {
      const actual=p.work[output]?.result??"";
      pass=matches(suite.info,actual,row.expected);
      category=labelId(suite,actual);
    }
  }
  const usage = combineMeters(...Object.values(p.work).map((w) => w.usage));
  const cost = capacity(p, plan);
  let votes = 0, splits = 0;
  for (const t of plan.tasks) {
    const sample = p.work[t.id]?.votes;
    if (!t.voteLimit || !sample?.length) continue;
    votes += sample.length;
    if (tally(sample, t.voteLimit).state === "split") splits++;
  }
  return { slot, project: p.id, state: p.state, closed, ...(category!==undefined?{labelId:category}:{}), ...(feedback ? {feedback} : {}), costMicros: cost.spent, reserved: cost.reserved,
    elapsedMs: Math.max(0, (p.assessment?.endedAt ?? p.updatedAt) - p.createdAt),
    ...(votes ? { votes, splits } : {}), ...(usage.receipts ? { usage } : {}),
    ...(route ? { route } : {}), ...(decision ? { decision } : {}), ...(closed ? { pass } : {}) };
}
export type Observation = ReturnType<typeof observeTrial>;

/** Exact two-sided sign test on discordant case pairs. No independence assumption between repeats. */
export function pairedTail(gains: number, losses: number) {
  const count = gains + losses;
  let term = 0.5 ** count, sum = term;
  for (let i = 1; i <= Math.min(gains, losses); i++) {
    term *= (count - i + 1) / i;
    sum += term;
  }
  return Math.min(1, 2 * sum);
}

export function benchmarkResult(info: BenchmarkInfo, observations: Observation[], retest?: Benchmark["retest"], suite?: Benchmark) {
  const seen = new Map(observations.map((o) => [o.slot, o]));
  const closed = observations.filter((o) => o.closed).length;
  const complete = closed === info.trials && seen.size === closed && observations.length === closed &&
    observations.every(o => Number.isInteger(o.slot) && o.slot >= 0 && o.slot < info.trials);
  const trials = Array.from({ length: info.trials }, (_, slot) => {
    const o = seen.get(slot);
    const { index, baseline, repetition } = assignment(info, slot);
    return { slot, index, baseline, repetition, state: o?.state, project: o?.project, costMicros: o?.costMicros,
      ...(complete ? { pass: o?.pass, ...(o?.feedback ? { rounds:o.feedback.map(({state, correct}) =>
        ({ state, ...(correct !== undefined ? { correct } : {}) })) } : {}) } : {}) };
  });
  function arm(baseline: boolean) {
    const results = trials.filter((t) => t.baseline === baseline);
    const rows = results.map((t) => seen.get(t.slot)!);
    const counts = Array<number>(info.cases).fill(0);
    let passed = 0;
    for (const trial of results) if (trial.pass) { counts[trial.index]++; passed++; }
    const consistent = counts.filter((n) => n === info.repetitions).length;
    const times = rows.map((o) => o.elapsedMs).sort((a, b) => a - b);
    const costMicros = rows.reduce((n, o) => n + o.costMicros, 0);
    // Group only observed choices from completed projects. Expected labels stay in the private suite.
    const routes = info.grader === "route" ? [...new Set(rows.flatMap((r) => r.route ? [r.route] : []))].sort().map((route) => {
      const taken = rows.filter((r) => r.route === route);
      const correct = taken.filter((r) => r.pass).length;
      return { route, selected: taken.length, correct, precision: correct / taken.length,
        meanCostMicros: Math.round(taken.reduce((n, r) => n + r.costMicros, 0) / taken.length) };
    }) : undefined;
    const votes = rows.reduce((n, r) => n + (r.votes ?? 0), 0);
    const splits = rows.reduce((n, r) => n + (r.splits ?? 0), 0);
    const feedback = roundResults(rows);
    return { ...(feedback ? {feedback} : {}), ...(votes ? { votes, splits } : {}), ...(routes ? { routes } : {}), attempts: results.length, passed, consistent, passAll: wilson(consistent, info.cases), counts,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1], costMicros,
      costPerPassMicros: passed ? Math.round(costMicros / passed) : null,
      usage: combineMeters(...rows.map((r) => r.usage)),
      executionFailures: rows.filter((r) => r.state !== "completed").length };
  }
  const candidate = complete ? arm(false) : null;
  const baseline = complete && info.baseline ? arm(true) : null;
  let comparison = null;
  if (candidate && baseline) {
    const differences = candidate.counts.map((n, i) => Number(n === info.repetitions) - Number(baseline.counts[i] === info.repetitions));
    const gains = differences.filter((d) => d > 0).length;
    const losses = differences.filter((d) => d < 0).length;
    comparison = { gains, losses, ties: info.cases - gains - losses, change: (gains - losses) / info.cases, p: pairedTail(gains, losses) };
  }
  const cutoffs = complete && info.cutoffs && !retest ? cutoffStudy(info,suite?.reviewRule,
    trials.filter(t => !t.baseline).map(t => ({index:t.index,observation:seen.get(t.slot)}))) : undefined;
  const voting = complete && !retest && !info.thresholds && !cutoffs ? voteStudy(info, trials, seen) : undefined;
  const threshold = complete && info.thresholds ? thresholdStudy(info, suite, seen) : undefined;
  const agreement=complete?agreementStudy(info,suite,trials,seen,pairedTail):undefined;
  const review = retest ? {
    ...retest,
    signal: retest.duplicates || retest.repeated || retest.sharedFamilies ? "overlap" as const :
      !comparison || !candidate ? "pending" as const :
      comparison.losses || candidate.executionFailures || baseline?.executionFailures ? "hold" as const :
      (info.agreement ? agreement?.review : comparison.gains && comparison.p < 0.05) ?
        "improved" as const : "inconclusive" as const,
    extraCostMicros: candidate && baseline ? candidate.costMicros - baseline.costMicros : null
  } : undefined;
  return { info, trials, candidate, baseline, comparison, complete, ...(agreement?{agreement}:{}), ...(cutoffs ? { cutoffs } : {}), ...(review ? { review } : {}), ...(voting ? { voting } : {}), ...(threshold ? { threshold } : {}), started: seen.size, closed,
    costMicros: observations.reduce((n, o) => n + o.costMicros, 0), reserved: observations.reduce((n, o) => n + o.reserved, 0) };
}
export type BenchmarkResult = ReturnType<typeof benchmarkResult>;
