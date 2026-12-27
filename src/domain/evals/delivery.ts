/**
 * Compare fixed admission windows. Count all starts and keep the earlier mix of work
 * for a second, directly standardized estimate. A missing later stratum can have any
 * yield in [0,1]. These are identification bounds, never confidence intervals.
 */
export type Delivery = {
  id: string;
  group: string;
  outcome: "delivered" | "corrected" | "failed" | "canceled" | "open";
  costMicros: number;
};

type Range = { low: number; high: number };
const difference = (late: Range, early: Range) => ({ low: late.low - early.high, high: late.high - early.low });

export function deliveryWindow(rows: Delivery[]) {
  const count = rows.length;
  const of = (key: Delivery["outcome"]) => rows.filter((row) => row.outcome === key).length;
  const delivered = of("delivered");
  const open = of("open");
  const spent = rows.reduce((sum, row) => sum + row.costMicros, 0);
  // Prefer a real correction to a failure, and a failure to a cancellation. Within
  // the same category keep the largest charge, then the earliest admitted example.
  const rank = { corrected: 3, failed: 2, canceled: 1, delivered: 0, open: 0 };
  const exception = rows.reduce<Delivery | null>((worst, row) => {
    const priority = rank[row.outcome];
    return priority && (!worst || priority > rank[worst.outcome] ||
      (priority === rank[worst.outcome] && row.costMicros > worst.costMicros)) ? row : worst;
  }, null);
  return {
    count, delivered, open, corrected: of("corrected"), failed: of("failed"), canceled: of("canceled"),
    costMicros: Number.isSafeInteger(spent) ? spent : null, exception,
    rate: count ? { low: delivered / count, high: (delivered + open) / count } : null
  };
}

export function compareDeliveries(earlier: Delivery[], later: Delivery[]) {
  const before = deliveryWindow(earlier);
  const after = deliveryWindow(later);
  const groups = [...new Set([...earlier, ...later].map((r) => r.group))].sort().map((group) => {
    const a = deliveryWindow(earlier.filter((r) => r.group === group));
    const b = deliveryWindow(later.filter((r) => r.group === group));
    return { group, before: a, after: b, weight: before.count ? a.count / before.count : 0,
      change: a.rate && b.rate ? difference(b.rate, a.rate) : null };
  });
  if (!before.rate || !after.rate) return { before, after, groups, comparison: null };
  let unsupported = 0;
  const fixed = { low: 0, high: 0 };
  for (const { weight, after } of groups) {
    if (after.rate === null) unsupported += weight;
    fixed.low += weight * (after.rate?.low ?? 0);
    fixed.high += weight * (after.rate?.high ?? 1);
  }
  const raw = difference(after.rate, before.rate);
  const adjusted = difference(fixed, before.rate);
  const settled = !before.open && !after.open && !unsupported;
  const sign = (n: number) => Math.abs(n) < 1e-12 ? 0 : Math.sign(n);
  return { before, after, groups, comparison: {
    raw, adjusted, unsupported, reversal: settled && sign(raw.low) * sign(adjusted.low) === -1
  } };
}
