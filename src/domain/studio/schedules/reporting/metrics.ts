import type { Dispatch } from "../dispatch";
import type { ReportingStudy } from "./study";

/** Deliberately separate from the review bundle. No user strings, IDs,
 * notes or command payloads. The private file retains numeric outcomes so
 * an independent reader can reprice all words and recheck causality. */
export function reportingMetrics(d: Dispatch, report: ReportingStudy) {
  const { table, summary, frontier, result, delays } = report;
  const { terms, turns } = table;
  const mask = (grant: number[]) => turns.reduce((value, t, i) => value + (grant.includes(t) ? 2 ** i : 0), 0);
  const best = summary.recommendation;
  return {
    format: "fabric1.reporting-metrics.v1", status: "hold", externalActionAuthorized: false,
    ledger: {
      fixed: d.game.fixed, slots: d.game.slots,
      outcomes: d.game.outcomes.map(v => v === "pass" ? 1 : v === "unknown" ? 2 : 0),
      designs: d.ids, paired: Number(d.paired), verified: Number(d.verified), overlap: d.exposure,
      control: mask(table.control), reserved: mask(d.outside), delay: terms.delay,
      prices: terms.prices, change: terms.change, budget: terms.budget ?? -1, switches: terms.changes ?? -1,
      loads: terms.capacity?.loads ?? [], extraLoad: terms.capacity?.change ?? 0,
      capacity: terms.capacity?.limit ?? -1,
      cost: summary.cost ?? -1, perfect: summary.perfect ?? -1, optimistic: summary.optimistic ?? -1,
      reason: { guaranteed: 0, empty_domain: 1, resource_limit: 2, observation_conflict: 3 }[summary.reason],
      delays: delays.map(row => row.cost ?? -1),
      selected: result.selected.map(row => row.index),
      recommendation: best ? [mask(best.control), best.cost, best.through] : [],
      frontier: frontier.map(row => [mask(row.control), row.cost, row.through])
    }
  };
}
