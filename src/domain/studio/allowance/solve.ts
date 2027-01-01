import type { Assembly, Scope } from "../assemble";
import { reservationEngine, type Demand } from "../capacity";
import { fail, join, MAX_QUANTITY } from "../format";

export type Query = {
  pool: string;
  path: string;
  copies: "one" | "definition";
  change: "replace" | "increase";
  ask?: number;
};

// A resolved projection has no equations, workspace metadata or executable code.
// Parent indices avoid repeating a deep address for each descendant.
export type Part = {
  parent: number; slot: string; definition: string;
  own: number | null; exclusive: boolean; selected: boolean;
};
export type Plan = {
  request: Query; definition: string; unit: string; limit: number;
  parts: Part[];
};

export function project(a: Assembly, pool: Demand, request: Query): Plan {
  const focus = a.scopes.get(request.path) ?? fail("Choose an installed system.");
  if (pool.id !== request.pool) fail("Choose the resource to study.");
  if (request.ask !== undefined && (!Number.isInteger(request.ask) || request.ask < 0 || request.ask > MAX_QUANTITY))
    fail("Ask for a whole number of units between 0 and " + MAX_QUANTITY + ".");
  const definition = focus.definition.id;
  const shares = new Map(pool.shares.map(row => [row.path, row]));
  const parts: Part[] = [];
  function visit(s: Scope, parent: number, slot: string) {
    const selected = request.copies === "definition" ? s.definition.id === definition : s.path === request.path;
    const cut = selected && request.change === "replace";
    const r = shares.get(s.path) ?? fail("Missing resource row.");
    const index = parts.length;
    parts.push({
      parent, slot, definition: s.definition.id, selected,
      own: cut ? 0 : r.declared ? r.own : null,
      exclusive: !cut && r.mode === "exclusive"
    });
    if (!cut) for (const [id, child] of s.children) visit(child, index, id);
  }
  visit(a.root, -1, "");
  return {request, definition, limit: pool.limit, unit: pool.unit, parts};
}

export function paths(parts: Part[]) {
  const names: string[] = [];
  for (const p of parts) names.push(p.parent === -1 ? "" : join(names[p.parent], p.slot));
  return names;
}

// A line represents fixed + copies * x. Only the largest fixed amount
// at a given slope can affect a maximum. Do not discard a smaller slope
// just because it loses at the current setting.
type Lines = Map<number, number>;

function raise(out: Lines, k: number, b: number) {
  if (b > (out.get(k) ?? -1)) out.set(k, b);
}

function envelope(parts: Part[], limit: number) {
  const children: (Lines | undefined)[] = [];
  for (let i = parts.length - 1; i >= 0; --i) {
    const p = parts[i], local = new Map<number, number>();
    for (const [k,b] of children[i] ?? [[0,0]]) local.set(k + Number(p.selected), b + p.own!);
    children[i] = undefined;
    if (i === 0) {
      return [...local].sort(([a],[b]) => a - b).map(([copies, fixed]) => ({
        copies, fixed, maximum: !copies || fixed > limit ? null : Math.floor((limit - fixed) / copies)
      }));
    }
    const prior = children[p.parent];
    if (!prior) children[p.parent] = local;
    else if (parts[p.parent].exclusive) {
      for (const [k,b] of local) raise(prior, k, b);
    } else {
      const sum = new Map<number, number>();
      for (const [k,b] of local) for (const [l,c] of prior) raise(sum, k+l, b+c);
      children[p.parent] = sum;
    }
  }
  return fail("Empty installation.");
}

export type Point = {
  amount: number; peak: number; fixed: number; copies: number;
  fits: boolean; contributors: number[];
};

// Re-evaluate a concrete setting independently of the coefficient table.
// A concurrent group takes every child. A maximum takes just one winner,
// breaking ties in installation order. The witness includes each own charge
// once, even if several exclusive subtrees have equal peaks.
function replay(plan: Plan, amount: number): Point {
  const {limit, parts} = plan;
  const {combine} = reservationEngine();
  const children = parts.map((): number[] => []);
  parts.forEach((p, i) => { if (i) children[p.parent].push(i); });
  const chosen = parts.map((): number[] => []);
  function reduce(i: number): [number, number] {
    const p = parts[i];
    const own = p.own! + (p.selected ? amount : 0);
    let peak = 0, bounded = 0;
    for (const j of children[i]) {
      const [total, check] = reduce(j);
      bounded = combine(limit, bounded, check, Number(p.exclusive));
      if (!p.exclusive) { chosen[i].push(j); peak += total; }
      else if (!chosen[i].length || total > peak) { chosen[i] = [j]; peak = total; }
    }
    // At the first rejected unit a leaf can exceed Int32. Never pass
    // an out-of-range amount across the Wasm ABI.
    const leaf = own > MAX_QUANTITY ? -1 : combine(limit, 0, own, 0);
    const result = combine(limit, leaf, bounded, 0);
    if (result !== (peak + own > limit ? -1 : peak + own))
      fail("Reservation engines disagree at the proposed setting.");
    return [peak + own, result];
  }
  const [peak, bounded] = reduce(0);
  const contributors: number[] = [];
  let fixed = 0, copies = 0;
  function collect(i: number) {
    const p = parts[i];
    if (p.own || p.selected) contributors.push(i);
    fixed += p.own!;
    copies += Number(p.selected);
    chosen[i].forEach(collect);
  }
  collect(0);
  if (fixed + copies * amount !== peak) fail("The witness does not account for the peak.");
  return {amount, peak, fixed, copies, fits: bounded >= 0, contributors};
}

export function solve(plan: Plan) {
  const {limit, parts, request} = plan;
  const targets = parts.flatMap((p,i) => p.selected ? [i] : []);
  const missing = parts.flatMap((p,i) => p.own === null ? [i] : []);
  if (!targets.length) fail("The selection has no installed copies.");
  // A missing declaration outside a new contract is not a zero.
  if (missing.length) return {
    state: "incomplete" as const, targets, missing, terms: [],
    maximum: null, accepted: null, rejected: null, probe: null
  };

  const terms = envelope(parts, limit);
  const blocked = terms.some(t => t.fixed > limit);
  const bounds = terms.flatMap(t => t.maximum === null ? [] : [t.maximum]);
  if (!blocked && !bounds.length) fail("Missing allowance constraint.");
  const maximum = blocked ? null : Math.min(...bounds);

  function point(value: number) {
    const r = replay(plan, value);
    const predicted = Math.max(...terms.map(t => t.fixed + value * t.copies));
    if (r.peak !== predicted || r.fits !== (maximum !== null && value <= maximum))
      fail("Envelope and installed demands disagree. Stop and inspect the resource rules.");
    return r;
  }
  const accepted = maximum === null ? null : point(maximum);
  const rejected = point(maximum === null ? 0 : maximum + 1);
  const probe = request.ask === undefined ? null : point(request.ask);
  return {state: blocked ? "blocked" as const : "bounded" as const,
    targets, missing, terms, maximum, accepted, rejected, probe};
}

export type Result = ReturnType<typeof solve>;
