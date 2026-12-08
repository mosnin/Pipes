import type { LoopMeasure, MeasureDirection } from "@/domain/loops/types";
import { MEASURE_DIRECTIONS } from "@/domain/loops/types";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Signals, Value } from "@/domain/systemgraph/system";
import { bootstrap, meanConfidenceSequence, pairedDifference, quantileConfidenceSequence, quantileInterval, wilson, type Interval } from "./estimators";

/**
 * An eval is a node (spec section 6.1): one evaluation output, wired to what
 * it judges, defined by the tuple
 * (target, unit_of_analysis, metric, data, estimator, uncertainty, decision_rule)
 * and versioned by the hash of that tuple, as loop versions are.
 *
 * The vocabulary is closed. Agents propose evals, so `normalizeEvalDefinition`
 * keeps only what it enumerates and refuses combinations that cannot mean
 * anything: a system eval reads only its system's outer ports (section 6.2,
 * law V1), a proportion needs a metric of 0 and 1, and a sequential decision
 * needs a paired difference.
 *
 * Existing loop measures read as loop evals without migration
 * (`loopMeasureEvals`): the measure stays where it is and the eval names it.
 */

export const EVAL_UNITS = ["run", "iteration", "day", "case"] as const;
/** `live` is every unit of real traffic, as a loop measure reads it; `canary` a routed slice of it. */
export const EVAL_SPLITS = ["dev", "heldout", "protected", "canary", "live"] as const;
export const PORT_STATS = ["sum", "mean", "last", "min", "max"] as const;

export type EvalTarget = { kind: "loop"; loopId: string } | { kind: "system"; systemId: string } | { kind: "eval"; evalId: string };

export type LoopMetric =
  | { kind: "success" }
  | { kind: "gap" }
  | { kind: "gap_trend" }
  | { kind: "iterations_to_settle"; tolerance: number }
  | { kind: "oscillation" }
  | { kind: "stop_reason"; reason: string }
  | { kind: "measure"; measureId: string };
/** A system eval's only metric: one outer port, reduced over the unit's steps. */
export type PortMetric = { kind: "port"; side: "input" | "output"; port: string; stat: (typeof PORT_STATS)[number] };
/** For an eval's own target: how well its forecasts score against what happened. */
export type ForecastMetric = { kind: "brier" } | { kind: "log_score" };
export type EvalMetric = LoopMetric | PortMetric | ForecastMetric;

export type EvalEstimator = { kind: "mean" } | { kind: "proportion" } | { kind: "quantile"; q: number } | { kind: "paired_difference"; clustered: boolean } | { kind: "bootstrap"; resamples: number; seed: number };
export type EvalUncertainty = { kind: "interval" | "confidence_sequence"; level: number };
export type EvalDecision =
  | { kind: "report" }
  | { kind: "superiority"; alpha: number; tau2: number }
  | { kind: "non_inferiority"; alpha: number; tau2: number; epsilon: number }
  | { kind: "threshold"; direction: MeasureDirection; target?: number; horizon?: string };

export type EvalDefinition = {
  target: EvalTarget;
  unit: (typeof EVAL_UNITS)[number];
  metric: EvalMetric;
  data: { split: (typeof EVAL_SPLITS)[number]; dataset?: string };
  estimator: EvalEstimator;
  uncertainty: EvalUncertainty;
  decision: EvalDecision;
};

export const EVAL_LIMITS = { id: 200, resamples: 100_000 } as const;

const LOOP_METRICS = ["success", "gap", "gap_trend", "iterations_to_settle", "oscillation", "stop_reason", "measure"] as const;
const FORECAST_METRICS = ["brier", "log_score"] as const;
const BINARY = new Set(["success", "stop_reason"]);

type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, xs: readonly T[]): v is T => typeof v === "string" && (xs as readonly string[]).includes(v);
const id = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= EVAL_LIMITS.id;
const open01 = (v: unknown): v is number => typeof v === "number" && v > 0 && v < 1;
const positive = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** A definition read from anything: only the enumerated vocabulary survives; `problems` says why it was refused. */
export function normalizeEvalDefinition(input: unknown): { value: EvalDefinition | null; problems: string[] } {
  const problems: string[] = [];
  const v = isObject(input) ? input : {};
  if (!isObject(input)) problems.push("An eval definition is an object.");

  let target: EvalTarget | null = null;
  const t = isObject(v.target) ? v.target : {};
  if (t.kind === "loop" && id(t.loopId)) target = { kind: "loop", loopId: t.loopId as string };
  else if (t.kind === "system" && id(t.systemId)) target = { kind: "system", systemId: t.systemId as string };
  else if (t.kind === "eval" && id(t.evalId)) target = { kind: "eval", evalId: t.evalId as string };
  else problems.push("target is a loop, a system or an eval, with its id.");

  if (!oneOf(v.unit, EVAL_UNITS)) problems.push(`unit is one of ${EVAL_UNITS.join(", ")}.`);

  let metric: EvalMetric | null = null;
  const m = isObject(v.metric) ? v.metric : {};
  if (m.kind === "port") {
    if ((m.side === "input" || m.side === "output") && id(m.port) && oneOf(m.stat, PORT_STATS)) metric = { kind: "port", side: m.side, port: m.port as string, stat: m.stat };
    else problems.push("A port metric names an input or output port and a stat.");
  } else if (m.kind === "iterations_to_settle") {
    if (positive(m.tolerance)) metric = { kind: "iterations_to_settle", tolerance: m.tolerance };
    else problems.push("iterations_to_settle needs a positive tolerance.");
  } else if (m.kind === "stop_reason") {
    if (id(m.reason)) metric = { kind: "stop_reason", reason: m.reason as string };
    else problems.push("stop_reason names the reason it counts.");
  } else if (m.kind === "measure") {
    if (id(m.measureId)) metric = { kind: "measure", measureId: m.measureId as string };
    else problems.push("A measure metric names the loop measure.");
  } else if (oneOf(m.kind, LOOP_METRICS) || oneOf(m.kind, FORECAST_METRICS)) metric = { kind: m.kind } as EvalMetric;
  else problems.push("metric is not one an eval knows.");

  // What each target may be judged by.
  if (target && metric) {
    if (target.kind === "system" && metric.kind !== "port") problems.push("A system eval reads only its system's outer ports.");
    if (target.kind === "loop" && !oneOf(metric.kind, LOOP_METRICS)) problems.push("A loop eval reads its loop's iterations.");
    if (target.kind === "eval" && !oneOf(metric.kind, FORECAST_METRICS) && metric.kind !== "success") problems.push("An eval of an eval scores its verdicts: brier, log_score or success.");
  }

  const d = isObject(v.data) ? v.data : {};
  if (!oneOf(d.split, EVAL_SPLITS)) problems.push(`data.split is one of ${EVAL_SPLITS.join(", ")}.`);
  if (d.dataset !== undefined && !id(d.dataset)) problems.push("data.dataset is an id.");

  let estimator: EvalEstimator | null = null;
  const e = isObject(v.estimator) ? v.estimator : {};
  if (e.kind === "mean" || e.kind === "proportion") estimator = { kind: e.kind };
  else if (e.kind === "quantile" && open01(e.q)) estimator = { kind: "quantile", q: e.q };
  else if (e.kind === "paired_difference" && typeof e.clustered === "boolean") estimator = { kind: "paired_difference", clustered: e.clustered };
  else if (e.kind === "bootstrap" && Number.isSafeInteger(e.resamples) && (e.resamples as number) >= 100 && (e.resamples as number) <= EVAL_LIMITS.resamples && Number.isSafeInteger(e.seed)) estimator = { kind: "bootstrap", resamples: e.resamples as number, seed: e.seed as number };
  else problems.push("estimator is mean, proportion, quantile (q in (0, 1)), paired_difference (clustered or not) or bootstrap (100 or more resamples, a whole-number seed).");
  if (estimator?.kind === "proportion" && metric && !BINARY.has(metric.kind)) problems.push("A proportion needs a metric of 0 and 1: success or stop_reason.");

  const u = isObject(v.uncertainty) ? v.uncertainty : {};
  const uncertainty = (u.kind === "interval" || u.kind === "confidence_sequence") && open01(u.level) ? ({ kind: u.kind, level: u.level } as EvalUncertainty) : null;
  if (!uncertainty) problems.push("uncertainty is an interval or a confidence_sequence, with a level in (0, 1).");
  if (uncertainty?.kind === "confidence_sequence" && estimator?.kind === "bootstrap") problems.push("A bootstrap gives no confidence sequence.");

  let decision: EvalDecision | null = null;
  const r = isObject(v.decision) ? v.decision : {};
  if (r.kind === "report") decision = { kind: "report" };
  else if (r.kind === "superiority" && open01(r.alpha) && positive(r.tau2)) decision = { kind: "superiority", alpha: r.alpha, tau2: r.tau2 };
  else if (r.kind === "non_inferiority" && open01(r.alpha) && positive(r.tau2) && typeof r.epsilon === "number" && r.epsilon >= 0 && Number.isFinite(r.epsilon)) decision = { kind: "non_inferiority", alpha: r.alpha, tau2: r.tau2, epsilon: r.epsilon };
  else if (r.kind === "threshold" && oneOf(r.direction, MEASURE_DIRECTIONS) && (r.target === undefined || (typeof r.target === "number" && Number.isFinite(r.target))) && (r.horizon === undefined || id(r.horizon)))
    decision = { kind: "threshold", direction: r.direction, ...(r.target !== undefined ? { target: r.target as number } : {}), ...(r.horizon !== undefined ? { horizon: r.horizon as string } : {}) };
  else problems.push("decision is report, superiority (alpha, tau2), non_inferiority (alpha, tau2, epsilon) or threshold (direction).");
  if ((decision?.kind === "superiority" || decision?.kind === "non_inferiority") && estimator?.kind !== "paired_difference") problems.push("A sequential decision compares two versions: it needs a paired_difference.");

  if (problems.length || !target || !metric || !estimator || !uncertainty || !decision) return { value: null, problems };
  return {
    value: { target, unit: v.unit as EvalDefinition["unit"], metric, data: { split: d.split as EvalDefinition["data"]["split"], ...(d.dataset !== undefined ? { dataset: d.dataset as string } : {}) }, estimator, uncertainty, decision },
    problems
  };
}

/** The eval's version: `evv_` and the first 128 bits of the sha256 of its canonical definition. */
export async function evalVersion(definition: EvalDefinition): Promise<{ versionId: string; contentHash: string }> {
  const contentHash = await sha256Hex(canonicalJson(definition));
  return { versionId: `evv_${contentHash.slice(0, 32)}`, contentHash };
}

/** A loop's measures, read as loop evals: one per measure, the measure itself unchanged. */
export function loopMeasureEvals(loopId: string, measures: readonly LoopMeasure[]): EvalDefinition[] {
  return measures.map((measure) => ({
    target: { kind: "loop", loopId },
    unit: "iteration",
    metric: { kind: "measure", measureId: measure.id },
    data: { split: "live" },
    estimator: { kind: "mean" },
    uncertainty: { kind: "interval", level: 0.95 },
    decision: { kind: "threshold", direction: measure.direction, ...(measure.target !== undefined ? { target: measure.target } : {}), horizon: measure.horizon }
  }));
}

/** One unit of a system eval: what crossed the system's outer ports, step by step. Nothing inside is visible. */
export type PortTrace = { inputs: readonly Signals[]; outputs: readonly Signals[] };

const numeric = (x: Value | undefined, port: string): number => {
  if (typeof x === "number" && Number.isFinite(x)) return x;
  if (typeof x === "boolean") return x ? 1 : 0;
  throw new RangeError(`Port ${port} does not carry a number.`);
};

/** A port metric over one unit's port trace. */
export function portScore(metric: PortMetric, trace: PortTrace): number {
  const steps = metric.side === "input" ? trace.inputs : trace.outputs;
  if (!steps.length) throw new RangeError("A unit has at least one step.");
  const xs = steps.map((s) => numeric(s[metric.port], metric.port));
  switch (metric.stat) {
    case "sum":
      return xs.reduce((a, b) => a + b, 0);
    case "mean":
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    case "last":
      return xs[xs.length - 1];
    case "min":
      return Math.min(...xs);
    case "max":
      return Math.max(...xs);
  }
}

/**
 * The estimate a definition makes from unit scores (a paired difference reads
 * them as differences, with `clusters` when clustered). Uncertainty follows
 * the definition: an interval, or a confidence sequence valid at every n.
 */
export function estimate(definition: EvalDefinition, scores: readonly number[], options: { clusters?: readonly string[]; sigma2?: number } = {}): Interval | null {
  const { estimator, uncertainty } = definition;
  const level = uncertainty.level;
  const sequence = uncertainty.kind === "confidence_sequence";
  const sigma2 = options.sigma2 ?? 0.25;
  switch (estimator.kind) {
    case "proportion": {
      if (sequence) return meanConfidenceSequence(scores, 0.25, level);
      const k = scores.filter((s) => s === 1).length;
      if (k + scores.filter((s) => s === 0).length !== scores.length) throw new RangeError("A proportion reads scores of 0 and 1.");
      return wilson(k, scores.length, level);
    }
    case "mean": {
      if (sequence) return meanConfidenceSequence(scores, sigma2, level);
      const d = pairedDifference(scores, { level });
      return { estimate: d.estimate, lower: d.lower, upper: d.upper, level };
    }
    case "paired_difference": {
      if (sequence) return meanConfidenceSequence(scores, sigma2, level);
      const d = pairedDifference(scores, { level, ...(estimator.clustered ? { clusters: options.clusters } : {}) });
      return { estimate: d.estimate, lower: d.lower, upper: d.upper, level };
    }
    case "quantile":
      return sequence ? quantileConfidenceSequence(scores, estimator.q, level) : quantileInterval(scores, estimator.q, level);
    case "bootstrap": {
      const b = bootstrap(scores, (xs) => xs.reduce((a, x) => a + x, 0) / xs.length, { resamples: estimator.resamples, seed: estimator.seed, level });
      return { estimate: b.estimate, lower: b.lower, upper: b.upper, level };
    }
  }
}

/** A system eval over its units: each unit scored from its outer ports alone, then estimated. */
export function evaluateSystem(definition: EvalDefinition, units: readonly PortTrace[], options: { clusters?: readonly string[]; sigma2?: number } = {}): { scores: number[]; result: Interval | null } {
  if (definition.metric.kind !== "port") throw new RangeError("A system eval reads only its outer ports.");
  const metric = definition.metric;
  const scores = units.map((u) => portScore(metric, u));
  return { scores, result: estimate(definition, scores, options) };
}
