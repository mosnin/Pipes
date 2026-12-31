import type { Assembly, Scope } from "./assemble";
import { KERNEL_SHA256, MODULE, PROOF_SHA256, SOURCE_SHA256 } from "./capacity.generated";
import { fail, join, MAX_QUANTITY, type Pool, type Reservation } from "./format";

export const kernel = {
  source: SOURCE_SHA256, proof: PROOF_SHA256, wasm: KERNEL_SHA256,
  compiler: "6003cd5c47db016a2a15e57ce55b0a2f296c7d0f",
  theorem: "Fabric1.feasible_iff"
};
type Combine = (limit: number, left: number, right: number, exclusive: number) => number;
let loaded: Combine | null | undefined;
function embedded() {
  if (loaded !== undefined) return loaded;
  try {
    // The only input here is generated at build time from the pinned Pion
    // source. No URL, caller-supplied bytes, imports or eval are permitted.
    const bytes = Uint8Array.from(atob(MODULE), (c) => c.charCodeAt(0));
    const mod = new WebAssembly.Module(bytes);
    if (WebAssembly.Module.imports(mod).length) fail("Unrecognised kernel imports.");
    const fn = new WebAssembly.Instance(mod).exports.capacity;
    if (typeof fn !== "function") fail("Missing capacity export.");
    loaded = fn as Combine;
  } catch {
    // Some runtimes and restrictive CSPs disallow Wasm compilation. Leave
    // their policies intact. Report the alternate engine to every caller.
    loaded = null;
  }
  return loaded;
}

export type Share = {
  path: string; declared: boolean; own: number; mode: Reservation["mode"];
  peak: number; fits: boolean; critical: boolean;
};
export type Demand = Pool & {
  peak: number; margin: number; fits: boolean; declared: number; shares: Share[];
  engine: "pion-wasm" | "typescript";
};

export function reservationEngine() {
  const compiled = embedded();
  const combine: Combine = compiled ?? ((cap, x, y, exclusive) => {
    if (x < 0 || y < 0) return -1;
    const amount = exclusive === 1 ? Math.max(x, y) : x + y;
    return amount > cap ? -1 : amount;
  });
  return {combine, engine: compiled ? "pion-wasm" as const : "typescript" as const};
}

/** A group's own reservation is always held. Its child demands either
 * overlap or are declared mutually exclusive for this resource. A missing
 * rule adds zero locally and includes all children concurrently. Report
 * coverage separately. No inference of exclusivity from observed timing. */
export function capacity(a: Assembly, settings: Record<string, number> = {}): Demand[] {
  if (!a.book.pools?.length) return [];
  const {combine, engine} = reservationEngine();

  return a.book.pools.map((pool): Demand => {
    const shares: Share[] = [];
    const rows = new Map<string, Share>();
    function visit(s: Scope): number {
      const rule = s.definition.reservations?.find((r) => r.pool === pool.id);
      const exclusive = rule?.mode === "exclusive";
      const amount = rule?.own ?? 0;
      const key = typeof amount === "string" ? join(s.path, amount) : "";
      const own = typeof amount === "number" ? amount : settings[key] ?? a.controls.get(key);
      if (own === undefined || !Number.isInteger(own) || own < 0 || own > MAX_QUANTITY)
        fail(key + " must reserve a whole number of units between 0 and " + MAX_QUANTITY + ".");
      const row: Share = {
        path: s.path, declared: !!rule, own, mode: rule?.mode ?? "concurrent",
        peak: 0, fits: false, critical: false
      };
      rows.set(s.path, row);
      shares.push(row);
      let need = 0, bounded = 0;
      for (const child of s.children.values()) {
        const value = visit(child);
        bounded = combine(pool.limit, bounded, value, Number(exclusive));
        const peak = rows.get(child.path)!.peak;
        need = exclusive ? Math.max(need, peak) : need + peak;
      }
      // 1,601 occurrences at INT32_MAX still fit exactly below 2^53.
      // Keep the unbounded figure to quantify any deficit or disagreement.
      row.peak = need + own;
      const leaf = combine(pool.limit, 0, own, 0);
      const result = combine(pool.limit, leaf, bounded, 0);
      if (result !== (row.peak <= pool.limit ? row.peak : -1))
        fail("Capacity engines disagree. Stop and check the reservation data.");
      row.fits = result >= 0;
      return result;
    }
    visit(a.root);
    function mark(s: Scope) {
      const row = rows.get(s.path)!;
      row.critical = true;
      for (const child of s.children.values()) {
        const demand = rows.get(child.path)!.peak;
        if (demand && (row.mode === "concurrent" || demand === row.peak - row.own)) mark(child);
      }
    }
    mark(a.root);
    const { peak, fits } = shares[0];
    return {
      ...pool, peak, margin: pool.limit - peak, fits, shares, declared: shares.filter((x) => x.declared).length,
      engine
    };
  });
}

/** Check an inclusive sum without losing micro-units to the I32 ABI.
 * When a common divisor exists the charges are exact multiples. Only the
 * nonnegative limit is rounded down. Large irreducible numbers stay in JS.
 * No input data or module comes from the surrounding network. */
export function reserveTotal(amounts: number[], limit: number) {
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (!valid(limit) || !amounts.every(valid)) fail("Reservations need nonnegative integer amounts.");
  const total = amounts.reduce((sum, item) => sum + item, 0);
  if (!valid(total)) fail("Reservation total exceeds the exact integer range.");
  const fits = total <= limit;
  function gcd(a: number, b: number) {
    while (b) [a, b] = [b, a % b];
    return a;
  }
  const scale = amounts.reduce(gcd, 0) || 1;
  // Integer division stays exact even arbitrarily close to the next unit.
  const cap = Number(BigInt(limit) / BigInt(scale));
  const compiled = embedded();
  if (!compiled || cap > MAX_QUANTITY || amounts.some(x => x / scale > MAX_QUANTITY))
    return { total, limit, fits, engine:"typescript" as const, scale:1 };
  let bounded = 0;
  for (const value of amounts) {
    const leaf = value / scale;
    if (!valid(leaf) || leaf * scale !== value) fail("Invalid scale for reservation.");
    bounded = compiled(cap, bounded, leaf, 0);
  }
  if (bounded !== (fits ? total / scale : -1)) fail("Project capacity checks disagree.");
  return { total, limit, fits, engine:"pion-wasm" as const, scale };
}
