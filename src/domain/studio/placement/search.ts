import type { Assembly } from "../assemble";
import { coverage, cheapest, layout, structure, type Layout } from "./structure";
import { operator, numerical, span } from "./rank";
import { prepare } from "./spec";

export function place(a: Assembly, raw: unknown) {
  const { system, spec, offers } = prepare(a, raw);
  const dual = spec.kind === "sensor";
  const n = system.states.length;
  const graph = structure(n, system.arcs, dual);
  const fine = operator(system.fine, dual), coarse = operator(system.coarse, dual);
  const check = (selected: number[]) => {
    const topology = coverage(graph, selected);
    const local = numerical(fine, coarse, selected, spec.tolerance);
    return { topology, local, eligible: topology.full && (spec.check === "structural" || local.full) };
  };
  function assess(plan: Layout) {
    const result = check(plan.selected);
    const losses = plan.selected.map((lost) => {
      const remaining = plan.selected.filter((i) => i !== lost);
      const { topology, local, eligible } = check(remaining);
      return { lost, eligible, unseen: topology.unseen, shortage: topology.shortage, matched: topology.matched,
        rank: local.rank, stable: local.stable };
    });
    return { ...plan, ...result, losses, protected: losses.length > 0 && losses.every((o) => o.eligible),
      shortfall: spec.budget === undefined ? 0 : Math.max(0, plan.price - spec.budget) };
  }
  const nodes = offers.map((_, i) => i);
  const installed = nodes.filter((i) => offers[i].status === "installed");
  const optional = nodes.filter((i) => offers[i].status === "available");
  const eligible = nodes.filter((i) => offers[i].status !== "blocked");
  const initial = assess(layout(offers, installed));
  const minimum = cheapest(graph, offers);
  const structural = minimum && assess(minimum.plan);
  const localNeeded = spec.check === "local";
  const matches = (candidate: ReturnType<typeof assess>) => candidate.eligible && (!spec.tolerate || candidate.protected);
  let selected: ReturnType<typeof assess> | undefined;
  let limited = false, visited = 0;
  const tests = new Map<number, boolean>();
  // A polynomial structural optimum is also optimal under the extra
  // constraints if it passes them. Otherwise bound the exact subset search.
  if (structural && matches(structural)) selected = structural;
  else if (structural) {
    const volume = 2 ** optional.length;
    if (optional.length > 12 || n > 18 || volume * n ** 3 > 9_000_000) limited = true;
    else {
      const bit = (index: number) => 1 << index;
      const fixed = installed.reduce((m, i) => m | bit(i), 0);
      const valid = (mask: number) => {
        const seen = tests.get(mask);
        if (seen !== undefined) return seen;
        const points = eligible.filter((i) => mask & bit(i));
        const ok = coverage(graph, points).full && (!localNeeded ||
          (span(fine, points, spec.tolerance).rank === n && span(coarse, points, spec.tolerance * 10).rank === n));
        tests.set(mask, ok);
        return ok;
      };
      const options = Array.from({ length: volume }, (_, code) => {
        let price = 0, count = 0, mask = fixed;
        optional.forEach((v, j) => { if (code & bit(j)) { price += offers[v].price; count++; mask |= bit(v); } });
        return { mask, price, count };
      });
      options.sort((a,b) => a.price - b.price || a.count - b.count || a.mask - b.mask);
      for (const { mask, price } of options) {
        if (price < structural.price) continue;
        visited++;
        if (!valid(mask)) continue;
        const positions = eligible.filter((i) => mask & bit(i));
        if (spec.tolerate && positions.some((i) => !valid(mask ^ bit(i)))) continue;
        selected = assess(layout(offers, positions));
        break;
      }
    }
  }
  const status: "budget" | "candidate" | "inspect" | "infeasible" | "unresolved" | "limit" = !selected ? limited ? "limit" : !structural ? "infeasible" : "unresolved" :
    selected.shortfall ? "budget" : localNeeded && system.uncertain.length ? "inspect" : "candidate";
  const all = selected ? undefined : assess(layout(offers, eligible));
  return { system, spec, graph, offers, initial, structural, selected, all, status,
    search: { visited, tested: tests.size, limited }, certificate: minimum?.certificate };
}

export type PlacementResult = ReturnType<typeof place>;
export type Assessment = PlacementResult["initial"];
