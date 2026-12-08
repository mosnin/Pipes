import type { BusEvent, Observation } from "./trace";

/**
 * How long raw observations are kept (ADR 0006, consequences). Each workspace
 * sets a window in days inside a bounded range; the default is thirty days.
 * The per-system cap on stored observations stays as a hard ceiling whatever
 * the window.
 *
 * The sweep works on an ordered index: rows sorted by (start time, id). The
 * expired rows are exactly a prefix of that order, so the sweep finds the cut
 * by binary search and deletes the range before it, never reading what the
 * rows say beyond their key.
 */

export const OBSERVATION_RETENTION = { defaultDays: 30, minDays: 1, maxDays: 400 } as const;

const DAY_MS = 86_400_000;

/** A stored setting read back: whole days inside the range, the default for anything unreadable. */
export function retentionDays(value: unknown): number {
  if (!Number.isSafeInteger(value)) return OBSERVATION_RETENTION.defaultDays;
  return Math.min(OBSERVATION_RETENTION.maxDays, Math.max(OBSERVATION_RETENTION.minDays, value as number));
}

/** Why a requested setting is refused, or null when it is a whole number of days inside the range. */
export function retentionProblem(value: unknown): string | null {
  const { minDays, maxDays } = OBSERVATION_RETENTION;
  return Number.isSafeInteger(value) && (value as number) >= minDays && (value as number) <= maxDays ? null : `observationRetentionDays must be a whole number from ${minDays} to ${maxDays}.`;
}

/** Rows that started before this instant are expired. */
export function cutoff(now: Date | string | number, days: number): string {
  return new Date(new Date(now).getTime() - retentionDays(days) * DAY_MS).toISOString();
}

export type IndexKey = { at: string; id: string };

export const observationKey = (o: Observation): IndexKey => ({ at: o.startTime, id: o.id });
export const busIndexKey = (e: BusEvent): IndexKey => ({ at: e.time, id: e.id });

const before = (a: IndexKey, b: IndexKey) => a.at < b.at || (a.at === b.at && a.id < b.id);

/** Sorts keys into index order: start time, then id. */
export function indexOrder<T>(rows: readonly T[], key: (row: T) => IndexKey): T[] {
  return [...rows].sort((x, y) => (before(key(x), key(y)) ? -1 : before(key(y), key(x)) ? 1 : 0));
}

/** The first position in an index-ordered list whose start is at or after `at`: everything before it is expired. */
export function cutIndex<T>(ordered: readonly T[], key: (row: T) => IndexKey, at: string): number {
  let lo = 0;
  let hi = ordered.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (key(ordered[mid]).at < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Splits rows into the expired range and the kept rest, both in index order. */
export function sweepRange<T>(rows: readonly T[], key: (row: T) => IndexKey, at: string): { expired: T[]; kept: T[] } {
  const ordered = indexOrder(rows, key);
  const k = cutIndex(ordered, key, at);
  return { expired: ordered.slice(0, k), kept: ordered.slice(k) };
}
