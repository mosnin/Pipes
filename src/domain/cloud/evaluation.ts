import { SignalClock } from "./signals/clock";
import { gate, pathsOf } from "./paths";
import { pairedDifference, seededUniform, wilson } from "@/domain/evals/estimators";
import { failureLimit, dependents, rankTasks, type Plan, type Policy, type Task } from "./plan";

export type Scenario = { seed: number; profile: "normal" | "slow" | "outage" };
export type Trial = Scenario & { freshness?:ReturnType<SignalClock["result"]>; path?: number; elapsedMs: number; costMicros: number; attempts: number; reason: "passed" | "failure" | "budget" | "deadline"; task?: string };
export type Settings = Pick<Policy, "parallelism" | "attempts">;

/** A task and attempt see identical environment draws in both policies, irrespective of queue order. */
function scenario(seed: number): Scenario {
  const u = seededUniform(seed)();
  return { seed, profile: u < 0.1 ? "outage" : u < 0.3 ? "slow" : "normal" };
}

/** Optional instrumentation is kept outside trial results, so a replay
 * observes the same queue and random draws as the original simulation. */
export type ScheduleObserver = {
  ready:(task:string,at:number)=>void;
  start:(task:string,attempt:number,at:number,until:number)=>void;
  end:(task:string,how:"done"|"retry"|"failed"|"vote"|"deadline")=>void;
  refused:(task:string,attempt:number,at:number)=>void;
};
export function simulator(plan: Plan, paths = pathsOf(plan), watch?:ScheduleObserver) {
  const timed=plan.tasks.some(t=>t.signal);
  const choices = paths.map((p) => new Map(p.decisions.map((d) => [d.task, d.route])));
  const children = dependents(plan);
  const priorities = rankTasks(plan);
  const index = new Map(plan.tasks.map((task, i) => [task.id, i]));
  const local = (task:Task) => task.kind === "rule" || task.kind === "merge";
  const order = (a: Task, b: Task) => Number(local(b)) - Number(local(a)) || priorities.get(b.id)! - priorities.get(a.id)! || index.get(a.id)! - index.get(b.id)!;
  type Active = { task: Task; end: number; failed: boolean };

  return (settings: Settings, input: Scenario, selectedPath?: number): Trial => {
    const path = selectedPath ?? Math.floor(seededUniform(input.seed ^ 0x776f726b)() * paths.length);
    const routed = paths.length > 1;
    const work: Record<string, { phase: string; route?: string }> = Object.create(null);
    if (routed) for (const t of plan.tasks) work[t.id] = { phase: t.needs.length ? "pending" : "queued" };
    const policy = { ...plan.policy, ...settings };
    const pending = plan.tasks.map((t) => t.needs.length);
    const tries = plan.tasks.map(() => 0);
    const samples = plan.tasks.map(() => 0);
    const ready = plan.tasks.filter((t) => !t.needs.length).sort(order);
    const active: Active[] = [];
    const clock=timed?new SignalClock():undefined;
    let elapsedMs = 0;
    let costMicros = 0;
    let attempts = 0;
    const result = (reason: Trial["reason"], task?: string): Trial => ({ ...input, ...(routed ? { path: path + 1 } : {}), reason, elapsedMs, costMicros, attempts, ...(clock?{freshness:clock.result(elapsedMs)}:{}), ...(task ? { task } : {}) });
    while (ready.length || active.length) {
      while (ready.length && active.length < policy.parallelism) {
        const task = ready.shift()!;
        if (local(task)) {
          // Rules and merges resolve in this transaction. Path selection forces
          // each possible outcome. Answer tests evaluate the actual input contract.
          watch?.start(task.id,0,elapsedMs,elapsedMs);
          active.push({ task, end: elapsedMs, failed: false });
          continue;
        }
        const i = index.get(task.id)!;
        const attempt = ++tries[i];
        if (costMicros + task.costMicros > policy.budgetMicros) {
          watch?.refused(task.id,attempt,elapsedMs);
          return result("budget", task.id);
        }
        costMicros += task.costMicros;
        attempts++;
        const draw = seededUniform(input.seed ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(attempt, 0x85ebca6b));
        const failure = task.failureRate * (input.profile === "outage" ? 2.5 : 1);
        const duration = Math.ceil(task.durationMs * (0.75 + draw() * 0.5) * (input.profile === "slow" ? 2 : 1));
        watch?.start(task.id,attempt,elapsedMs,elapsedMs+duration);
        const failed=draw()<failure;
        if(!failed)clock?.start(task,elapsedMs);
        active.push({ task, end: elapsedMs + duration, failed });
      }
      active.sort((a, b) => b.end - a.end);
      const next = active.pop()!;
      elapsedMs = Math.min(next.end, policy.deadlineMs);
      if(clock&&clock.expiry<=elapsedMs){
        elapsedMs=clock.expiry;
        const review=clock.review!;
        if(next.task.id===review||active.some(a=>a.task.id===review))watch?.end(review,"deadline");
        return result("deadline",review);
      }
      if (next.end > policy.deadlineMs || (clock&&next.end===policy.deadlineMs)) {
        watch?.end(next.task.id,"deadline");
        return result("deadline", next.task.id);
      }
      if(!next.failed)clock?.close(next.task,elapsedMs);
      const pos = index.get(next.task.id)!;
      if (next.failed) {
        if (tries[pos] - samples[pos] >= failureLimit(next.task, policy)) {
          watch?.end(next.task.id,"failed");
          return result("failure", next.task.id);
        }
        watch?.end(next.task.id,"retry");
        watch?.ready(next.task.id,elapsedMs);
        ready.push(next.task);
      } else if (next.task.voteLimit && ++samples[pos] < next.task.voteLimit) {
        watch?.end(next.task.id,"vote");
        watch?.ready(next.task.id,elapsedMs);
        // Charge the full panel on every path. This tests execution headroom,
        // not the likelihood that the answers agree or that the choice is correct.
        ready.push(next.task);
      } else if (routed) {
        watch?.end(next.task.id,"done");
        work[next.task.id] = { phase: "done", route: choices[path].get(next.task.id) };
        // Resolve decisions at completion time, with the same barriers and merge rules as dispatch.
        const updates = [next.task.id];
        for (const parent of updates) for (const child of children.get(parent)!) {
          if (work[child.id].phase !== "pending") continue;
          const state = gate(child, work);
          if (state === "pending") continue;
          work[child.id].phase = state === "skipped" ? state : "queued";
          if (state === "skipped") updates.push(child.id);
          else {
            watch?.ready(child.id,elapsedMs);
            ready.push(child);
          }
        }
      } else {
        watch?.end(next.task.id,"done");
        for (const child of children.get(next.task.id)!) if (--pending[index.get(child.id)!] === 0) {
          watch?.ready(child.id,elapsedMs);
          ready.push(child);
        }
      }
      ready.sort(order);
    }
    return result("passed");
  };
}

function metrics(rows: Trial[]) {
  const n = rows.length;
  const passed = rows.filter((t) => t.reason === "passed").length;
  const p95 = [...rows].sort((a, b) => a.elapsedMs - b.elapsedMs)[Math.ceil(n * 0.95) - 1];
  const sum = (field: "costMicros" | "attempts") => rows.reduce((a, r) => a + r[field], 0);
  const cost = sum("costMicros");
  const failures: Record<string, number> = {};
  for (const row of rows) if (row.reason !== "passed") {
    const reason = (row.freshness?.expired?"signal_expired":row.reason) + "/" + row.task;
    failures[reason] = (failures[reason] ?? 0) + 1;
  }
  const margins=rows[0]?.freshness?rows.flatMap(r=>r.reason==="passed"&&r.freshness?.marginMs!==undefined?[r.freshness.marginMs]:[]).sort((a,b)=>a-b):undefined;
  return {
    ...(margins?{freshness:{expired:rows.filter(r=>!!r.freshness?.expired).length,
      reviewedPasses:margins.length,p05MarginMs:margins.length?margins[Math.ceil(margins.length*.05)-1]:null}}:{}),
    samples: n, passed, interval: wilson(passed, n), p95Ms: p95.elapsedMs, meanCostMicros: Math.round(cost / n),
    perSuccessMicros: passed ? Math.round(cost / passed) : null, attempts: sum("attempts"), failures,
    // All three draws must pass. Non-overlapping triplets, no mixing with historical user outcomes.
    passThree: rows.filter((_, i) => i % 3 === 0 && i + 2 < n && rows.slice(i, i + 3).every((r) => r.reason === "passed")).length / Math.floor(n / 3)
  };
}

type Score = ReturnType<typeof metrics>;
export const MODEL_VERSION = "fabric-scheduler-v2";
export const routeModel = (plan: Plan) => plan.tasks.some(t=>t.signal)?"fabric-scheduler-signals-v1":plan.tasks.some((t) => t.routes) ? "fabric-scheduler-routes-v1" : MODEL_VERSION;
export const objectives = ["balanced", "latency", "cost", "reliability"] as const;
export type Objective = typeof objectives[number];
export type EvalOptions = { seed?: number; trials?: number; rounds?: number; objective?: Objective };

/** Equal weight to fractional changes in cost and tail time, independent of currency or clock units. */
export function objectiveLoss(score: Score, objective: Objective): number {
  const cost = score.perSuccessMicros ?? Infinity;
  if (objective === "latency") return score.p95Ms;
  if (objective === "cost") return cost;
  if (objective === "reliability") return -score.passed;
  return Math.log1p(cost) + Math.log1p(score.p95Ms);
}
/** One fixed policy, for choosing graph structure. Never consumes the release test split. */
export function screen(plan: Plan, seed: number, trials: number) {
  const simulate = simulator(plan);
  const random = seededUniform(seed);
  const cases = Array.from({ length: trials }, () => scenario(Math.floor(random() * 0x100000000)));
  return metrics(cases.map((input) => simulate(plan.policy, input)));
}

export type Evaluation = ReturnType<typeof evaluate>;

export function evaluate(plan: Plan, options: EvalOptions = {}) {
  const seed = (options.seed ?? 20261226) >>> 0;
  const trials = Math.min(512, Math.max(24, Math.trunc(options.trials ?? 96)));
  const rounds = Math.min(16, Math.max(1, Math.trunc(options.rounds ?? 8)));
  const objective = options.objective ?? "balanced";
  const random = seededUniform(seed);
  const samples = () => Array.from({ length: trials }, () => scenario(Math.floor(random() * 0x100000000)));
  const training = samples();
  const holdout = samples();
  const paths = pathsOf(plan);
  const simulate = simulator(plan, paths);
  const baseline = { parallelism: plan.policy.parallelism, attempts: plan.policy.attempts };
  const run = (settings: Settings, cases: Scenario[]) => cases.map((c) => simulate(settings, c));
  const history: { settings: Settings; score: Score; parent: number | null }[] = [];
  const meets = (score: Score) => score.passed > 0 && score.interval.lower >= plan.policy.target;
  // Reliability is a constraint. Only then rank policies by the chosen objective.
  const compare = (a: typeof history[number], b: typeof history[number]) => {
    if (meets(a.score) !== meets(b.score)) return meets(a.score) ? -1 : 1;
    if (!meets(a.score) && a.score.passed !== b.score.passed) return b.score.passed - a.score.passed;
    return objectiveLoss(a.score, objective) - objectiveLoss(b.score, objective) ||
      b.score.passed - a.score.passed || (a.score.perSuccessMicros ?? Infinity) - (b.score.perSuccessMicros ?? Infinity) ||
      a.score.p95Ms - b.score.p95Ms || a.settings.parallelism - b.settings.parallelism || a.settings.attempts - b.settings.attempts;
  };
  const queued = new Set<string>();
  const queue: { settings: Settings; parent: number | null }[] = [];
  function propose(parallelism: number, attempts: number, parent: number | null) {
    const key = parallelism + "/" + attempts;
    if (queued.has(key) || parallelism < 1 || parallelism > baseline.parallelism || attempts < 1 || attempts > baseline.attempts) return;
    queued.add(key);
    queue.push({ settings: { parallelism, attempts }, parent });
  }
  propose(baseline.parallelism, baseline.attempts, null);
  for (let i = 0; i < rounds && queue.length; i++) {
    const next = queue.shift()!;
    history.push({ ...next, score: metrics(run(next.settings, training)) });
    const best = [...history].sort(compare)[0];
    const parent = history.indexOf(best);
    const { parallelism: width, attempts } = best.settings;
    propose(Math.ceil(width / 2), attempts, parent);
    propose(width, attempts - 1, parent);
    propose(width - 1, attempts, parent);
    propose(width + 1, attempts, parent);
    propose(1, 1, parent);
  }
  const winner = [...history].sort(compare)[0];
  const control = run(baseline, holdout);
  const candidate = run(winner.settings, holdout);
  const summary = metrics(candidate);
  const differences = candidate.map((row, i) => Number(row.reason === "passed") - Number(control[i].reason === "passed"));
  const regressions = differences.filter((d) => d < 0).length;
  const original = metrics(control);
  const objectiveWorse = objectiveLoss(summary, objective) > objectiveLoss(original, objective);
  // Separate, unseen, paired scenarios per path. A weak low-volume branch cannot
  // disappear in the pooled mean. These are schedule estimates, not classification accuracy.
  const byPath = paths.length > 1 ? paths.map(({ decisions, skipped }, index) => {
    const cases = Array.from({ length: Math.min(128, Math.max(48, trials)) },
      () => scenario(Math.floor(random() * 0x100000000)));
    const left = cases.map((c) => simulate(baseline, c, index));
    const right = cases.map((c) => simulate(winner.settings, c, index));
    const compact = (rows: Trial[]) => {
      const m = metrics(rows);
      return { passed: m.passed, lower: m.interval.lower, meets: meets(m), p95Ms: m.p95Ms,
        costMicros: m.meanCostMicros, failure: rows.find((r) => r.reason !== "passed")?.reason };
    };
    const regressions = right.filter((row, i) => row.reason !== "passed" && left[i].reason === "passed").length;
    return { number: index + 1, decisions, skips: skipped.length, trials: cases.length, regressions, control: compact(left), candidate: compact(right) };
  }) : undefined;
  const allClear = !byPath || byPath.every((p) => p.candidate.meets && !p.regressions);
  const verdict = allClear && meets(summary) && !regressions && (!meets(original) || !objectiveWorse) ? "review" : "hold";
  const examples = candidate.flatMap((row, i) => row.reason === "passed" && !differences[i] ? [] : [{ ...row, control: control[i].reason, delta: differences[i] }])
    .sort((a, b) => a.delta - b.delta).slice(0, 8);
  return {
    kind: "simulation" as const, model: routeModel(plan), ...(byPath ? { byPath } : {}), objective, objectiveWorse, seed, trials, baseline, history,
    selected: winner.settings, control: original, candidate: summary, delta: pairedDifference(differences),
    gains: differences.filter((d) => d > 0).length, regressions, verdict, examples,
    profiles: (["normal", "slow", "outage"] as const).map((profile) => {
      const group = candidate.filter((row) => row.profile === profile);
      return { profile, samples: group.length, passed: group.filter((row) => row.reason === "passed").length };
    })
  };
}
