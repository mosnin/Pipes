import { fail } from "../format";
import type { Explanation } from "./effects";

type Done = Extract<Explanation, { ok: true }>;
type Result = Done["effects"][number]["base"];
type Trial = Done["trials"][number]["base"];

// One measurement by position. Intentionally omit identifiers, labels,
// equations, location, system names, hashes and raw trajectories.
export function connectionPacket(e: Done, index: number) {
  const effect = e.effects[index] ?? fail("Choose a measured connection effect.");
  const n = e.signals.length;
  function values(row: Trial) {
    return [row.values[index], row.passed, row.checks, row.negative, row.shortages];
  }
  const trials = [...e.trials].sort((a, b) => a.mask - b.mask);
  function ledger(r: Result, half: boolean) {
    const runs = trials.map(t => values(half ? t.half! : t.base));
    const alone = r.shares.map(t => t.alone);
    const shares = r.shares.map(t => t.share);
    const pairs = r.pairs.map(t => t.value);
    if (![r.delta, ...runs.flat(), ...alone, ...shares, ...pairs].every(v => Number.isFinite(v) && Math.abs(v) <= 1e100))
      fail("Reduce the numeric scale before exporting to the tracker.");
    return { runs, change: r.delta, alone, shares, pairs };
  }
  return {
    format: "fabric1.connection-metrics.v1" as const, status: "hold" as const,
    external_action_authorized: false, signals: n, measure: index,
    main: ledger(effect.base, false), half: effect.half ? ledger(effect.half, true) : null,
    held: e.held, changed_verdicts: e.changedVerdicts
  };
}
