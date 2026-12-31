import { fail } from "../../format";
import type { Path, Table, World } from "./model";

type Rule = { seen: string; action: string };
type Summary = { perfect: number | null; rules: Rule[]; selected: Path[] };
type Failure = {
  cost: null;
  reason: "empty_domain" | "resource_limit" | "observation_conflict";
  obstruction: { seen: string; turn: number; histories: string[] };
};
export type Solution = Summary & (Failure | { cost: number; reason: "guaranteed" });

type Row = { world: World; candidates: Path[] };
function partition(rows: Row[], length: number) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const prefix = row.world.seen.slice(0, length);
    const group = groups.get(prefix);
    if (group) group.push(row);
    else groups.set(prefix, [row]);
  }
  return groups;
}

/**
 * Keep action prefixes from which a causal completion exists. At the last
 * tick the successful words are given. At each earlier tick a word must
 * survive in EVERY refinement of the observation, with a common action
 * history up to and including that tick. Later choices can differ. This is
 * an intersection of finite languages, independent of Pro's recursive
 * branch-and-bound search.
 */
function viable(table: Table, ceiling: number) {
  const rows = table.worlds.map(world => ({
    world, candidates: world.paths.filter(p => p.allowed && p.cost <= ceiling)
  }));
  for (let n = table.turns.length; n; n--) {
    for (const [seen, group] of partition(rows, n)) {
      const counts = new Map<string, number>();
      for (const row of group) {
        for (const key of new Set(row.candidates.map(p => p.actions.slice(0, n))))
          counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      for (const row of group) {
        row.candidates = row.candidates.filter(p => counts.get(p.actions.slice(0, n)) === group.length);
        if (!row.candidates.length)
          return { obstruction: { seen, turn: table.turns[n - 1], histories: group.map(r => r.world.outside) } };
      }
    }
  }
  return { rows };
}

function witness(rows: Row[], turns: number[]) {
  const rules: Rule[] = [];
  // Each group starts with a common past. Lexicographic ties choose a
  // reproducible response without consulting a hidden history.
  for (const i of turns.keys()) {
    for (const [seen, group] of partition(rows, i + 1)) {
      const action = group[0].candidates.map(p => p.actions[i]).sort()[0];
      rules.push({ seen, action });
      for (const row of group) {
        row.candidates = row.candidates.filter(p => p.actions[i] === action);
        if (!row.candidates.length) fail("The common action lost a required response.");
      }
    }
  }
  return { rules, selected: rows.map(row => row.candidates[0]) };
}

export function solve(table: Table): Solution {
  const costs = new Set<number>();
  let perfect = 0;
  for (const w of table.worlds) {
    const eligible = w.paths.filter(p => p.allowed);
    if (!eligible.length) return {
      cost: null, perfect: null, rules: [], selected: [],
      reason: w.paths.length ? "resource_limit" : "empty_domain",
      obstruction: { seen: w.seen, turn: table.turns.at(-1)!, histories: [w.outside] }
    };
    perfect = Math.max(perfect, Math.min(...eligible.map(p => p.cost)));
    for (const p of eligible) costs.add(p.cost);
  }
  // Feasibility is monotone in the spend ceiling. Only observed path
  // prices can be optimal. At most 64 complete orders need pricing.
  const prices = [...costs].filter(c => c >= perfect).sort((a, b) => a - b);
  let lo = 0, hi = prices.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (viable(table, prices[mid]).rows) hi = mid;
    else lo = mid + 1;
  }
  const best = viable(table, prices[lo]);
  if (!best.rows) return {
    cost: null, perfect, reason: "observation_conflict", obstruction: best.obstruction, rules: [], selected: []
  };
  return { cost: prices[lo], perfect, reason: "guaranteed", ...witness(best.rows, table.turns) };
}

export function boundsWitness(result: Solution) {
  if (result.cost === null) fail("Only a complete response has a policy witness.");
  return {
    schema: "systems.bounds.result.v1", status: "hold", externalActionAuthorized: false,
    scope: "supplied_success_paths", maxWork: 1_000_000, solution: "optimal", reason: "guaranteed",
    perfectLowerBound: result.perfect, worstCost: result.cost,
    policy: result.rules.map(({ seen, action }) => ({ seen: [...seen], action }))
  };
}
