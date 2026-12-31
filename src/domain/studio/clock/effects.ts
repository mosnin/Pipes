import { type Assembly, assemble } from "../assemble";
import { orderPlan } from "../contributions/orders";
import { allocation } from "../contributions/values";
import { evaluate, type Result } from "../evaluate";
import { BOUNDS, ModelError, fail } from "../format";
import { connect, type Match, type Signal } from "./exchange";
import { rate, type Scale } from "./scale";

type Baseline = { model: Assembly; run: Result };
type Design = {
  path: string; signals: Signal[]; options: { pairs: Match[]; count: number };
  separate: Baseline; joined: Baseline; scale: Scale;
  measures: { path: string; original: number | null; reading: string }[];
  remaining: number;
};
type Stop = { ok: false; reason: string };

const maxSignals = 6;
const maxReadings = 64;

function study({ path, signals, options, separate, joined, scale, measures, remaining }: Design) {
  const n = signals.length;
  if (!n || n > maxSignals) fail("Choose one to six connections to explain their effects.");
  if (!measures.length) fail("Add a measurement to compare the connection choices.");
  const plan = orderPlan(signals.map((_, i) => String(i)), "flat");
  // Two base runs are already available. Every other connection subset
  // must be simulated. Half-step replays are all or none.
  const sets = plan.masks.length;
  const work = Math.max(separate.model.work, joined.model.work);
  const extra = (sets - 2) * work;
  const fine = 2 * sets * work;
  if (extra > remaining)
    fail("The connection combinations exceed the study budget. Use fewer signals or a smaller model.");
  const refine = extra + fine <= remaining && 2 * work <= BOUNDS.samples
    && 2 * (joined.run.run.times.length - 1) <= 20000;
  const columns = measures.slice(0, maxReadings);
  function observe(r: Result) {
    const values = columns.map((m, i) => {
      const row = r.readings[i];
      if (m.path !== row.variable || m.reading !== row.reading) fail("A measurement moved during the comparison.");
      return m.original === null && m.reading === "integral" ? rate(scale, row.value) : row.value;
    });
    const checks = r.tested, passed = r.passed, negative = r.negatives.length;
    const shortages = r.demands.filter(d => !d.fits).length;
    return { values, passed, checks, negative, shortages, held: passed !== checks || negative > 0 || shortages > 0 };
  }
  const trials = plan.masks.map(bits => {
    const mask = Number(bits);
    const active = signals.filter((_, i) => mask & (1 << i));
    const prior = mask === 0 ? separate : active.length === n ? joined : undefined;
    const a = prior?.model ?? assemble(connect(separate.model, path, options, active));
    if (a.work > work) fail("A connection subset exceeds the reserved replay budget.");
    const base = observe(prior?.run ?? evaluate(a));
    const half = refine ? observe(evaluate(a, {}, true)) : undefined;
    return { mask, base, half };
  });

  function allocate(values: number[]) {
    const { baseline, changed, delta, error, rows, pairs } = allocation(plan, values);
    return {
      baseline, changed, delta, error,
      shares: rows.map(r => ({ index: Number(r.path), alone: r.alone, share: r.contribution, min: r.min, max: r.max })),
      pairs: pairs.map(p => ({ left: Number(p.left), right: Number(p.right), value: p.value, min: p.min, max: p.max }))
    };
  }
  const effects = columns.map((_, index) => {
    const base = allocate(trials.map(t => t.base.values[index]));
    const half = refine ? allocate(trials.map(t => t.half!.values[index])) : undefined;
    const drift = half && Math.max(
      ...trials.map(t => Math.abs(t.base.values[index] - t.half!.values[index])),
      ...base.shares.map((r, i) => Math.abs(r.share - half.shares[i].share)),
      ...base.pairs.map((r, i) => Math.abs(r.value - half.pairs[i].value))
    );
    if (drift !== undefined && !Number.isFinite(drift)) fail("The refinement difference exceeds the numeric range.");
    return { index, base, half, drift };
  });
  return {
    ok: true as const, trials, effects, sets, orders: Number(plan.orders),
    signals, refined: refine, tested: sets * (refine ? 2 : 1), extraWork: extra + (refine ? fine : 0),
    held: trials.filter(t => t.base.held || t.half?.held).length,
    changedVerdicts: trials.filter(t => t.half && t.base.held !== t.half.held).length
  };
}

export type Explanation = ReturnType<typeof study> | Stop;

// An unavailable explanation must not hide the main comparison. Never
// distribute a delta over just the combinations that happened to succeed.
export function explain(design: Design): Explanation {
  try { return study(design); }
  catch (e) {
    if (!(e instanceof ModelError)) throw e;
    return { ok: false, reason: e.message };
  }
}
