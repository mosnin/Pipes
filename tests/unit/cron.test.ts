import { describe, expect, it } from "vitest";
import { describeCronError, matches, nextFireBetween, parseCron } from "@/domain/triggers/cron";

const at = (iso: string) => new Date(iso);

describe("cron", () => {
  it("matches steps, ranges and lists", () => {
    const every15 = parseCron("*/15 * * * *");
    expect(matches(every15, at("2026-11-16T10:30:00Z"))).toBe(true);
    expect(matches(every15, at("2026-11-16T10:31:00Z"))).toBe(false);
    const weekdays9 = parseCron("0 9 * * 1-5");
    expect(matches(weekdays9, at("2026-11-16T09:00:00Z"))).toBe(true); // Monday
    expect(matches(weekdays9, at("2026-11-15T09:00:00Z"))).toBe(false); // Sunday
    expect(matches(parseCron("0 0 1,15 * *"), at("2026-11-15T00:00:00Z"))).toBe(true);
  });

  it("treats 7 as Sunday", () => {
    expect(matches(parseCron("0 12 * * 7"), at("2026-11-15T12:00:00Z"))).toBe(true);
  });

  it("finds the next fire time in a window", () => {
    expect(nextFireBetween("0 * * * *", at("2026-11-16T10:05:00Z"), at("2026-11-16T12:00:00Z"))?.toISOString()).toBe("2026-11-16T11:00:00.000Z");
    expect(nextFireBetween("0 * * * *", at("2026-11-16T10:05:00Z"), at("2026-11-16T10:59:00Z"))).toBeNull();
  });

  it("does not lose monthly, annual, or leap-day schedules beyond the first week", () => {
    const first = at("2026-12-02T01:00:00Z"), until = at("2035-12-02T00:00:00Z");
    expect(nextFireBetween("0 9 1 * *", first, until)?.toISOString()).toBe("2027-01-01T09:00:00.000Z");
    expect(nextFireBetween("0 0 29 2 *", first, until)?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(nextFireBetween("0 0 29 2 *", at("2096-02-29T00:00Z"), at("2104-02-29T00:00Z"))?.toISOString()).toBe("2104-02-29T00:00:00.000Z");
    expect(nextFireBetween("0 0 30 2 *", first, until)).toBeNull();
    expect(nextFireBetween("45,14 19,6 * * *", first, until)?.toISOString()).toBe("2026-12-02T06:14:00.000Z");
    expect(nextFireBetween("1 0 31 2 1", first, until)?.toISOString()).toBe("2027-02-01T00:01:00.000Z");
  });

  it("explains invalid expressions", () => {
    expect(describeCronError("every monday")).toMatch(/five fields/);
    expect(describeCronError("61 * * * *")).toMatch(/out of range/);
    expect(describeCronError("*/0 * * * *")).toMatch(/Invalid step/);
    expect(describeCronError("*/5 * * * *")).toBeNull();
  });
});
