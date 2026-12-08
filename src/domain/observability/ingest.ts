import type { Observation } from "./trace";

/**
 * Idempotent ingest (ADR 0006 decision 7). The observation id is the key: a
 * repeat of a stored observation is a no-op, and so is a repeat inside one
 * batch. An id that comes back with different content keeps the first copy
 * and is reported, so a source that reuses ids is visible rather than silently
 * overwriting history.
 */

export type IngestResult = { added: Observation[]; duplicates: number; conflicts: string[] };

const same = (a: Observation, b: Observation) => JSON.stringify(canonicalObservation(a)) === JSON.stringify(canonicalObservation(b));

/** The observation with its keys in a fixed order, so equal content compares equal. */
export function canonicalObservation(o: Observation): Observation {
  const sorted = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => [k, sorted(v)])) : x;
  return sorted(o) as Observation;
}

export function ingest(stored: ReadonlyMap<string, Observation>, batch: readonly Observation[]): { store: Map<string, Observation>; result: IngestResult } {
  const store = new Map(stored);
  const result: IngestResult = { added: [], duplicates: 0, conflicts: [] };
  for (const o of batch) {
    const before = store.get(o.id);
    if (!before) {
      store.set(o.id, o);
      result.added.push(o);
    } else if (same(before, o)) result.duplicates += 1;
    else if (!result.conflicts.includes(o.id)) result.conflicts.push(o.id);
  }
  return { store, result };
}
