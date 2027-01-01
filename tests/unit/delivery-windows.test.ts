// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compareDeliveries, deliveryWindow, type Delivery } from "@/domain/evals/delivery";

function group(name: string, delivered: number, corrected: number, open = 0): Delivery[] {
  return Array.from({ length: delivered + corrected + open }, (_, i) => ({
    id: name + i, group: name, costMicros: 100 * (1 + i),
    outcome: i < delivered ? "delivered" : i < delivered + corrected ? "corrected" : "open"
  }));
}

describe("fixed admission comparisons", () => {
  it("shows an aggregate gain that reverses at the previous trigger weights", () => {
    const result = compareDeliveries([...group("manual", 2, 0), ...group("mcp", 4, 4)],
      [...group("manual", 7, 1), ...group("mcp", 0, 2)]);
    expect(result.before.rate).toEqual({ low: 0.6, high: 0.6 });
    expect(result.after.rate).toEqual({ low: 0.7, high: 0.7 });
    expect(result.comparison?.raw.low).toBeCloseTo(0.1);
    expect(result.comparison?.adjusted.low).toBeCloseTo(-0.425);
    expect(result.comparison?.reversal).toBe(true);
    expect(result.groups.every((g) => g.change!.high < 0)).toBe(true);
  });

  it("gives a missing later trigger its entire earlier weight without discarding a new trigger", () => {
    const result = compareDeliveries([...group("a", 1, 0), ...group("b", 3, 1)],
      [...group("a", 1, 1), ...group("c", 3, 0)]);
    expect(result.comparison?.unsupported).toBe(0.8);
    expect(result.comparison?.adjusted.low).toBeCloseTo(-0.7);
    expect(result.comparison?.adjusted.high).toBeCloseTo(0.1);
    expect(result.comparison?.reversal).toBe(false);
    expect(result.groups.find((g) => g.group === "c")).toMatchObject({ weight: 0, change: null });
  });

  it("bounds unresolved starts in both windows against every possible settlement", () => {
    const a = [...group("manual", 1, 0, 2), ...group("other", 0, 1, 1)];
    const b = [...group("manual", 1, 0, 1), ...group("other", 1, 0, 2)];
    const incomplete = compareDeliveries(a, b).comparison!;
    const outcomes = Array.from({ length: 64 }, (_, mask) => {
      let i = 0;
      const resolve = (row: Delivery): Delivery => row.outcome === "open"
        ? { ...row, outcome: mask & (1 << i++) ? "delivered" : "failed" } : row;
      return compareDeliveries(a.map(resolve), b.map(resolve)).comparison!;
    });
    for (const method of ["raw", "adjusted"] as const) {
      expect(incomplete[method].low).toBeCloseTo(Math.min(...outcomes.map((d) => d[method].low)), 12);
      expect(incomplete[method].high).toBeCloseTo(Math.max(...outcomes.map((d) => d[method].high)), 12);
    }
    expect(incomplete.reversal).toBe(false);
  });

  it("keeps canceled attempts and late corrections visible, withholding unsafe cost sums", () => {
    const rows = group("manual", 1, 2);
    expect(deliveryWindow([]).rate).toBeNull();
    expect(compareDeliveries([], rows).comparison).toBeNull();
    expect(deliveryWindow([...rows, { ...rows[0], id: "late", outcome: "canceled", costMicros: Number.MAX_SAFE_INTEGER },
      { ...rows[1], id: "unavailable", outcome: "failed", costMicros: 1_000 }])).toMatchObject({
      count: 5, rate: { low: 0.2, high: 0.2 }, delivered: 1, corrected: 2, failed: 1, canceled: 1,
      exception: { id: "manual2" }, costMicros: null
    });
  });
});
