import { RequestIssue } from "@/domain/request-issue";
/**
 * A minimal five-field cron matcher (minute hour day-of-month month day-of-week),
 * evaluated in UTC. Supports `*`, numbers, lists (`1,15`), ranges (`1-5`) and
 * steps (`*\/15`, `0-30/10`). Day-of-week 0 and 7 are Sunday.
 */
const FIELDS = [
  { min: 0, max: 59 },
  { min: 0, max: 23 },
  { min: 1, max: 31 },
  { min: 1, max: 12 },
  { min: 0, max: 7 }
];

function parseField(expr: string, { min, max }: { min: number; max: number }): Set<number> {
  const values = new Set<number>();
  for (const part of expr.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    if (!Number.isInteger(step) || step < 1) throw new RequestIssue("Invalid step in the schedule.");
    let start = min;
    let end = max;
    if (range !== "*") {
      const [a, b] = range.split("-").map(Number);
      if (!Number.isInteger(a) || a < min || a > max) throw new RequestIssue(`Schedule field is out of range ${min}-${max}.`);
      start = a;
      end = b === undefined || Number.isNaN(b) ? (stepText ? max : a) : b;
      if (!Number.isInteger(end) || end < start || end > max) throw new RequestIssue(`Schedule field is out of range ${min}-${max}.`);
    }
    for (let v = start; v <= end; v += step) values.add(v);
  }
  return values;
}

export type CronSchedule = { minutes: Set<number>; hours: Set<number>; days: Set<number>; months: Set<number>; weekdays: Set<number>; restrictDay: boolean; restrictWeekday: boolean };

export function parseCron(expression: string): CronSchedule {
  const parts = expression.trim().split(/\s+/);
  if (parts.length !== 5) throw new RequestIssue("A schedule needs five fields: minute hour day month weekday.");
  const [minutes, hours, days, months, weekdays] = parts.map((p, i) => parseField(p, FIELDS[i]));
  if (weekdays.has(7)) weekdays.add(0);
  return { minutes, hours, days, months, weekdays, restrictDay: parts[2] !== "*", restrictWeekday: parts[4] !== "*" };
}

export function matches(schedule: CronSchedule, date: Date): boolean {
  if (!schedule.minutes.has(date.getUTCMinutes()) || !schedule.hours.has(date.getUTCHours()) || !schedule.months.has(date.getUTCMonth() + 1)) return false;
  const dayOk = schedule.days.has(date.getUTCDate());
  const weekdayOk = schedule.weekdays.has(date.getUTCDay());
  // Standard cron: when both day fields are restricted, either may match.
  if (schedule.restrictDay && schedule.restrictWeekday) return dayOk || weekdayOk;
  if (schedule.restrictDay) return dayOk;
  if (schedule.restrictWeekday) return weekdayOk;
  return true;
}

/** First match in (after, until]. Scan allowed days, then the requested clock times.
 * Eight years covers the longest gap between leap days across an omitted century. */
export function nextFireBetween(expression: string, after: Date, until: Date): Date | null {
  const schedule = parseCron(expression);
  const first = after.getTime(), stop = until.getTime();
  if (!(stop > first) || !Number.isFinite(first) || !Number.isFinite(stop)) return null;
  const hours = [...schedule.hours].sort((a, b) => a - b);
  const minutes = [...schedule.minutes].sort((a, b) => a - b);
  const day = new Date(after);
  day.setUTCHours(hours[0], minutes[0], 0, 0);
  for (let i = 0; i <= 8 * 366 && day.getTime() <= stop; i++, day.setUTCDate(day.getUTCDate() + 1)) {
    if (!matches(schedule, day)) continue;
    const midnight = day.getTime() - (hours[0] * 60 + minutes[0]) * 60_000;
    for (const hour of hours) {
      const base = midnight + hour * 3_600_000;
      if (base + 3_600_000 <= first) continue;
      for (const minute of minutes) {
        const at = base + minute * 60_000;
        if (at > stop) return null;
        if (at > first) return new Date(at);
      }
    }
  }
  return null;
}

export function describeCronError(expression: string): string | null {
  try {
    parseCron(expression);
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}
