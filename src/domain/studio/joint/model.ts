import { z } from "zod";
import type { Assembly } from "../assemble";
import { address, fail, join, jointSchema, type Joint } from "../format";
import { collectLimits } from "../invariance/declarations";
import { compileFamily, type Axis } from "../invariance/model";
import { decimal, one, zero, type Q } from "../invariance/fraction";
import { at, caps, constant, scale, sum, symbols, type Poly } from "../invariance/polynomial";
import { basis, dot, zeros, type Halfspace } from "./simplex";

export const pinsSchema = z.record(address, z.number());
export type Pins = z.output<typeof pinsSchema>;
export type Face = Halfspace & {
  id: string; path: string; kind: "domain" | "initial" | "rate" | "output" | "step" | "shared" | "pin";
  side: "lower" | "upper"; name: string; unit: string;
  point?: Record<string, Q>; reserve: Q
};
type Control = Joint["controls"][number];
type Limit = Joint["limits"][number] & { owner: string };
const abs = (v: Q) => v.n < 0n ? v.neg() : v;
const parse = (source: unknown) => {
  const parsed = jointSchema.safeParse(source);
  if (!parsed.success) fail("Check the joint controls. " + parsed.error.issues.slice(0, 3)
    .map(i => i.path.join(".") + " " + i.message).join(" / "));
  return parsed.data;
};

// Mounted systems retain their own limits. Repeated definitions acquire
// independent addresses. A parent can change a price or require more margin,
// but cannot discard a mounted limit or assume a better actuator.
export function agreements(a: Assembly, draft: unknown = a.root.definition.joint) {
  const { spec, tunes, declarations } = collectLimits(a);
  const controls = new Map<string, Control>();
  const inherited: Limit[] = [];
  let euler = false;
  for (const t of tunes) controls.set(t.path, { ...t, cost: 1, tolerance: 0 });
  const include = (owner: string, plan: Joint) => {
    const seen = new Set<string>();
    for (const item of plan.controls) {
      const path = join(owner, item.path);
      if (seen.has(path)) fail("Remove the duplicate control at " + path + ".");
      seen.add(path);
      const prior = controls.get(path);
      if (prior && (prior.lo !== item.lo || prior.hi !== item.hi))
        fail("Match the installed control range at " + path + ". Use a shared limit to narrow it.");
      if (prior && prior.tolerance > item.tolerance)
        fail("Allow at least the installed tolerance at " + path + ".");
      controls.set(path, { ...item, path });
      if (controls.size > 48) fail("Use at most 48 coordinated controls including mounted systems.");
    }
    if (new Set(plan.limits.map(l => l.name)).size !== plan.limits.length)
      fail("Give each shared limit in a system its own name.");
    const limits = plan.limits.map(l => {
      const terms = Object.entries(l.factors);
      if (!terms.some(([, k]) => k !== 0)) fail("Give " + l.name + " at least one nonzero coefficient.");
      if (terms.length > 48) fail("Use up to 48 coefficients per shared limit.");
      return { ...l, owner, factors: Object.fromEntries(terms.map(([path, k]) => [join(owner, path), k])) };
    });
    if (owner) {
      inherited.push(...limits);
      if (inherited.length > 512) fail("Reduce the number of shared limits in mounted components to 512.");
      euler ||= plan.euler;
    }
    return limits;
  };
  // Deepest contracts first so enclosing tolerances may only widen.
  for (const scope of [...a.scopes.values()].sort((u,v) => v.path.length - u.path.length)) {
    if (scope.path && scope.definition.joint) include(scope.path, scope.definition.joint);
  }
  const installed = new Map(controls);
  const root = draft === undefined ? undefined : parse(draft);
  const local = root ? include("", root) : [];
  if (root && [...installed].some(([path]) => !root.controls.some(c => c.path === path)))
    fail("Keep every installed control in the plan. Choose a pin to fix a command.");
  if (!controls.size) fail("Declare a tunable setting on a component or add controls to this system.");
  const design = root ?? parse({ controls: [...controls.values()] });
  const limits = [...inherited, ...local];
  for (const l of limits) for (const path of Object.keys(l.factors))
    if (!controls.has(path)) fail("Unknown control " + path + " in " + l.name + ".");
  return { design, installed, spec, declarations, limits, euler: euler || design.euler };
}

export function compileJoint(a: Assembly, draft?: unknown, pins: Pins = {}) {
  return condition(prepareJoint(a, draft, pins));
}
export function prepareJoint(a: Assembly, draft?: unknown, pins: Pins = {}) {
  const { design, spec, limits, euler } = agreements(a, draft);
  const checked = pinsSchema.safeParse(pins);
  if (!checked.success) fail("Use finite control values for pins.");
  const { controls } = design;
  const m = compileFamily(a, spec, controls);
  return { m, design, limits, euler, pins: checked.data };
}
export type Prepared = ReturnType<typeof prepareJoint>;

// Condition only independent disturbances, never driven inputs, states or
// requirements. Retain the full-domain expression checks and cumulative caps.
export function condition(input: Prepared, ranges: ReadonlyMap<string, readonly [Q,Q]> = new Map()) {
  const { m, design, limits, euler, pins } = input;
  const spec = m.spec;
  const box = new Map(m.box);
  for (const [path, range] of ranges) {
    const axis = m.axes.get(path);
    if (!axis || axis.kind !== "input" || range[0].cmp(axis.lo) < 0 ||
      range[1].cmp(axis.hi) > 0 || range[0].cmp(range[1]) > 0)
      fail("Only narrow a declared independent input interval at " + path + ".");
    box.set(path, range);
  }
  const { controls } = design;
  const n = controls.length;
  const index = new Map(controls.map((q, i) => [q.path, i]));
  for (const id of Object.keys(pins)) if (!index.has(id)) fail("Unknown pinned control " + id + ".");
  const costs = controls.map(q => decimal(q.cost));
  const errors = controls.map(q => decimal(q.tolerance));
  const axes = controls.map(q => m.axes.get(q.path)!);
  const original = axes.map(q => q.value!);
  const rows: Face[] = [];
  const { w } = m;
  let witnesses = 0;
  const add = (row: Face) => {
    if (rows.length >= 4096) fail("More than 4,096 distinct inequalities. Split the model.");
    rows.push(row);
  };
  // The solver's first n rows are -xᵢ ≤ -(loᵢ + errorᵢ).
  for (const side of ["lower", "upper"] as const) {
    axes.forEach((q, i) => {
      const lower = side === "lower";
      add({ id: "domain/" + q.path + "/" + side, kind: "domain", path: q.path, side,
        name: q.name, unit: q.unit, a: basis(n, i, lower ? one.neg() : one),
        b: (lower ? q.lo.neg() : q.hi).minus(errors[i]), reserve: errors[i] });
    });
  }
  axes.forEach((q, i) => {
    if (!Object.hasOwn(pins, q.path)) return;
    for (const side of ["lower", "upper"] as const) {
      const sign = side === "lower" ? one.neg() : one;
      add({ id: "pin/" + q.path + "/" + side, kind: "pin", path: q.path, name: q.name, unit: q.unit,
        side, a: basis(n, i, sign), b: decimal(pins[q.path]).times(sign), reserve: zero });
    }
  });
  for (const [k, limit] of limits.entries()) {
    const coefficients = controls.map(c => decimal(limit.factors[c.path] ?? 0));
    const reserve = dot(coefficients.map(abs), errors);
    add({ id: "shared/" + k, path: limit.owner, name: limit.name, kind: "shared", unit: "",
      side: "upper", a: coefficients, b: decimal(limit.max).minus(reserve), reserve });
  }

  // Specialize the stock face first. At each exogenous corner, collect the
  // same command across all paths before charging its absolute error. This
  // avoids paying twice for a shared command with opposing contributions.
  const expand = (q: Axis, kind: Face["kind"], side: Face["side"], p: Poly) => {
    const id = kind + "/" + q.path + "/" + side;
    const ids = symbols(p).filter(k => !index.has(k));
    const count = 2 ** ids.length;
    if ((w.corners += count) > caps.corners) fail("Too many local corners for a joint analysis.");
    const terms = [...p].map(([key, c]) => {
      let column = -1;
      const factors: string[] = [];
      for (const symbol of key ? key.split("*") : []) {
        const j = index.get(symbol);
        if (j === undefined) factors.push(symbol);
        else if (column >= 0) fail("Two controls multiply at " + id + ". Fix one as a constant or use simulation.");
        else column = j;
      }
      return { column, factors, c };
    });
    w.add(count * (n + ids.length + 1 + terms.reduce((v, t) => v + t.factors.length + 1, 0)));
    const ranges = ids.map(k => box.get(k) ?? fail("Supply the range of " + k + "."));
    const active = new Map<string, Face>();
    for (let mask = 0; mask < count; mask++) {
      const corner = new Map(ids.map((k, j) => [k, ranges[j][(mask >> j) & 1]]));
      const a = zeros(n);
      let offset = zero;
      for (const term of terms) {
        let v = term.c;
        for (const k of term.factors) v = v.times(corner.get(k)!);
        if (term.column < 0) offset = offset.plus(v);
        else a[term.column] = a[term.column].plus(v);
      }
      const normal = a.join(",");
      const reserve = dot(a.map(abs), errors);
      const b = offset.neg().minus(reserve);
      const prior = active.get(normal);
      if (prior && prior.b.cmp(b) <= 0) continue;
      if (!prior) {
        if (active.size + rows.length >= 4096) fail("More than 4,096 distinct inequalities. Split the model.");
        witnesses += normal.length + id.length + ids.reduce((s, k) => s + k.length + 1, 0);
        if (witnesses > 2_000_000) fail("Too many joint witnesses. Check a smaller assembly.");
      }
      const rate = kind === "rate";
      const unit = rate ? (q.unit || "1") + "/" + m.timeUnit : q.unit;
      active.set(normal, { id: id + "/" + mask, path: q.path, name: q.name, kind, side, unit, a, b,
        point: Object.fromEntries(corner), reserve });
    }
    for (const row of active.values()) add(row);
  };
  for (const q of m.axes.values()) {
    if (q.kind !== "stock" && q.kind !== "output") continue;
    for (const side of ["lower", "upper"] as const) {
      const lower = side === "lower", edge = lower ? q.lo : q.hi;
      const out = (p: Poly) => lower ? scale(p, one.neg(), w) : p;
      const kind = q.kind === "stock" ? "initial" : "output";
      const value = (kind === "output" ? m.expressions : m.initial).get(q.path)!;
      expand(q, kind, side, out(sum(value, constant(edge), w, true)));
      if (q.kind !== "stock") continue;
      const face = at(m.rates.get(q.path)!, q.path, edge, w);
      expand(q, "rate", side, out(face));
      // The opposite face is exactly one stock width away. Multi-affinity
      // also puts the extrema of the forward Euler image at these corners.
      if (euler) expand(q, "step", side, sum(scale(out(face), m.step.neg(), w), constant(q.hi.minus(q.lo)), w, true));
    }
  }
  return { rows, axes, costs, original, design, spec, pins, euler, step: m.step, timeUnit: m.timeUnit,
    work: { corners: w.corners, expansion: w.used }, limits };
}
export type Problem = ReturnType<typeof compileJoint>;
