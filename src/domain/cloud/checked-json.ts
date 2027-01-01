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
