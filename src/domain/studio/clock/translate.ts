import { formatUnit, multiply, parseUnit } from "@/domain/dynamics/units";
import { type Assembly, type Scope, assemble } from "../assemble";
import { freeName } from "../composition";
import { type Book, type Definition, type Part, fail } from "../format";
import { duration, equalityText, rate, type Scale } from "./scale";
import { equations } from "./expressions";

export type RateChange = { definition: string; original: string; material: string; before: string; after: string };
export type Changes = {
  flows: RateChange[]; delays: number; windows: number; integrals: number; contracts: number;
  gates: number; reads: number; clocks: number; commands: number; initial: number;
};

function definition(source: Assembly, scope: Scope, d: Definition, s: Scale, counts: Changes) {
  const slots = new Set(d.parts.map(p => p.id));
  const clock = freeName("clock_rate", slots);
  slots.add(clock);
  const times = equations(source, scope, s, clock);
  const names = new Map<string, string>();
  const ratio = s.from + "/" + s.to;
  const added: Part[] = [];

  for (const [i, p] of d.parts.entries()) {
    if (p.kind === "stock") p.initial = times.convert(p.initial, true);
    if (p.kind === "agent") p.rule = times.convert(p.rule);
    if (p.kind === "auxiliary") p.equation = times.convert(p.equation);
    if (p.kind !== "flow") continue;

    // Preserve the native rate at its original address, including any
    // nonnegative clip and delayed information inputs. Only the material
    // transfer integrates in the new unit. The scale itself is positive.
    const { nonNegative, equation, ...base } = p;
    const native = times.convert(equation);
    d.parts[i] = { ...base, kind: "auxiliary", equation: nonNegative ? "max(0, " + native + ")" : native };
    const id = freeName("transfer_" + p.id.slice(0, 52), slots);
    names.set(p.id, id);
    slots.add(id);
    const before = p.unit && parseUnit(p.unit);
    if (p.unit && !before) fail("Check the rate unit of " + p.name + ".");
    const unit = before ? formatUnit(multiply(before, parseUnit(ratio)!)) : undefined;
    added.push({
      id, kind: "flow", name: (p.name.slice(0, 75) + " per " + s.to).slice(0, 120),
      note: "Material transfer from " + p.id + " at " + equalityText(s) + ".",
      equation: p.id + " * " + clock, unit, nonNegative
    });
    counts.flows.push({ definition: d.id, original: p.id, material: id, before: p.unit ?? "", after: unit ?? "" });
  }

  const { gates, reads, initial } = times.changes;
  if (names.size || gates || reads) {
    const base = { id: clock, name: "Source time per " + s.to, unit: ratio, note: "Clock conversion. Keep fixed at " + equalityText(s) + "." };
    // The numerical language permits initial conditions to read constants
    // and stocks only. Keep ordinary adapters out of the tuning controls.
    added.push(initial ? { ...base, kind: "constant", value: rate(s, 1) }
      : { ...base, kind: "auxiliary", equation: times.multiplier });
    counts.clocks++;
    if (initial) counts.initial++;
  }
  d.parts.push(...added);
  counts.gates += gates;
  counts.reads += reads;
  for (const link of d.links) {
    if (link.kind === "material") {
      link.from = names.get(link.from) ?? link.from;
      link.to = names.get(link.to) ?? link.to;
    }
    if (link.delay) {
      link.delay.time = duration(s, link.delay.time);
      counts.delays++;
    }
  }
  for (const m of d.measures) {
    if (m.from !== undefined || m.until !== undefined) counts.windows++;
    if (m.from !== undefined) m.from = duration(s, m.from);
    if (m.until !== undefined) m.until = duration(s, m.until);
    if (m.reading === "integral") {
      counts.integrals++;
      if (m.min !== undefined) m.min = duration(s, m.min);
      if (m.max !== undefined) m.max = duration(s, m.max);
    }
  }
  for (const c of d.contracts ?? []) {
    if (c.timeUnit !== s.from) fail("Review the clock on " + c.name + " before conversion.");
    c.timeUnit = s.to;
    for (const row of c.rows) if ("from" in row) {
      row.from = duration(s, row.from);
      row.to = duration(s, row.to);
    }
    counts.contracts++;
  }
}

export function translate(source: Assembly, scale: Scale): { target: Assembly; changes: Changes } {
  if (source.book.time.unit !== scale.from) fail("The source time unit changed.");
  const book: Book = structuredClone(source.book);
  const changes: Changes = { flows: [], delays: 0, windows: 0, integrals: 0, contracts: 0, gates: 0, reads: 0, clocks: 0, commands: 0, initial: 0 };
  // When only the integration intervals differ, compare the same
  // definitions on the common grid. Do not add rate adapters.
  if (scale.from === scale.to) return { target: assemble(book), changes };
  const scopes = new Map([...source.scopes.values()].map(s => [s.definition.id, s]));
  for (const d of book.definitions) definition(source, scopes.get(d.id)!, d, scale, changes);
  const time = (n: number) => duration(scale, n);
  const { start, stop, dt } = book.time;
  book.time = { start: time(start), stop: time(stop), dt: time(dt), unit: scale.to };
  for (const test of book.scenarios ?? []) {
    if (test.period !== undefined) test.period = time(test.period);
    for (const command of test.commands) {
      changes.commands++;
      if ("at" in command) command.at = time(command.at);
      else if ("after" in command) command.after.delay = time(command.after.delay);
      else {
        if (command.from !== undefined) command.from = time(command.from);
        if (command.until !== undefined) command.until = time(command.until);
      }
    }
  }
  if (book.adaptive) {
    book.adaptive.horizon = time(book.adaptive.horizon);
    for (const v of book.adaptive.sensors) v.drift = rate(scale, v.drift);
  }
  if (book.recourse) {
    book.recourse.horizon = time(book.recourse.horizon);
    for (const v of book.recourse.signals) v.drift = rate(scale, v.drift);
  }
  for (const mode of book.switching?.modes ?? []) mode.hold = time(mode.hold);
  for (const load of book.propagation?.loads ?? []) {
    if (source.variables.get(load.state)?.part.kind !== "stock")
      fail("Review the disturbance coordinates before converting an internal delay state.");
    load.rate = rate(scale, load.rate);
  }
  // Alternatives own their complete, non-recursive library snapshots. The
  // enclosing schema forbids scenarios and a second library in a variant.
  for (const variant of book.family?.variants ?? [])
    variant.model = translate(assemble(variant.model), scale).target.book;
  const target = assemble(book);
  return { target, changes };
}
