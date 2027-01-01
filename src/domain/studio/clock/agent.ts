import { z } from "zod";
import { parse } from "@/domain/cloud/plan";
import type { Assembly } from "../assemble";
import { address, fail, identifier } from "../format";
import { reviewClock, reviewedBook } from "./record";
import { connectionPacket } from "./tracking";
import { signal } from "./exchange";
import { scaleSchema } from "./scale";

const placement = z.strictObject({
  child: z.string().min(1).max(128),
  path: z.union([address, z.literal("")]).default(""),
  all: z.boolean().default(false), id: identifier.optional(),
  signals: z.array(signal).min(1).max(16).optional(),
  equality: scaleSchema.shape.equality
});
const request = z.union([scaleSchema, placement]);
const expected = z.string().regex(/^fct_[a-f0-9]{64}$/);
const view = z.strictObject({
  request, expected: expected.optional(),
  index: z.number().int().min(0).max(15).optional(),
  measure: z.number().int().min(0).max(63).optional(),
  show: z.enum(["summary", "cases", "rates", "parent", "signals", "measurements", "trace", "effects", "combinations", "tracking", "patch"]).default("summary")
});
const write = z.strictObject({ request, expected });
type Read = (key: string) => Promise<Assembly>;

async function run(source: Assembly, terms: z.output<typeof request>, read: Read, attribution = false) {
  if ("target" in terms) return reviewClock(source, terms);
  const { child, equality, ...where } = terms;
  return reviewClock(await read(child), { target: source.book.time.unit, equality }, { a: source, where }, attribution);
}

function page<T>(items: T[], offset: number, limit: number) {
  const rows = items.slice(offset, offset + limit), end = offset + rows.length;
  return { total: items.length, rows, ...(end < items.length ? { next: end } : {}) };
}

export async function inspectClock(source: Assembly, input: unknown, read: Read, offset = 0, limit = 6) {
  const { request, show, expected, index, measure } = parse(view, input);
  if ((show === "trace") !== (index !== undefined)) fail("Choose a signal index only for a trace.");
  const breakdown = show === "effects" || show === "combinations" || show === "tracking";
  if (breakdown !== (measure !== undefined)) fail("Choose a measurement index only for effects, combinations or tracking.");
  if (breakdown && !expected) fail("Use the expected value from a clock summary.");
  const result = await run(source, request, read, breakdown);
  const { report } = result;
  if (expected && report.expected !== expected) fail("The clock review changed. Request a new summary.");
  const base = { expected: report.expected, draft_only: true, external_action_authorized: false };
  switch (show) {
    case "signals": return { ...base, possible: report.available?.count ?? 0, ...page(report.available?.pairs ?? [], offset, limit) };
    case "measurements": return { ...base, ...page(report.measures ?? [], offset, limit) };
    case "trace": {
      const trace = report.series?.[index!] ?? fail("Use a signal index from a measurement.");
      return { ...base, path: trace.path, unit: trace.unit, time: report.summary.after.unit, ...page(trace.points, offset, limit) };
    }
    case "cases": return { ...base, ...page(report.comparisons, offset, limit) };
    case "rates": return { ...base, ...page(report.flows, offset, limit) };
    case "parent": return { ...base, ...page(report.parentCases ?? [], offset, limit) };
    case "effects":
    case "tracking":
    case "combinations": {
      const e = report.explanation ?? fail(report.blocked ?? "Select signals and include a measurement in the model.");
      if (!e.ok) fail(e.reason);
      const effect = e.effects[measure!] ?? fail("Choose one of the first 64 measurements.");
      if (show === "tracking") return { ...base, packet: connectionPacket(e, effect.index) };
      const { path, label, reading, unit } = report.measures![effect.index];
      const context = {
        ...base, measure, path, label, reading, unit, sets: e.sets, orders: e.orders,
        held: e.held, changedVerdicts: e.changedVerdicts, refined: e.refined, drift: effect.drift
      };
      if (show === "effects") return { ...context, main: effect.base, half: effect.half };
      return { ...context, ...page(e.trials.map(t => ({
        mask: t.mask, value: t.base.values[effect.index], held: t.base.held,
        fine: t.half?.values[effect.index], fineHeld: t.half?.held
      })), offset, limit) };
    }
    case "patch": {
      if (!expected) fail("Check the summary first. Include its expected value to request a patch.");
      reviewedBook(result, expected);
      return { ...base, patch: { clock: { request, expected } } };
    }
    default: return { ...base, models: report.models, summary: report.summary, retainedInSource: report.retainedInSource,
      placement: report.placement, installation: report.installation, blocked: report.blocked };
  }
}

export async function saveClock(source: Assembly, input: unknown, read: Read) {
  const { request, expected } = parse(write, input);
  const result = await run(source, request, read);
  return reviewedBook(result, expected);
}
