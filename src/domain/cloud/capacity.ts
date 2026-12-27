import { z } from "zod";
import { calendar, type Schedule, type Station, type Step } from "./capacity-calendar";
import { pathsOf } from "./paths";
import { attemptsFor, invalid, parse, rankTasks, type Plan, type Task } from "./plan";

const positive = (max: number) => z.number().int().min(1).max(max);
const limit = z.number().int().min(0).max(1_000_000_000_000);
export const MAX_PROJECTS = 128;
export const MAX_SLOTS = 256;
const poolSchema = z.strictObject({
  kind: z.enum(["agent", "approval", "workflow", "external"]),
  role: z.string().min(1).max(48),
  min: positive(MAX_SLOTS).optional(),
  max: positive(MAX_SLOTS).optional(),
  priceMicros: limit.optional()
});
export const capacitySchema = z.strictObject({
  projects: positive(MAX_PROJECTS),
  intervalMs: z.number().int().min(0).max(86_400_000).default(0),
  maxSlots: positive(MAX_SLOTS),
  targetMs: positive(30 * 86_400_000).optional(),
  onTimePercent: positive(100).default(100),
  objective: z.enum(["cost", "wait"]).default("cost"),
  slotBudgetMicros: limit.optional(),
  pools: z.array(poolSchema).max(128).optional()
});
export type CapacitySpec = z.input<typeof capacitySchema>;
type Inputs = z.output<typeof capacitySchema>;
const key = ({ kind, role }: Station) => kind + "/" + role;
function station(t: Task): Station | undefined {
  if (t.kind === "rule" || t.kind === "merge") return;
  return { kind: t.effect === "external" ? "external" : t.kind, role: t.role };
}

/** Never collapse a human approval or an externally effective action into a read-only agent pool. */
export function stations(plan: Plan): Station[] {
  const entries = new Map<string, Station>();
  for (const task of plan.tasks) {
    const s = station(task);
    if (s) entries.set(key(s), s);
  }
  return [...entries.values()];
}

function constraints(plan: Plan, { pools = [] }: Inputs) {
  const byName = new Map(pools.map((p) => [key(p), p]));
  if (byName.size !== pools.length) invalid("Set each role limit once.");
  const result = stations(plan).map((s) => {
    const limit = byName.get(key(s));
    const min = limit?.min ?? 1, max = limit?.max ?? MAX_SLOTS;
    if (min > max) invalid("The minimum for " + s.role + " is greater than its maximum.");
    byName.delete(key(s));
    return { ...s, min, max, priceMicros: limit?.priceMicros ?? 0 };
  });
  if (byName.size) invalid("Choose roles from the selected version.");
  return result;
}

function compile(plan: Plan, roles: Station[]) {
  const paths = pathsOf(plan);
  const pools = new Map(roles.map((p, i) => [key(p), i]));
  const ranks = rankTasks(plan);
  return (stress: boolean) => paths.map((path, i): Schedule => {
    const skipped = new Set(path.skipped);
    const steps: Step[] = [];
    const service = roles.map(() => 0);
    const indexes = new Map<string, number>();
    let charges = 0, attempts = 0;
    for (const t of plan.tasks) {
      if (skipped.has(t.id)) continue;
      const id = steps.length;
      const pool = station(t);
      const pos = pool ? pools.get(key(pool))! : -1;
      const calls = !pool ? 0 : stress ? attemptsFor(t, plan.policy) : t.voteLimit ?? 1;
      const duration = Math.ceil(t.durationMs * calls * (stress ? 1.5 : 1));
      const needs = t.needs.filter((k) => !skipped.has(k));
      for (const need of needs) steps[indexes.get(need)!].children.push(id);
      steps.push({ station: pos, duration, after: needs.length, children: [], order: id, rank: !pool ? Infinity : ranks.get(t.id)! });
      if (pool) service[pos] += duration;
      indexes.set(t.id, id);
      charges += t.costMicros * calls;
      attempts += calls;
    }
    return { steps, charges, attempts, service, path: i + 1 };
  });
}

type Pool = ReturnType<typeof constraints>[number];
/**
 * Freeze a finite grid before simulating. Start at the declared floors.
 * Give the next slot to the eligible role with most service time per slot.
 * A deterministic spacing rule keeps large plans within the work bound.
 */
function designs(roles: Pool[], work: number[], max: number, steps: number) {
  const slots = roles.map((r) => r.min);
  const price = () => slots.reduce((n, s, i) => n + s * roles[i].priceMicros, 0);
  const floor = slots.reduce((s, n) => s + n, 0);
  const start = { slots: [...slots], size: floor, price: price() };
  const all = [start];
  for (let n = floor; n < max; n++) {
    let next = -1;
    for (let i = 0; i < roles.length; i++) {
      if (!work[i] || slots[i] >= roles[i].max) continue;
      if (next < 0 || work[i] / slots[i] > work[next] / slots[next] ||
        work[i] / slots[i] === work[next] / slots[next] && roles[i].priceMicros < roles[next].priceMicros)
        next = i;
    }
    if (next === -1) break;
    slots[next]++;
    all.push({ slots: [...slots], size: n + 1, price: price() });
  }
  const limit = Math.min(all.length, Math.max(2, Math.floor(131_072 / steps)));
  const grid = all.length <= limit ? all : Array.from({ length: limit }, (_, i) => all[Math.round(i * (all.length - 1) / (limit - 1))]);
  return { start, grid, possible: all.length };
}

type SlotPlan = ReturnType<typeof designs>["start"];
function assess(batch: Schedule[], slots: SlotPlan, intervalMs: number, plan: Plan, targetMs: number, required: number) {
  const { metrics, pools } = calendar(batch, slots.slots, intervalMs, plan.policy.parallelism, targetMs, plan.policy.budgetMicros);
  return {
    ...slots, ...metrics, pools,
    meets: metrics.met >= required && metrics.overBudget === 0
  };
}

type Assessed = ReturnType<typeof assess>;
function compare(a: Assessed, b: Assessed, objective: Inputs["objective"]) {
  const wait = a.queuedMs - b.queuedMs || a.p95Ms - b.p95Ms;
  const cost = a.price - b.price || a.size - b.size;
  return objective === "cost" ? cost || wait : wait || cost;
}

export function* capacitySearch(plan: Plan, raw: unknown) {
  const inputs = parse(capacitySchema, raw);
  const { projects, maxSlots, intervalMs, objective, slotBudgetMicros } = inputs;
  const targetMs = inputs.targetMs ?? plan.policy.deadlineMs;
  if (targetMs > plan.policy.deadlineMs) invalid("Use a time target within the system deadline.");
  const required = Math.ceil(projects * inputs.onTimePercent / 100);
  const pools = constraints(plan, inputs);
  const schedule = compile(plan, pools);
  const paths = schedule(false);
  const selection = Array.from({ length: projects }, (_, i) => paths[i % paths.length]);
  const work = pools.map((_, i) => selection.reduce((n, p) => n + p.service[i], 0));
  const { grid, start, possible } = designs(pools, work, maxSlots, plan.tasks.length * projects);
  const tested: Assessed[] = [];
  let overCap = 0;
  for (const candidate of grid) {
    if (candidate.size > maxSlots || slotBudgetMicros !== undefined && candidate.price > slotBudgetMicros) {
      overCap++;
      continue;
    }
    tested.push(assess(selection, candidate, intervalMs, plan, targetMs, required));
    yield tested.length;
  }
  const eligible = tested.filter((t) => t.meets);
  const winner = eligible.sort((a, b) => compare(a, b, objective))[0] ?? null;
  const nearest = winner ?? [...tested].sort((a, b) => b.met - a.met || compare(a, b, "wait"))[0] ?? null;
  const roles = pools.map((pool, i) => ({ ...pool, demandMs: work[i],
    ...(nearest ? { ...nearest.pools[i] } : { size: start.slots[i], peak: 0, serviceMs: 0, waitMs: 0, count: 0 }) }));
  // Stress outcomes are computed for the selected plan only. No reranking.
  const checks = winner && (() => {
    const shock = schedule(true);
    const heaviest = shock.map((p) => ({ p, total: p.service.reduce((n, ms) => n + ms, 0) }))
      .sort((a, b) => b.total - a.total || b.p.charges - a.p.charges || a.p.path - b.p.path)[0].p;
    function check(schedules: Schedule[]) {
      const { slots: _slots, pools: _pools, ...summary } = assess(schedules, winner!, 0, plan, targetMs, required);
      return summary;
    }
    return { burst: check(selection), path: heaviest.path, stress: check(Array<Schedule>(projects).fill(heaviest)) };
  })();
  const state = !winner ? "unmet" : checks?.burst.meets && checks.stress.meets ? "review" : "sensitive";
  const reason = start.size > maxSlots ? "The minimum per role exceeds the slot limit." :
    !tested.length ? "The role minimums exceed the reservation budget." :
    !winner && nearest?.overBudget ? "At least one path exceeds the project spending limit." :
    !winner ? "No tested allocation reached the time target within these limits." :
    state === "sensitive" ? "This allocation meets the planned load but misses a stress check." :
    "This allocation meets the planned load and both stress checks. Confirm against actual traffic.";
  const summary = nearest && (({ pools: _pools, slots: _slots, ...info }) => info)(nearest);
  return {
    method: "fleet-calendar.v1", state, reason, inputs, targetMs, required, paths: paths.length,
    represented: Math.min(paths.length, projects), minimum: start.size, minimumPrice: start.price,
    possible, tested: tested.length, overCap, qualified: eligible.length, roles,
    selected: winner ? summary : null, closest: !winner ? summary : null, checks,
    designs: tested.map(({ size, price, p95Ms, met, queuedMs, meets }) => ({ size, price, p95Ms, met, queuedMs, meets }))
  };
}
export function planCapacity(plan: Plan, input: unknown) {
  const search = capacitySearch(plan, input);
  let current = search.next();
  while (!current.done) current = search.next();
  return current.value;
}
export type CapacityReport = ReturnType<typeof planCapacity>;
