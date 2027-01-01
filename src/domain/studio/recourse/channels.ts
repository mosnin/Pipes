import type { Assembly } from "../assemble";
import { fail, recourseSchema, type Recourse } from "../format";
import { decimal, type Q } from "../invariance/fraction";
import { prepareJoint, type Prepared } from "../joint/model";

export const caps = { states: 32, totalStates: 192, settings: 47, rows: 4096, totalRows: 32768 };
export type Channel = {
  path: string; name: string; unit: string; cuts: Q[]; error: Q; drift: Q; fee: Q;
  lo: Q; hi: Q; radius: Q; seenBy: string[]
};
export type Bin = { path: string; index: number; lo: Q; hi: Q };
export type Cell = { key: string; bins: Bin[] };
export type Setup = { plan: Recourse; prepared: Prepared; channels: Channel[]; budget?: Q };
export function prepare(a: Assembly, source: unknown = a.book.recourse): Setup {
  const value = recourseSchema.safeParse(source);
  if (!value.success) fail("Check the signal plan. " + value.error.issues.slice(0, 3)
    .map(i => i.path.join(".") + " " + i.message).join(" / "));
  const plan = value.data;
  const prepared = prepareJoint(a);
  const paths = new Set(prepared.design.controls.map(c => c.path));
  if (paths.size > caps.settings) fail("Use at most 47 controls in a signal plan.");
  for (const path of Object.keys(plan.spans)) if (!paths.has(path)) fail("Unknown command span at " + path + ".");
  const used = new Set<string>();
  const channels = plan.signals.map(signal => {
    const { path, seenBy } = signal;
    const q = prepared.m.axes.get(path);
    if (!q || q.kind !== "input") fail("Choose a declared independent disturbance at " + path + ".");
    if (used.has(path)) fail("Combine the thresholds for " + path + " into one channel.");
    used.add(path);
    if (new Set(seenBy).size !== seenBy.length || seenBy.some(k => !paths.has(k)))
      fail("Choose distinct installed controls for " + path + ".");
    const cuts = signal.cuts.map(decimal);
    if (cuts.some((v, i) => v.cmp(cuts[i-1] ?? q.lo) <= 0 || v.cmp(q.hi) >= 0))
      fail("Use increasing thresholds strictly inside the range of " + path + ".");
    const error = decimal(signal.error), drift = decimal(signal.drift);
    const radius = error.plus(drift.times(decimal(plan.horizon)));
    return { path, seenBy, name:q.name, unit:q.unit, lo:q.lo, hi:q.hi, cuts, radius, error, drift, fee:decimal(signal.fee) };
  });
  return { plan, prepared, channels, budget: plan.budget === undefined ? undefined : decimal(plan.budget) };
}

// An observation at the cut uses the lower bin. The closures on either side
// overlap to cover independent read error and drift over the whole horizon.
// This is exact for the declared closed-box decision game with independent
// channels. Equality at an otherwise open observation edge follows by continuity.
export function partition(channels: Channel[]): Cell[] {
  let cells: Cell[] = [{ key: "c", bins: [] }];
  for (const channel of channels) {
    const { path, lo, hi, cuts, radius } = channel;
    if (cells.length * (cuts.length + 1) > caps.states) fail("Use at most 32 combinations of signal bins.");
    cells = cells.flatMap(c => Array.from({length:cuts.length+1}, (_, i) => {
      const left = i === 0 ? lo : cuts[i-1].minus(radius);
      const right = i === cuts.length ? hi : cuts[i].plus(radius);
      const bin = { path, index:i, lo:left.cmp(lo) > 0 ? left : lo, hi:right.cmp(hi) < 0 ? right : hi };
      return { key:c.key+i, bins:[...c.bins, bin] };
    }));
  }
  return cells;
}

export function visible(channels: Channel[], path: string) {
  return channels.filter(c => c.seenBy.includes(path));
}
export function observationKey(cell: Cell, sensors: Channel[]) {
  return sensors.map(c => cell.bins.find(b => b.path === c.path)!.index).join("") || "*";
}
