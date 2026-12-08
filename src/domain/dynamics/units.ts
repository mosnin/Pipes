/**
 * Units as products of named dimensions with integer or fractional powers,
 * for example `people/week` is { people: 1, week: -1 }. `dimensionless`, `1`
 * and the empty string all mean no dimension at all.
 */

export type Unit = ReadonlyMap<string, number>;

const NONE = new Set(["", "1", "dimensionless", "dmnl", "unitless"]);

export function parseUnit(text: string): Unit | null {
  const source = String(text ?? "").trim().toLowerCase();
  const unit = new Map<string, number>();
  if (NONE.has(source)) return unit;
  // Split on / once: everything after the first / is the denominator, as people write it.
  const [num, ...dens] = source.split("/");
  const add = (part: string, sign: number): boolean => {
    for (const factor of part.split("*").map((f) => f.trim())) {
      if (!factor || NONE.has(factor) || factor === "(" || factor === ")") continue;
      const match = /^\(?([a-z_][a-z0-9_ ]*?)\)?(?:\^(-?\d+(?:\.\d+)?))?$/.exec(factor);
      if (!match) return false;
      const name = match[1].trim().replace(/\s+/g, "_");
      const power = (match[2] ? Number(match[2]) : 1) * sign;
      unit.set(name, (unit.get(name) ?? 0) + power);
    }
    return true;
  };
  if (!add(num, 1)) return null;
  for (const d of dens) if (!add(d.replace(/^\(|\)$/g, ""), -1)) return null;
  for (const [k, v] of unit) if (Math.abs(v) < 1e-12) unit.delete(k);
  return unit;
}

export const DIMENSIONLESS: Unit = new Map();

export function multiply(a: Unit, b: Unit, power = 1): Unit {
  const out = new Map(a);
  for (const [k, v] of b) out.set(k, (out.get(k) ?? 0) + v * power);
  for (const [k, v] of out) if (Math.abs(v) < 1e-12) out.delete(k);
  return out;
}

export function raise(a: Unit, power: number): Unit {
  const out = new Map<string, number>();
  for (const [k, v] of a) out.set(k, v * power);
  return out;
}

export function sameUnit(a: Unit, b: Unit): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (Math.abs((b.get(k) ?? 0) - v) > 1e-9) return false;
  return true;
}

export function formatUnit(u: Unit): string {
  if (u.size === 0) return "dimensionless";
  const fmt = (k: string, v: number) => (v === 1 ? k : `${k}^${v}`);
  const num = [...u].filter(([, v]) => v > 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => fmt(k, v));
  const den = [...u].filter(([, v]) => v < 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => fmt(k, -v));
  return `${num.length ? num.join("*") : "1"}${den.length ? `/${den.join("/")}` : ""}`;
}
