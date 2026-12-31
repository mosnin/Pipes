import { z } from "zod";
import { parseUnit } from "@/domain/dynamics/units";
import { fail } from "../format";

const unit = z.string().regex(/^[a-z][a-z_]{0,31}$/).refine(text => parseUnit(text)?.size === 1);
const count = z.number().int().positive().max(1_000_000_000);
export const scaleSchema = z.strictObject({
  target: unit,
  // An explicit *duration equality*. 1 month = 30 days is an assumption,
  // never a built-in calendar rule.
  equality: z.strictObject({ source: count, target: count }).optional()
});
export type ScaleInput = z.infer<typeof scaleSchema>;
export type Ratio = { source: number; target: number };
export type Scale = { from: string; to: string; basis: "fixed" | "declared" | "same"; equality: Ratio };

const millis = new Map<string, number>();
for (const [names, size] of [
  ["ms millisecond milliseconds", 1],
  ["s sec second seconds", 1000],
  ["min minute minutes", 60_000],
  ["h hr hour hours", 3_600_000],
  ["d day days", 86_400_000],
  ["wk week weeks", 604_800_000]
] as const) for (const name of names.split(" ")) millis.set(name, size);

function reduce({ source, target }: Ratio): Ratio {
  let p = source, q = target;
  while (q) [p, q] = [q, p % q];
  return { source: source / p, target: target / p };
}
export function fixedScale(from: string, to: string) {
  if (from === to) return { source: 1, target: 1 };
  const a = millis.get(from), b = millis.get(to);
  return a && b ? reduce({ source: b, target: a }) : undefined;
}
export function timeScale(from: string, input: ScaleInput): Scale {
  const parsed = scaleSchema.safeParse(input);
  if (!parsed.success || !unit.safeParse(from).success)
    fail("Name the target clock and use positive whole unit counts up to one billion.");
  const { target: to, equality } = parsed.data;
  const known = fixedScale(from, to);
  const given = equality && reduce(equality);
  if (known && given && (known.source !== given.source || known.target !== given.target))
    fail("The stated durations disagree with the fixed clock units.");
  const ratio = known ?? given ?? fail("Supply a fixed duration for " + from + " and " + to + ". Variable calendar periods cannot be inferred.");
  return { from, to, equality: ratio, basis: from === to ? "same" : known ? "fixed" : "declared" };
}

function scaled(v: number, p: number, q: number) {
  const result = v * p / q;
  if (!Number.isFinite(result) || (v !== 0 && result === 0))
    fail("This clock exceeds the range of the numeric model.");
  return result;
}
export function duration(scale: Scale, time: number) {
  return scaled(time, scale.equality.target, scale.equality.source);
}
export function rate(scale: Scale, value: number) {
  return scaled(value, scale.equality.source, scale.equality.target);
}
export function equalityText(s: Scale) {
  return s.equality.source + " " + s.from + " = " + s.equality.target + " " + s.to;
}
