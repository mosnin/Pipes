import { z } from "zod";
import { fail } from "../../format";
import { openTurns, type Game } from "../authority";

// A delay of zero delivers an outside turn before the next decision. A
// nonzero delay adds that many full turns. No report about the fixed prefix
// is needed, and the dispatcher remembers its own actions.
const price = z.number().int().min(0).max(1_000_000);
const vector = z.array(price).min(2).max(4);
const total = z.number().int().min(0).max(23_000_000);
export const reportingSchema = z.strictObject({
  delay: z.number().int().min(0).max(12).default(0),
  prices: vector.optional(),
  change: price.default(0),
  budget: total.optional(),
  changes: z.number().int().min(0).max(11).optional(),
  capacity: z.strictObject({ loads: vector, change: price.default(0), limit: total }).optional()
});
export type Pricing = z.input<typeof reportingSchema>;
export type Terms = z.output<typeof reportingSchema> & { prices: number[] };
export type Path = {
  index: number;
  order: string;
  outside: string;
  actions: string;
  cost: number;
  changes: number;
  counts: number[];
  load: number;
  allowed: boolean;
};
export type World = { outside: string; seen: string; paths: Path[] };
export type Table = { turns: number[]; control: number[]; terms: Terms; worlds: World[] };

export const symbol = (lane: number) => String.fromCharCode(65 + lane);

export function termsFor(game: Game, pricing: Pricing): Terms {
  const parsed = reportingSchema.parse(pricing);
  const prices = parsed.prices ?? Array.from({ length: game.width }, () => 1);
  if (prices.length !== game.width || (parsed.capacity && parsed.capacity.loads.length !== game.width))
    fail("Enter one price and, when using capacity, one load for every stream.");
  return { ...parsed, prices };
}

function charge(word: number[], terms: Terms) {
  const counts = terms.prices.map(() => 0);
  let changes = 0;
  for (const [i, lane] of word.entries()) {
    counts[lane]++;
    if (i && lane !== word[i - 1]) changes++;
  }
  const sum = (values: number[], extra: number) =>
    counts.reduce((s, n, i) => s + n * values[i], changes * extra);
  const cost = sum(terms.prices, terms.change);
  const load = terms.capacity ? sum(terms.capacity.loads, terms.capacity.change) : 0;
  const allowed = cost <= (terms.budget ?? Infinity) && changes <= (terms.changes ?? Infinity)
    && (!terms.capacity || load <= terms.capacity.limit);
  return { counts, changes, cost, load, allowed };
}

/** Include every outside history, even if no passing path remains. Each
 * successful order is listed once. Indices use the schedule generator's
 * least-significant-first numbering after the fixed start. */
export function tableFor(game: Game, control: number[], pricing: Pricing, hopeful = false): Table {
  const turns = openTurns(game);
  if (!turns.length) fail("Leave at least one turn open to test reporting.");
  const owned = new Set(control);
  if (owned.size !== control.length || control.some(t => !turns.includes(t)))
    fail("Choose distinct dispatcher turns after the fixed start.");
  const terms = termsFor(game, pricing);
  const groups = new Map<string, World>();
  for (const [index, verdict] of game.outcomes.entries()) {
    const lanes = turns.map((_, i) => Math.floor(index / game.width ** i) % game.width);
    const outside = turns.map((t, i) => owned.has(t) ? "-" : symbol(lanes[i])).join("");
    const seen = turns.map((_, i) => outside[i - 1 - terms.delay] ?? "-").join("");
    const row = groups.get(outside) ?? { outside, seen, paths: [] as Path[] };
    groups.set(outside, row);
    if (verdict !== "pass" && !(hopeful && verdict === "unknown")) continue;
    const word = [...game.fixed, ...lanes];
    const actions = turns.map((t, i) => owned.has(t) ? symbol(lanes[i]) : "-").join("");
    row.paths.push({ index, order: word.map(symbol).join(""), outside, actions, ...charge(word, terms) });
  }
  return { turns, terms, control: turns.filter(t => owned.has(t)), worlds: [...groups.values()] };
}

export function atDelay(table: Table, delay: number): Table {
  if (delay === table.terms.delay) return table;
  const blank = "-".repeat(delay + 1);
  return {
    ...table, terms: { ...table.terms, delay },
    worlds: table.worlds.map(w => ({ ...w, seen: (blank + w.outside).slice(0, w.outside.length) }))
  };
}

/** Systems Pro solves only the supplied success paths. Packet labels have
 * one ASCII character per tick. The first resource is the objective. */
export function boundsPacket({ terms, worlds }: Table) {
  const capacity = terms.capacity;
  const weights = capacity && [0, capacity.change, ...capacity.loads];
  return {
    schema: "systems.bounds.v2" as const,
    limits: [terms.budget ?? 23_000_000, terms.changes ?? 11, ...terms.prices.map(() => 12)],
    coupled: capacity && weights?.some(Boolean) ? [{ weights, limit: capacity.limit }] : [],
    worlds: worlds.map(w => ({
      seen: [...w.seen],
      paths: w.paths.map(p => ({ actions: [...p.actions], usage: [p.cost, p.changes, ...p.counts] }))
    }))
  };
}
