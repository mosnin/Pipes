import { OBSERVATION_TYPES, LEVELS, type Observation } from "@/domain/observability/trace";
import type { Rng } from "./systemgraph-arbitraries";

/**
 * Random traces for the trace model properties: a few traces, each a tree of
 * observations with random parents, types, levels, names and bindings drawn
 * from small sets (so keys repeat and loops appear), and whole-millisecond
 * times. Ids are invented.
 */
export function randomObservations(r: Rng, maxTraces = 3, maxPerTrace = 12): Observation[] {
  const out: Observation[] = [];
  const base = Date.UTC(2026, 11, 1);
  for (let t = r.int(1, maxTraces); t > 0; t--) {
    const traceId = `tr_${r.int(0, 1e9)}_${t}`;
    const own: Observation[] = [];
    for (let i = r.int(1, maxPerTrace); i > 0; i--) {
      const parent = own.length && r.chance(0.8) ? r.pick(own) : undefined;
      const start = (parent ? Date.parse(parent.startTime) : base) + r.int(0, 5000);
      const o: Observation = {
        id: `ob_${traceId}_${own.length}`,
        traceId,
        ...(parent ? { parentObservationId: parent.id } : {}),
        type: r.pick(OBSERVATION_TYPES),
        name: r.pick(["plan", "search", "write", "check"]),
        startTime: new Date(start).toISOString(),
        endTime: new Date(start + r.int(0, 3000)).toISOString(),
        level: r.pick(LEVELS),
        ...(r.chance(0.5) ? { costMicroUsd: r.int(0, 5000) } : {}),
        binding: r.chance(0.6) ? { nodeId: r.pick(["nd_a", "nd_b", "nd_c"]) } : {},
        source: "pipes"
      };
      own.push(o);
    }
    out.push(...own);
  }
  return out;
}

export function shuffled<T>(r: Rng, xs: readonly T[]): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
