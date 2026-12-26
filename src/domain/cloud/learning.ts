import { bootstrap } from "@/domain/evals/estimators";
import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { Outcome } from "./evidence";
import { rankTasks, type Plan } from "./plan";
import type { Version } from "./records";

const METHOD = "trace-replay-v1";
const minimum = 18;
const mean = (xs: readonly number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
const p = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.ceil(q * values.length) - 1];
type Trace = { end: number; ms: number[] };
type Rule = "median" | "p90";
export type ReplayOrigin = { source: string; method: typeof METHOD; snapshot: string; rule: Rule };

function usable({ state, tasks, endedAt, unresolvedMicros, outcome }: Outcome, plan: Plan): Trace[] {
  if (state !== "completed" || unresolvedMicros || (outcome && outcome !== "accepted") || tasks.length !== plan.tasks.length) return [];
  const observed = new Map(tasks.map((t) => [t.id, t]));
  const ms: number[] = [];
  for (const task of plan.tasks) {
    const t = observed.get(task.id);
    if (!t || t.phase !== "done" || t.attempt !== 1 || !t.elapsedMs || !Number.isSafeInteger(t.elapsedMs) ||
      t.elapsedMs < 1 || t.elapsedMs > 86400000 || t.charged > task.costMicros) return [];
    ms.push(t.elapsedMs);
  }
  return [{ end: endedAt, ms }];
}

/**
 * Event-time list scheduling on whole traces. Claim order and equal-rank tie breaking
 * match untargeted claims in runtime.transition. Drain simultaneous finishes together.
 * No role constraints, queue gaps, retries, changing resource speeds or outside calls.
 */
export function replayClock(plan: Plan) {
  const rank = rankTasks(plan);
  const pos = new Map(plan.tasks.map((t, i) => [t.id, i]));
  const order = plan.tasks.map((t, i) => ({ i, rank: rank.get(t.id)!, deps: t.needs.map((id) => pos.get(id)!) }))
    .sort((a, b) => b.rank - a.rank || a.i - b.i);
  return (ms: number[], starts?: number[]) => {
    const ends: number[] = [];
    let at = 0;
    let active: number[] = [];
    let launched = 0;
    while (launched < order.length) {
      for (const { i, deps } of order) {
        if (active.length >= plan.policy.parallelism) break;
        if (ends[i] !== undefined || !deps.every((dep) => ends[dep] <= at)) continue;
        if (starts) starts[i] = at;
        ends[i] = at + ms[i];
        active.push(ends[i]);
        launched++;
      }
      if (!active.length) throw new Error("Replay requires a schedulable plan with complete durations.");
      at = Math.min(...active);
      active = active.filter((end) => end > at);
    }
    return Math.max(...ends);
  };
}

function weighted(plan: Plan, samples: Trace[], rule: Rule): Plan {
  const q = rule === "median" ? 0.5 : 0.9;
  return { ...plan, tasks: plan.tasks.map((t, i) => ({ ...t, priorityMs: p(samples.map((r) => r.ms[i]), q) })) };
}

function paired(control: number[], candidate: number[]) {
  const savings = control.map((v, i) => v - candidate[i]);
  return {
    n: control.length, beforeMs: Math.round(mean(control)), afterMs: Math.round(mean(candidate)),
    beforeP95Ms: p(control, 0.95), afterP95Ms: p(candidate, 0.95), reduction: mean(savings) / mean(control),
    faster: savings.filter((x) => x > 0).length, slower: savings.filter((x) => x < 0).length,
    savedMs: bootstrap(savings, mean, { seed: 40411, resamples: 2000 })
  };
}
type Comparison = ReturnType<typeof paired>;
export type Learning = {
  version: string; projects: number; more: boolean; usable: number; minimum: number; independent: number;
  state: "insufficient" | "blocked" | "keep" | "candidate";
  reason: string;
  test?: {
    rule: Rule; splitAt: number; fit: Comparison; holdout: Comparison;
    weights: { id: string; priorMs: number; priorityMs: number; priorRankMs: number; rankMs: number; beforeStart: number; afterStart: number }[];
  };
  origin?: ReplayOrigin;
};

/** The fit split chooses exactly one rule. Test outcomes cannot switch us to the other candidate. */
export async function learn(v: Version, rows: Outcome[], more = false): Promise<{ study: Learning; proposal?: Plan }> {
  const { plan } = v;
  const clean = rows.flatMap((r) => usable(r, plan)).sort((a, b) => a.end - b.end);
  const base = { version: v.id, projects: rows.length, more, usable: clean.length, minimum,
    independent: rows.filter((r) => r.independent && r.outcome === "accepted").length };
  function stop(state: "insufficient" | "blocked" | "keep", reason: string) {
    return { study: { ...base, state, reason } };
  }
  if (v.state !== "published") return stop("blocked", "Select a published version.");
  if (plan.tasks.some((t) => t.routes)) return stop("blocked", "This version has conditional paths. Review the evidence for each path separately.");
  if (plan.tasks.some((t) => t.kind !== "agent" || t.effect !== "read"))
    return stop("blocked", "Replay supports read-only agent tasks. Workflows, approvals and external actions keep their existing schedule.");
  if (plan.policy.parallelism === 1 || plan.tasks.length <= plan.policy.parallelism)
    return stop("keep", "Changing priority cannot reduce elapsed time at this capacity.");
  if (plan.tasks.reduce((sum, t) => sum + t.costMicros, 0) > plan.policy.budgetMicros)
    return stop("blocked", "The budget cannot reserve every first attempt at its declared cost.");
  if (rows.some((r) => r.unresolvedMicros > 0 || r.outcome === "unsafe"))
    return stop("blocked", "Address unsafe results or unsettled reservations before optimizing.");
  if (clean.length < minimum) return stop("insufficient", "Gather at least 18 complete first-attempt traces with positive task timings.");
  if (clean.length < rows.length * 0.8) return stop("insufficient", "Fewer than 80% of closed projects qualify. Investigate exclusions first.");

  // Never let two projects with the same finish timestamp straddle the split.
  const cut = Math.floor(2 * clean.length / 3);
  const split = clean.map(({ end }, i) => i >= 12 && clean.length - i >= 6 && clean[i - 1].end < end ? i : 0)
    .filter(Boolean).sort((a, b) => Math.abs(a - cut) - Math.abs(b - cut))[0];
  if (!split) return stop("insufficient", "Need 12 earlier projects and six strictly later projects.");
  const fit = clean.slice(0, split);
  const test = clean.slice(split);
  const before = replayClock(plan);
  const times = (clock: ReturnType<typeof replayClock>, sample: Trace[]) => sample.map(({ ms }) => clock(ms));
  const control = times(before, fit);
  const [chosen] = (["median", "p90"] as const).map((rule) => {
    const proposal = weighted(plan, fit, rule);
    const after = replayClock(proposal);
    return { rule, proposal, after, train: paired(control, times(after, fit)) };
  }).sort((a, b) => a.train.slower - b.train.slower || b.train.reduction - a.train.reduction);
  const { rule, proposal, after, train } = chosen;
  const holdout = paired(times(before, test), times(after, test));
  const priorRank = rankTasks(plan), nextRank = rankTasks(proposal);
  // Illustrate the queue using the fitted duration vector only. No individual trace leaves the service.
  const beforeStart: number[] = [], afterStart: number[] = [];
  const profile = proposal.tasks.map((t) => t.priorityMs!);
  before(profile, beforeStart);
  after(profile, afterStart);
  const weights = proposal.tasks.map(({ id, priorityMs }, i) => ({
    id, priorMs: plan.tasks[i].priorityMs ?? plan.tasks[i].durationMs, priorityMs: priorityMs!,
    priorRankMs: priorRank.get(id)!, rankMs: nextRank.get(id)!, beforeStart: beforeStart[i], afterStart: afterStart[i]
  }));
  const comparison = { ...base, test: { rule, splitAt: test[0].end, fit: train, holdout, weights } };
  if ([train, holdout].some((s) => s.reduction < 0.05 || s.slower > 0 || s.savedMs.lower <= 0 || s.afterP95Ms > s.beforeP95Ms))
    return { study: { ...comparison, state: "keep", reason: "Keep current priorities. Both splits need at least 5% mean savings, a positive lower bound and no slower projects." } };

  // Bind the action to the complete window, including exclusions and any late assessments.
  const lines = rows.map((r) => canonicalJson(r)).sort();
  const snapshot = await sha256Hex(canonicalJson([METHOD, v.id, v.rev, more, lines]));
  return { proposal, study: { ...comparison, state: "candidate",
    reason: "Both splits cleared the timing checks. Evaluate a new draft before using these priorities.",
    origin: { source: v.id, snapshot, rule, method: METHOD } } };
}

export function replayCheck(snapshot: string) {
  return { trials: 256, rounds: 1, objective: "latency" as const, seed: parseInt(snapshot.slice(0, 8), 16) };
}
