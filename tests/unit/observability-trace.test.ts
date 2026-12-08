import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { aggregate, expandedView, keyOf } from "@/domain/observability/aggregate";
import { compareShapes, observedShape, type Shape } from "@/domain/observability/compare";
import { ingest } from "@/domain/observability/ingest";
import { bindByName, dollarsToMicro, isAgentic, normalizeObservation, type Observation } from "@/domain/observability/trace";
import { randomObservations, shuffled } from "../support/observability-arbitraries";
import { rng, seeds } from "../support/systemgraph-arbitraries";

vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 100 });

describe("the trace model", () => {
  it("aggregation does not depend on the order observations arrive in", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const obs = randomObservations(r);
        return JSON.stringify(aggregate(obs)) === JSON.stringify(aggregate(shuffled(r, obs)));
      })
    );
  });

  it("ingesting a batch twice equals ingesting it once, however it is split", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const obs = randomObservations(r);
        const once = ingest(new Map(), obs);
        const twice = ingest(once.store, shuffled(r, obs));
        const cut = r.int(0, obs.length);
        const split = ingest(ingest(new Map(), obs.slice(0, cut)).store, obs.slice(cut));
        const asList = (m: Map<string, Observation>) => JSON.stringify([...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
        return asList(twice.store) === asList(once.store) && twice.result.added.length === 0 && twice.result.duplicates === obs.length && asList(split.store) === asList(once.store);
      })
    );
  });

  it("a reused id with different content keeps the first copy and is reported", () => {
    const [o] = randomObservations(rng(3), 1, 1);
    const { store, result } = ingest(new Map([[o.id, o]]), [{ ...o, name: "other" }]);
    expect(store.get(o.id)).toEqual(o);
    expect(result.conflicts).toEqual([o.id]);
  });

  it("every observation binds to at most one node, and an explicit node id wins over a name mapping", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const names = { plan: "nd_x", search: "nd_y" };
        const obs = randomObservations(r).map((o) => bindByName(o, names));
        const g = aggregate(obs);
        // Each observation lands on exactly one key, so node counts add up to the number of observations.
        if (g.nodes.reduce((n, x) => n + x.count, 0) !== obs.length) return false;
        return obs.every((o, i) => {
          const before = randomObservations(rng(s))[i];
          return before.binding.nodeId ? o.binding.nodeId === before.binding.nodeId : o.binding.nodeId === (names as Record<string, string>)[o.name];
        });
      })
    );
  });

  it("the designed-versus-observed diff is symmetric: swapping the graphs swaps the reported sets", () => {
    const shape = (r: ReturnType<typeof rng>): Shape => {
      const nodes = ["a", "b", "c", "d", "e"].filter(() => r.chance(0.6));
      const edges: Array<[string, string]> = [];
      for (let i = r.int(0, 6); i > 0; i--) if (nodes.length) edges.push([r.pick(nodes), r.pick(nodes)]);
      return { nodes, edges };
    };
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const a = shape(r);
        const b = shape(r);
        const ab = compareShapes(a, b);
        const ba = compareShapes(b, a);
        return JSON.stringify(ab.designedOnly) === JSON.stringify(ba.observedOnly) && JSON.stringify(ab.observedOnly) === JSON.stringify(ba.designedOnly) && JSON.stringify(ab.both.nodes) === JSON.stringify(ba.both.nodes);
      })
    );
  });

  it("draws nesting and succession as edges, a repeated step as a cycle, and leaves trace roots out of the comparison", () => {
    const at = (s: number) => new Date(Date.UTC(2026, 11, 1, 0, 0, s)).toISOString();
    const obs = [
      normalizeObservation({ id: "r", traceId: "t", type: "agent", name: "harness", startTime: at(0), endTime: at(10) }),
      normalizeObservation({ id: "s1", traceId: "t", parentObservationId: "r", type: "tool", name: "search", startTime: at(1), endTime: at(2), binding: { nodeId: "nd_s" } }),
      normalizeObservation({ id: "s2", traceId: "t", parentObservationId: "r", type: "tool", name: "search", startTime: at(3), endTime: at(4), binding: { nodeId: "nd_s" } }),
      normalizeObservation({ id: "w", traceId: "t", parentObservationId: "r", type: "generation", name: "write", startTime: at(5), endTime: at(9), level: "ERROR", costMicroUsd: 1200 })
    ];
    const g = aggregate(obs);
    expect(g.nodes.map((n) => [n.key, n.count])).toEqual([["name:write", 1], ["node:nd_s", 2], ["trace:harness", 1]]);
    expect(g.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["node:nd_s>name:write", "node:nd_s>node:nd_s", "trace:harness>name:write", "trace:harness>node:nd_s"]);
    expect(g.nodes.find((n) => n.key === "name:write")).toMatchObject({ errors: 1, costMicroUsd: 1200, durationMs: 4000 });
    expect(observedShape(g)).toEqual({ nodes: ["name:write", "node:nd_s"], edges: [["node:nd_s", "name:write"], ["node:nd_s", "node:nd_s"]] });
    expect(expandedView(obs, "t").edges).toEqual([
      { from: "r", to: "s1" },
      { from: "r", to: "s2" },
      { from: "r", to: "w" },
      { from: "s1", to: "s2" },
      { from: "s2", to: "w" }
    ]);
    expect(isAgentic(obs)).toBe(true);
    expect(isAgentic(obs.filter((o) => o.type === "generation"))).toBe(false);
    expect(keyOf(obs[0])).toBe("trace:harness");
  });

  it("reads only the fields of the trace model and refuses what it cannot read", () => {
    const o = normalizeObservation({ id: "o1", traceId: "t1", name: "n", startTime: "2026-12-01T00:00:00Z", input: "a prompt", output: "an answer", metadata: { secret: 1 } });
    expect(Object.keys(o).sort()).toEqual(["binding", "endTime", "id", "level", "name", "source", "startTime", "traceId", "type"]);
    expect(() => normalizeObservation({ id: "o1", traceId: "t1", name: "n", startTime: "2026-12-01T00:00:01Z", endTime: "2026-12-01T00:00:00Z" })).toThrow(/endTime/);
    expect(() => normalizeObservation({ id: "o1", traceId: "t1", name: "n", startTime: "2026-12-01", type: "thought" })).toThrow(/type must be one of/);
    expect(() => normalizeObservation({ id: "o1", traceId: "t1", name: "n", startTime: "2026-12-01", costMicroUsd: 1.5 })).toThrow(/costMicroUsd/);
    expect(() => normalizeObservation({ id: "o1", traceId: "t1", name: "n", startTime: "2026-12-01", sessionId: "sé" })).toThrow(/US-ASCII/);
  });

  it("turns decimal dollars into integer micro-dollars, summing exactly and rounding once, half up", () => {
    expect(dollarsToMicro(0.0012, "c")).toBe(1200);
    expect(dollarsToMicro("1.0000005", "c")).toBe(1_000_001);
    expect(dollarsToMicro(1e-7, "c")).toBe(0);
    expect(dollarsToMicro(5e-7, "c")).toBe(1);
    expect(dollarsToMicro(12, "c")).toBe(12_000_000);
    expect(dollarsToMicro(["0.0000004", "0.0000002"], "c")).toBe(1);
    expect(() => dollarsToMicro(-1, "c")).toThrow(/dollars/);
  });
});
