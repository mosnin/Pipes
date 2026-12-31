import { tradeoffs } from "./tradeoffs";
import type { Dispatch } from "../dispatch";
import { tableFor, boundsPacket, type Pricing } from "./model";
import { solve, boundsWitness, type Solution } from "./solve";

function trace(result: Solution) {
  return {
    cost: result.cost, perfect: result.perfect, reason: result.reason,
    gap: result.cost === null || result.perfect === null ? null : result.cost - result.perfect
  };
}

/** Compare confirmed schedules with an explicit optimistic bound. No
 * optimistic path is included in the policy, certificate or system file. */
function test(d: Dispatch, control: number[], terms: Pricing) {
  const table = tableFor(d.game, control, terms);
  const result = solve(table);
  const optimistic = d.game.outcomes.includes("unknown")
    ? solve(tableFor(d.game, control, terms, true)).cost : result.cost;
  return { table, result, point: {
    ...trace(result), optimistic,
    status: result.cost !== null ? "covered" : optimistic === null ? "infeasible" : "unresolved"
  } };
}

export function reportingStudy(d: Dispatch, input: Pricing) {
  const { table, result, point } = test(d, d.control, input);
  const { terms, turns, worlds } = table;
  // At freeTurns - 1, no outside report can arrive in time. Later
  // deliveries are equivalent over this horizon.
  const delays = turns.map((_, delay) => ({
    delay, ...test(d, d.control, { ...terms, delay }).point
  }));
  // Keep reservations fixed. Prefer smaller assignments, then lower
  // worst cost, then a longer delay margin at that price.
  const { options, frontier } = tradeoffs(d.plan.options.map(({ turns: control }) => {
    if (control.join() === table.control.join()) return { control, ...point, table };
    const other = test(d, control, terms);
    return { control, ...other.point, table: other.table };
  }));
  const latest = delays.filter(row => row.cost !== null).at(-1)?.delay;
  const rows = worlds.map((world, i) => {
    const path = result.selected[i];
    const allowed = world.paths.filter(p => p.allowed);
    return {
      outside: world.outside, seen: world.seen, passing: world.paths.length, allowed: allowed.length,
      floor: allowed.length ? Math.min(...allowed.map(p => p.cost)) : null,
      ...(path ? { order: path.order, index: path.index, cost: path.cost, load: path.load, changes: path.changes } : {})
    };
  });
  const summary = {
    ...point, control: table.control, reserved: d.outside, terms, fixed: d.game.fixed, turns,
    streams: d.streams, ids: d.ids, verified: d.verified, paired: d.paired, overlap: d.exposure,
    unknown: d.game.outcomes.filter(x => x === "unknown").length,
    histories: worlds.length, latest: latest ?? null, recommendation: options.find(o => o.cost !== null) ?? null,
    ...(result.cost === null ? { obstruction: result.obstruction } : {})
  };
  return { table, result, summary, rows, options, frontier, delays };
}
export type ReportingStudy = ReturnType<typeof reportingStudy>;

export function reportingBundle(d: Dispatch, report: ReportingStudy, study?: string) {
  const { summary, result, table, delays, options, frontier, rows } = report;
  return {
    schema: "fabric1.reporting.v1", status: "hold", externalActionAuthorized: false,
    ...(study ? { study } : {}),
    game: d.game, cadence: d.cadence, summary, histories: rows, delays, options, frontier,
    packet: boundsPacket(table), witness: result.cost === null ? null : boundsWitness(result)
  };
}
