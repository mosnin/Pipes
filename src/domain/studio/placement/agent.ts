import { z } from "zod";
import type { Assembly } from "../assemble";
import { address, fail } from "../format";
import { placementProof } from "./proof";
import { placementId, receipt, solve } from "./record";
import { alternatives, replay } from "./replay";
import type { Assessment } from "./search";
import { placementPatch } from "./spec";

export const placementQuery = z.strictObject({
  system: z.string().regex(/^bp_[a-f0-9]{32}$/).optional(),
  view: z.enum(["summary", "request", "sites", "routes", "groups", "losses", "rank", "replay", "proof"]).default("summary"),
  spec: placementPatch.optional(), choice: z.enum(alternatives).optional(),
  expected: placementId.optional(), fraction: z.number().optional(), lost: address.optional()
});
export type PlacementQuery = z.output<typeof placementQuery>;

export async function inspectPlacement(a: Assembly, query: PlacementQuery, offset = 0, limit = 6) {
  const { view, spec, choice, fraction, lost } = query;
  if (view !== "replay" && (fraction !== undefined || lost !== undefined)) fail("Use lost and fraction with replay.");
  if (choice && !["losses", "rank", "replay"].includes(view)) fail("Specify choice for losses, rank or replay.");
  const data = solve(a, spec);
  const { system, graph, offers, initial, structural, selected, all, status, search } = data;
  const { expected, source } = await receipt(a, data);
  if (query.expected && query.expected !== expected) fail("Placement evidence changed. Read a fresh summary.");
  const page = <T>(rows: T[]) => ({ expected, total: rows.length, items: rows.slice(offset, offset + limit),
    ...(rows.length > offset + limit ? { next: offset + limit } : {}) });
  const summary = (row?: Assessment) => row && ({
    sites: row.selected.map((i) => i + 1), price: row.price, rank: row.local.rank,
    matched: row.topology.matched, unseen: row.topology.unseen.length, losses: row.losses.filter((l) => !l.eligible).length,
    ...(row.shortfall ? { shortfall: row.shortfall } : {})
  });
  const ids = (list: number[]) => list.map((i) => i + 1);
  switch (view) {
    case "summary": return { source, expected, status, states: graph.n, kind: data.spec.kind, check: data.spec.check,
      tolerate: data.spec.tolerate, time: system.time, uncertain: system.uncertain.length, drift: system.drift,
      current: summary(initial), structural: summary(structural), selected: summary(selected), all: summary(all),
      search, note: "One-based sites. Frozen open-loop estimates. Separate physical review required." };
    case "request": return { source, expected, spec: data.spec };
    case "sites": return page(system.states.map(({ path, value, scale, hidden, unit }, i) => ({
      site: i + 1, path, unit, value, scale, ...(hidden ? { lag: true } : {}), ...offers[i],
      structural: structural?.selected.includes(i), selected: selected?.selected.includes(i)
    })));
    case "routes": return page(system.arcs.map(([from, to]) => ({ from: from + 1, to: to + 1, scaled: system.fine[to][from],
      ...(system.uncertain.some(([i,j]) => i === from && j === to) ? { uncertain: true } : {}) })));
    case "groups": return page(graph.groups.map((g) => ({ sites: ids(g), requiresChannel: graph.roots.includes(g) })));
    case "proof": return { expected, lean: placementProof(data) };
  }
  const key = choice ?? (view === "replay" ? "structural" : selected ? "selected" : structural ? "structural" : "all");
  const pick = data[key];
  if (!pick) fail("Choose an available layout.");
  if (view === "replay") {
    const r = replay(a, data, key, fraction ?? .1, lost);
    return { expected, selected: ids(r.selected), delta: r.changes, observed: r.observed, largest: r.largest, fraction: r.fraction,
      converged: r.converged, invalid: r.invalid, difference: r.difference, breaches: page(r.breaches) };
  }
  if (view === "losses") return page(pick.losses.map((r) =>
    ({ lost: r.lost + 1, eligible: r.eligible, unseen: ids(r.unseen), rank: r.rank, matched: r.matched })));
  const short = pick.topology.shortage;
  return { expected, ...pick.local, unseen: ids(pick.topology.unseen),
    ...(short ? { shortage: { targets: ids(short.targets), choices: ids(short.choices) } } : {}) };
}
