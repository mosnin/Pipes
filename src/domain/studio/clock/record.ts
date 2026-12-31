import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import { checkTransfer } from "@/domain/cloud/shared-text";
import type { Assembly } from "../assemble";
import { type Book, fail } from "../format";
import { releaseId } from "../release";
import { type Placement, outside, tryInstall } from "./install";
import { type ScaleInput } from "./scale";
import { matches } from "./exchange";
import { convert } from "./verify";

export type Host = { a: Assembly; where: Placement };
export async function reviewClock(source: Assembly, terms: ScaleInput, host?: Host, attribution = false) {
  if (host && host.a.book.time.unit !== terms.target) fail("Choose the parent time unit.");
  if (!host && terms.target === source.book.time.unit) fail("Choose a different time unit or give the parent for a shared step.");
  checkTransfer(source.book);
  if (host) checkTransfer(host.a.book);
  const converted = convert(source, terms);
  const { summary, changes, comparisons, target } = converted;
  checkTransfer(target.book);
  const combined = host && tryInstall(host.a, converted, host.where, attribution);
  const installed = combined?.ok ? combined.result : undefined;
  if (installed) checkTransfer(installed.book);
  const [original, parent, translated, result] = await Promise.all([
    releaseId(source.book), host && releaseId(host.a.book), releaseId(target.book), installed && releaseId(installed.book)
  ]);
  const models = { original, parent, translated, result };
  const placement = host?.where;
  const recipe = { format: "fabric1.clock.v1", models, scale: summary.scale, placement };
  const expected = "fct_" + await sha256Hex(canonicalJson(recipe));
  const { flows, ...counts } = changes;
  return {
    report: {
      ...recipe, expected, summary: { ...summary, ...counts },
      comparisons, flows, retainedInSource: host ? outside(source.book) : [],
      installation: installed?.summary, parentCases: installed?.cases, measures: installed?.measures, series: installed?.series,
      explanation: installed?.explanation,
      available: host && matches(host.a, host.where.path, target),
      ...(combined && !combined.ok ? { blocked: combined.reason } : {})
    },
    converted: target.book, installed: installed?.book
  };
}

export type ClockResult = Awaited<ReturnType<typeof reviewClock>>;
export type ClockReport = ClockResult["report"];

export function reviewedBook({ report, installed, converted }: ClockResult, expected: string): Book {
  if (report.expected !== expected) fail("The clock review changed. Recheck the two versions, duration and insertion path.");
  if (report.blocked) fail(report.blocked);
  if (report.placement && !installed) fail("The new installation is missing.");
  return installed ?? converted;
}
