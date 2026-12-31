import { parseUnit, formatUnit, multiply } from "@/domain/dynamics/units";
import { explain, type Explanation } from "./effects";
import { rate } from "./scale";
import { type Assembly, assemble } from "../assemble";
import { here, isolate, nest, occurrences, sameContent } from "../composition";
import { type Result, evaluate, unitOf } from "../evaluate";
import { BOUNDS, ModelError, fail, type Book } from "../format";
import { commonGrid } from "./grid";
import { type Signal, matches, connect } from "./exchange";
import type { Converted } from "./verify";

export type Placement = { path: string; all: boolean; id?: string; signals?: Signal[] };
type Check = { name: string; checked: number; protected: number; added: number; passing: number;
  worst: number; signal: string; sample: number; events: number };

function inspectHost(left: Result, right: Result, spacing: number, name: string) {
  const row: Check = {
    name, checked: left.tested, protected: left.passed, added: right.tested - left.tested,
    passing: right.passed, worst: 0, signal: "", sample: 0, events: left.events?.attempts.length ?? 0
  };
  const a = left.run, b = right.run;
  if ((a.times.length - 1) * spacing !== b.times.length - 1) fail("The new grid lost a parent sample.");
  for (const [id, xs] of Object.entries(a.series)) {
    const ys = b.series[id] ?? fail("The parent no longer contains " + id + ".");
    for (let i = 0; i < xs.length; ++i) {
      const x = xs[i], y = ys[i * spacing];
      const gap = Math.abs(x - y) / Math.max(1, Math.abs(x), Math.abs(y));
      if (!Number.isFinite(gap)) fail("Cannot compare a parent value at " + id + ".");
      if (gap > row.worst) Object.assign(row, { worst: gap, signal: id, sample: i });
    }
  }
  // A new child may add identically named measurements. Compare ordered
  // lists within the original owning scopes, never by display name alone.
  const oldScopes = new Set(left.readings.map(r => r.scope));
  const retained = right.readings.filter(r => oldScopes.has(r.scope));
  for (const [i, r] of left.readings.entries()) {
    const other = retained[i];
    if (!other || other.variable !== r.variable || other.scope !== r.scope || (r.pass && !other.pass))
      fail("A parent measurement changed in " + name + ". Check " + r.name + " on the new grid.");
  }
  const rules = new Map(right.timing?.map(r => [r.path, r.status]));
  for (const r of left.timing ?? []) if (r.status === "pass" && rules.get(r.path) !== "pass")
    fail("A parent timing rule no longer passes in " + name + ". Check " + r.path + ".");
  const events = (r: Result, multiplier: number) => r.events && ({
    attempts: r.events.attempts.map(e => [e.command, e.event, e.step * multiplier, e.result]),
    violations: r.events.violations.map(e => [e.step * multiplier, e.rule, e.attempt]),
    missed: r.events.missed, ok: r.events.ok
  });
  if (!sameContent(events(left, spacing), events(right, 1)))
    fail("The parent's event sequence changed in " + name + ". Review the new step separately.");
  const old = new Map(left.demands.map(d => [d.id, d]));
  for (const d of right.demands) if (!d.fits && old.get(d.id)?.fits !== false)
    fail("This installation exceeds " + d.name + " by " + (-d.margin) + " " + d.unit + ".");
  const negatives = new Set(left.negatives.map(r => r.path));
  if (right.negatives.some(r => !negatives.has(r.path))) fail("A nonnegative stock fell below zero in " + name + ".");
  return row;
}

type Contrast = {
  path: string; label: string; unit: string; reading: string;
  original: number | null; separate: number; connected: number; signal: number | null;
};
type Series = { path: string; unit: string; points: { at: number; separate: number; connected: number }[] };
function contrast(original: Result, separate: Result, connected: Result, joined: Assembly, translated: Converted) {
  const old = new Set(original.readings.map(r => r.scope));
  const scale = translated.summary.scale;
  const series: Series[] = [];
  let cursor = 0;
  const measures = separate.readings.map((r, i): Contrast => {
    const actual = connected.readings[i];
    if (!actual || actual.scope !== r.scope || actual.variable !== r.variable)
      fail("The selected signals changed a measurement address.");
    const native = !old.has(r.scope) && r.reading === "integral";
    const value = (v: number) => native ? rate(scale, v) : v;
    const unit = native && r.unit ? formatUnit(multiply(parseUnit(r.unit)!, parseUnit(scale.from + "/" + scale.to)!)) : r.unit;
    let signal = series.findIndex(s => s.path === r.variable);
    if (signal < 0 && series.length < 16) {
      const end = separate.run.times.length - 1;
      const count = Math.min(240, end);
      const points = Array.from({ length: count + 1 }, (_, k) => {
        const step = Math.round(k * end / count);
        return { at: separate.run.times[step], separate: separate.run.series[r.variable][step],
          connected: connected.run.series[r.variable][step] };
      });
      signal = series.push({ path: r.variable, unit: unitOf(joined, r.variable), points }) - 1;
    }
    return {
      path: r.variable, label: r.name, reading: r.reading, unit,
      original: old.has(r.scope) ? original.readings[cursor++].value : null,
      separate: value(r.value), connected: value(actual.value), signal: signal < 0 ? null : signal
    };
  });
  return { measures, series };
}

export function install(host: Assembly, translated: Converted, where: Placement, attribution = false) {
  const { target } = translated, { book } = target;
  const scope = here(host, where.path);
  const count = occurrences(host, scope.definition.id).length;
  const copies = where.all ? count : 1;
  const grid = commonGrid(host.book.time, book.time);
  if (host.work / (grid.originalSteps + 1) * (grid.steps + 1) > BOUNDS.samples)
    fail("Refining the parent exceeds the sample budget. Shorten its window.");
  const base = where.all || count === 1 ? structuredClone(host.book) : isolate(host, where.path);
  base.time.dt = grid.dt;
  const placed = nest(assemble(base), where.path, book, where.id);
  const separate = assemble(placed.book);
  const signals = where.signals ?? [];
  const options = matches(host, where.path, target);
  const joined = signals.length
    ? assemble(connect(separate, placed.path, options, signals))
    : separate;
  const scenarios = host.book.scenarios ?? [];
  const work = (host.work + joined.work) * (1 + scenarios.length) + (signals.length ? separate.work : 0);
  if (work > BOUNDS.studyWork) fail("Checking every parent scenario exceeds the study budget. Shorten the parent window or insert fewer copies.");
  const cases: Check[] = [];
  let explanation: Explanation | undefined;
  let data: ReturnType<typeof contrast> = { measures: [], series: [] };
  for (const exercise of [undefined, ...scenarios.map(s => s.id)]) {
    const original = evaluate(host, {}, false, false, exercise);
    const installed = evaluate(joined, {}, false, false, exercise);
    cases.push(inspectHost(original, installed, grid.host, exercise ? "Scenario " + exercise : "Parent"));
    if (!exercise) {
      const apart = signals.length ? evaluate(separate) : installed;
      data = contrast(original, apart, installed, joined, translated);
      if (attribution && signals.length && data.measures.length) {
        explanation = explain({
          path: placed.path, signals, options, separate: { model: separate, run: apart }, joined: { model: joined, run: installed },
          scale: translated.summary.scale, measures: data.measures, remaining: BOUNDS.studyWork - work
        });
      }
    }
  }
  const peak = cases.reduce((a, b) => a.worst >= b.worst ? a : b);
  const summary = {
    path: placed.path, copies, available: count, grid, work, signals: signals.length,
    parent: host.book.time, systems: joined.scopes.size, definitions: joined.book.definitions.length,
    method: base.method, sourceMethod: book.method, forcing: !!base.sampledForcing, sourceForcing: !!book.sampledForcing,
    parentCases: cases.length, measured: peak.worst, changed: peak.signal,
    checked: cases.reduce((n, c) => n + c.checked + c.added, 0),
    passing: cases.reduce((n, c) => n + c.passing, 0),
    checksBefore: cases.reduce((n, c) => n + c.checked, 0), passingBefore: cases.reduce((n, c) => n + c.protected, 0)
  };
  return { book: joined.book, summary, cases, explanation, ...data };
}

export type Installation = ReturnType<typeof install>;

// Installation constraints never invalidate a successful standalone replay.
export function tryInstall(host: Assembly, translated: Converted, where: Placement, attribution = false):
  { ok: true; result: Installation } | { ok: false; reason: string } {
  try { return { ok: true, result: install(host, translated, where, attribution) }; }
  catch (error) {
    if (!(error instanceof ModelError)) throw error;
    return { ok: false, reason: error.message };
  }
}

export function outside(book: Book) {
  return [
    (book.scenarios?.length ?? 0) > 0 && "test scenarios",
    book.family && "alternatives", book.adaptive && "measurement plan", book.recourse && "signal plan",
    book.switching && "switching settings", book.propagation && "disturbance plan"
  ].filter((s): s is string => typeof s === "string");
}
