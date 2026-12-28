import { createStepper, finiteDynamics } from "@/domain/dynamics/simulate";
import type { Assembly } from "../assemble";
import { fail } from "../format";
import { decimal, zero, type Q } from "../invariance/fraction";
import { slack } from "./simplex";
import type { Study } from "./study";

// Stress the chosen face using the ordinary dynamics compiler. The installed
// and proposed allocations see the same external corner and error direction.
// All other stocks start at the corner used for the face, or their lower bound
// when irrelevant. A finite trace cannot establish invariance.
export function compare(a: Assembly, s: Study, id: string) {
  const { problem: p, best } = s;
  if (!best) fail("Resolve the conflict before comparing the two plans.");
  const row = p.rows.find(r => r.id === id);
  if (!row || row.kind !== "rate") fail("Choose a stock rate condition for comparison.");
  const goal = p.spec.stocks.find(q => q.path === row.path)!;
  const edge = row.side === "upper" ? goal.hi : goal.lo;
  const corner = row.point ?? {};
  const values = Object.fromEntries(p.spec.inputs.map(q => [q.path, corner[q.path]?.approx() ?? q.lo]));
  const duration = Math.min(a.book.time.stop - a.book.time.start, 96 * a.book.time.dt);
  const trial = (x: Q[]) => {
    const settings = { ...values };
    p.design.controls.forEach((control, i) => {
      const error = decimal(control.tolerance);
      const move = row.a[i].n === 0n ? zero : row.a[i].n > 0n ? error : error.neg();
      settings[control.path] = x[i].plus(move).approx();
    });
    const run = (steps: number) => {
      const dt = duration / steps;
      const opts = { dt, method: "rk4" as const, overrides: settings };
      const engine = createStepper(a.root.graph, opts).stepper;
      if (!engine || !(dt > 0 && Number.isFinite(dt))) fail("Check the replay time and model.");
      const stocks = engine.stocks.map(path => path === goal.path ? edge :
        corner[path]?.approx() ?? p.spec.stocks.find(q => q.path === path)!.lo);
      let state = { ...engine.initial, stocks } as typeof engine.initial;
      const index = engine.stocks.indexOf(goal.path);
      const slope = finiteDynamics(engine.compiled, opts, 0).rates(stocks)[index];
      const margin = row.side === "upper" ? -slope : slope;
      if (!Number.isFinite(margin)) fail("The rate is too large for numerical replay.");
      const trace: number[] = [];
      let first: number | null = null;
      for (let i = 0; i <= steps; i++) {
        const v = state.stocks[index];
        if (!Number.isFinite(v)) fail("The numerical replay diverged. Shorten the model step.");
        trace.push(v);
        const eps = 1e-9 * Math.max(1, Math.abs(goal.lo), Math.abs(goal.hi));
        if (first === null && (v > goal.hi + eps || v < goal.lo - eps)) first = dt * i;
        if (i < steps) state = engine.step(state, {}, dt).next;
      }
      return { margin, trace, first };
    };
    const short = run(96), fine = run(192);
    const drift = Math.max(...short.trace.map((v, i) => Math.abs(v - fine.trace[i * 2])));
    const expected = slack(row, x);
    const mismatch = Math.abs(expected.approx() - fine.margin);
    const agrees = mismatch <= 1e-8 * Math.max(1, Math.abs(expected.approx()), Math.abs(fine.margin));
    return { ...fine, drift, expected, mismatch, agrees, settings };
  };
  return { id, goal, edge, duration, unit: p.timeUnit, current: trial(p.original), proposed: trial(best.values) };
}
export type Comparison = ReturnType<typeof compare>;
