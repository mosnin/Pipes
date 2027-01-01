import type { Assembly } from "../assemble";
import { evaluate } from "../evaluate";
import { BOUNDS, fail } from "../format";
import { numerical, operator } from "./rank";
import type { PlacementResult } from "./search";

export const alternatives = ["initial", "structural", "selected", "all"] as const;
export type Alternative = typeof alternatives[number];

/** Replay an actual signed perturbation of the visible physical stocks.
 * Hidden memories cannot be set externally. The simulation retains full
 * nonlinearity and compares both grid sizes at coincident times. */
export function replay(a: Assembly, study: PlacementResult, choice: Alternative, fraction: number, lost?: string) {
  const { system, spec } = study;
  const pick = study[choice];
  if (spec.kind !== "sensor") fail("A sensing replay needs a sensor layout.");
  if (!pick) fail("Choose an available layout.");
  if (!Number.isFinite(fraction) || Math.abs(fraction) < 1e-6 || Math.abs(fraction) > 1)
    fail("Use a nonzero signed fraction between 0.000001 and 1 in magnitude.");
  const { states, tick } = system;
  const selected = pick.selected.filter((i) => states[i].path !== lost);
  if (lost !== undefined && selected.length === pick.selected.length) fail("Remove an installed sensor in that layout.");
  if (!selected.length) fail("Keep at least one working gauge for the replay.");
  const { witness } = numerical(operator(system.fine, true), operator(system.coarse, true), selected, spec.tolerance);
  if (!witness) fail("There is no unresolved direction for this set of sensors.");
  const { start, stop, dt } = a.book.time;
  const count = Math.round((stop - start) / dt);
  if (tick >= count) fail("Choose an operating point before the last sample.");
  if (count * 2 > 20000 || a.work * 2 > BOUNDS.samples || a.work * 6 > BOUNDS.studyWork)
    fail("Shorten the horizon before running four simulations.");
  if (states.some((s, i) => s.hidden && Math.abs(witness[i]) > 1e-7))
    fail("This direction includes hidden delay memory. It cannot be injected as a stock change.");
  const visible = states.flatMap((s, i) => s.hidden ? [] : [i]);
  const changes = Object.fromEntries(visible.filter((i) => Math.abs(witness[i]) > 1e-12).map((i) =>
    [states[i].path, witness[i] * states[i].scale * fraction]));
  function trial(fine: boolean) {
    const first = tick * (fine ? 2 : 1);
    const baseline = evaluate(a, spec.settings, fine);
    const changed = evaluate(a, spec.settings, fine, false, undefined, { step: first, changes });
    const times = baseline.run.times.slice(first);
    const curves = visible.map((i) => {
      const { path, scale } = states[i];
      const before = baseline.run.series[path];
      const delta = changed.run.series[path].slice(first).map((x, k) => (x - before[k + first]) / scale);
      if (delta.some((v) => !Number.isFinite(v))) fail("Rescale the physical change and try again.");
      return { index: i, delta, seen: selected.includes(i), peak: delta.reduce((m,v) => Math.max(m, Math.abs(v)), 0) };
    });
    const peak = (only: boolean) => Math.max(...curves.filter((r) => !only || r.seen).map((r) => r.peak));
    const breaches = changed.readings.flatMap((r,i) => r.pass === false && baseline.readings[i]?.pass === true ?
      [{ index: i, name: r.name, path: r.variable, value: r.value, unit: r.unit }] : []);
    return { times, curves, observed: peak(true), largest: peak(false), breaches,
      invalid: !!(baseline.negatives.length || changed.negatives.length) };
  }
  const coarse = trial(false), fine = trial(true);
  let difference = 0;
  coarse.curves.forEach((r,i) => r.delta.forEach((value,k) => {
    difference = Math.max(difference, Math.abs(value - fine.curves[i].delta[k * 2]));
  }));
  const mismatch = coarse.breaches.map((r) => r.index).join() !== fine.breaches.map((r) => r.index).join();
  const converged = difference <= 1e-8 + .01 * fine.largest && !mismatch;
  return { choice, lost, fraction, changes, selected, difference, converged, step: dt / 2,
    ...fine, invalid: fine.invalid || coarse.invalid };
}

export type PlacementReplay = ReturnType<typeof replay>;
