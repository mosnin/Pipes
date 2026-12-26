import { z } from "zod";

/** Use a closed set of comparisons. No interpolation or executable expressions. */
export const comparators = ["eq", "ne", "lt", "lte", "gt", "gte", "contains", "startsWith", "endsWith"] as const;
export const ruleSchema = z.strictObject({
  source: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/).optional(),
  field: z.string().trim().max(192).regex(/^(?:[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){0,15})?$/).optional(),
  op: z.enum(comparators),
  value: z.union([z.string().min(1).max(320), z.number().int(), z.boolean()])
});
export type Rule = z.infer<typeof ruleSchema>;
export function ruleIssue(rule: Rule) {
  if (rule.field?.split(".").some((key) => Object.hasOwn(Object.prototype, key) || key === "prototype"))
    return "Choose a plain data field.";
  if (["lt", "lte", "gt", "gte"].includes(rule.op) && typeof rule.value !== "number")
    return "Use a whole number for ordered comparisons.";
  if (["contains", "startsWith", "endsWith"].includes(rule.op) && typeof rule.value !== "string")
    return "Use text for this comparison.";
}

/** Reject duplicate keys (including escaped spellings), deep trees and unsafe numbers.
 * Every object key contributes exactly one colon outside of a quoted string. */
export function checkedJson(text: string, integer = false): unknown {
  try {
    const value: unknown = JSON.parse(text);
    let keys = 0;
    function check(x: unknown, depth = 0): boolean {
      if (depth > 32) return false;
      if (typeof x === "number") return Number.isFinite(x) && (!Number.isInteger(x) || Number.isSafeInteger(x));
      if (typeof x !== "object" || x == null) return true;
      if (!Array.isArray(x)) keys += Object.keys(x).length;
      return Object.values(x).every((v) => check(v, depth + 1));
    }
    const syntax = text.replace(/"(?:[^"\\]|\\.)*"/g, "");
    if (!check(value) || (syntax.match(/:/g)?.length ?? 0) !== keys) return undefined;
    // A non-integer can round to an integer under IEEE-754, including underflow to zero.
    if (integer && (syntax.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi) ?? []).some((s) =>
      /[.e]/i.test(s) && Number.isInteger(Number(s)) && !/^-?\d+\.0+$/.test(s))) return undefined;
    return value;
  } catch { return undefined; }
}

type Failure = "invalid_json" | "missing_field" | "wrong_type" | "missing_source";
export type Decision = { matches: boolean } | { error: Failure };

/** Read the exact same input for a live rule and a replay. */
export function readField(rule: Rule, input: string | undefined): { value: Rule["value"] } | { error: Failure } {
  if (input === undefined) return { error: "missing_source" };
  const { field, value } = rule;
  let found: unknown = input;
  if (field || typeof value !== "string") {
    found = checkedJson(input, typeof value === "number");
    if (found === undefined) return { error: "invalid_json" };
  }
  if (field) for (const key of field.split(".")) {
    if (found === null || typeof found !== "object" || !Object.hasOwn(found, key) ||
        Array.isArray(found) && !/^(?:0|[1-9]\d*)$/.test(key)) return { error: "missing_field" };
    found = (found as Record<string, unknown>)[key];
  }
  if (typeof found !== typeof value || typeof found === "number" && !Number.isSafeInteger(found))
    return { error: "wrong_type" };
  return { value: found as Rule["value"] };
}

export function decide(rule: Rule, input: string | undefined): Decision {
  const read = readField(rule, input);
  if ("error" in read) return read;
  return compare(rule, read.value);
}

export function compare({ op, value }: Rule, found: Rule["value"]): Decision {
  if (op === "eq") return { matches: value === found };
  if (op === "ne") return { matches: value !== found };
  if (typeof found === "number" && typeof value === "number") {
    if (op === "lt") return { matches: found < value };
    if (op === "lte") return { matches: found <= value };
    if (op === "gt") return { matches: found > value };
    if (op === "gte") return { matches: found >= value };
  }
  if (typeof found === "string" && typeof value === "string") {
    if (op === "contains") return { matches: found.includes(value) };
    if (op === "startsWith") return { matches: found.startsWith(value) };
    if (op === "endsWith") return { matches: found.endsWith(value) };
  }
  return { error: "wrong_type" };
}
