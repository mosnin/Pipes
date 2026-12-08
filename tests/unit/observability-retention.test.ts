import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { createBoundedServices } from "@/domain/services/bounded";
import { createWorkflowServices } from "@/domain/workflow";
import { cutIndex, cutoff, indexOrder, observationKey, OBSERVATION_RETENTION, retentionDays, retentionProblem, sweepRange } from "@/domain/observability/retention";
import { normalizeObservation } from "@/domain/observability/trace";
import { BUS_LINEAGE_KIND, OBSERVATION_KIND, ROLLUP_KIND } from "@/domain/services/observability";
import { createMockRepositories } from "@/lib/repositories/mock";
import type { AppContext } from "@/lib/repositories/contracts";
import { randomObservations, shuffled } from "../support/observability-arbitraries";
import { rng, seeds } from "../support/systemgraph-arbitraries";

vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 100 });

describe("retention windows", () => {
  it("the sweep's range is exactly the rows that started before the cut, whatever order they arrive in", () => {
    fc.assert(
      fc.property(seeds, fc.integer({ min: 0, max: 8000 }), (s, offset) => {
        const r = rng(s);
        const obs = randomObservations(r, 4, 15);
        const at = new Date(Date.UTC(2026, 11, 1) + offset).toISOString();
        const { expired, kept } = sweepRange(shuffled(r, obs), observationKey, at);
        const ids = (xs: typeof obs) => xs.map((o) => o.id).sort();
        const ordered = indexOrder(obs, observationKey);
        return (
          JSON.stringify(ids(expired)) === JSON.stringify(ids(obs.filter((o) => o.startTime < at))) &&
          JSON.stringify(ids(kept)) === JSON.stringify(ids(obs.filter((o) => o.startTime >= at))) &&
          cutIndex(ordered, observationKey, at) === expired.length &&
          sweepRange(kept, observationKey, at).expired.length === 0
        );
      })
    );
  });

  it("reads a setting into the bounded range and refuses one outside it", () => {
    expect(retentionDays(undefined)).toBe(OBSERVATION_RETENTION.defaultDays);
    expect(retentionDays("7")).toBe(30);
    expect([retentionDays(0), retentionDays(7), retentionDays(9999)]).toEqual([1, 7, 400]);
    expect(retentionProblem(7)).toBeNull();
    expect([0, 401, 1.5, "7"].map((v) => retentionProblem(v) !== null)).toEqual([true, true, true, true]);
    expect(cutoff("2026-12-08T00:00:00.000Z", 7)).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("retention in the store", () => {
  const at = (iso: string) => ({ now: iso });
  // Each row is its own trace: traces are kept, rolled and deleted whole.
  const ob = (id: string, start: string) => normalizeObservation({ id, traceId: `t-${id}`, name: "step", startTime: start, endTime: start });

  async function world() {
    const repos = createMockRepositories();
    const owner = { ...(await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" })), plan: "Builder" } as AppContext;
    const systemId = await repos.systems.create({ workspaceId: owner.workspaceId, userId: owner.userId, name: "Kept", description: "" });
    return { repos, owner, systemId, obs: createWorkflowServices(repos).observability, governance: createBoundedServices(repos).governance };
  }
  const base = { archivedSystemRetentionDays: 365, inviteExpiryDays: 7, staleTokenDays: 90, auditRetentionDays: 365, signalRetentionDays: 365 };

  it("is set in the trust settings inside its range, and thirty days until it is", async () => {
    const { owner, obs, governance } = await world();
    expect((await obs.retention(owner, at("2026-12-08T00:00:00Z"))).days).toBe(30);
    expect((await governance.getTrustSettings(owner)).retention.observationRetentionDays).toBe(30);
    await expect(governance.updateRetentionPolicy(owner, { ...base, observationRetentionDays: 0 })).rejects.toThrow(/observationRetentionDays/);
    await expect(governance.updateRetentionPolicy(owner, { ...base, observationRetentionDays: 401 })).rejects.toThrow(/observationRetentionDays/);
    await governance.updateRetentionPolicy(owner, { ...base, observationRetentionDays: 7 });
    expect(await obs.retention(owner, at("2026-12-08T00:00:00Z"))).toEqual({ days: 7, cutoff: "2026-12-01T00:00:00.000Z" });
  });

  it("refuses rows that arrive expired, hides rows past the window, and the sweep deletes them", async () => {
    const { repos, owner, systemId, obs, governance } = await world();
    await governance.updateRetentionPolicy(owner, { ...base, observationRetentionDays: 7 });
    const batch = [ob("root", "2026-11-22T00:00:00Z"), ob("a", "2026-11-25T00:00:00Z"), ob("b", "2026-12-02T00:00:00Z"), ob("c", "2026-12-05T00:00:00Z")];
    const first = await obs.record(owner, systemId, { source: "pipes", payload: batch }, at("2026-11-28T00:00:00Z"));
    expect([first.added.length, first.expired]).toEqual([4, 0]);
    const late = at("2026-12-08T00:00:00Z");
    // The two expired traces are rolled into their days, so the observed graph still counts all four.
    const seen = await obs.graph(owner, systemId, {}, late);
    expect([seen.observed.observations, seen.observed.traces, seen.observed.days]).toEqual([4, 4, { first: "2026-11-22", last: "2026-12-05" }]);
    expect((await repos.documents.list<{ day: string }>(ROLLUP_KIND, { workspaceId: owner.workspaceId, refId: systemId })).map((d) => d.data.day).sort()).toEqual(["2026-11-22", "2026-11-25"]);
    const again = await obs.record(owner, systemId, { source: "pipes", payload: [ob("d", "2026-11-30T00:00:00Z"), ob("e", "2026-12-07T00:00:00Z")] }, late);
    expect([again.added.map((o) => o.id), again.expired, again.observations]).toEqual([["e"], 1, 3]);
    const stored = (await repos.documents.list<{ id: string }>(OBSERVATION_KIND, { workspaceId: owner.workspaceId, refId: systemId })).map((d) => d.data.id).sort();
    expect(stored).toEqual(["b", "c", "e"]);
    await obs.recordLineage(owner, systemId, [{ id: "ev-old", type: "x", source: "s", time: "2026-12-03T00:00:00Z" }], at("2026-12-04T00:00:00Z"));
    // The mock store is shared across tests, so other workspaces may be swept too; this one's rows are what is checked.
    const swept = await obs.sweepAll(at("2026-12-11T00:00:00Z"));
    expect(swept.observations).toBeGreaterThanOrEqual(1);
    expect(swept.lineage).toBeGreaterThanOrEqual(1);
    const left = (await repos.documents.list<{ id: string }>(OBSERVATION_KIND, { workspaceId: owner.workspaceId, refId: systemId })).map((d) => d.data.id).sort();
    expect(left).toEqual(["c", "e"]);
    expect(await repos.documents.list(BUS_LINEAGE_KIND, { workspaceId: owner.workspaceId, refId: systemId })).toEqual([]);
    expect(await obs.sweepAll(at("2026-12-11T00:00:00Z"))).toMatchObject({ observations: 0, lineage: 0 });
    // Counts outlive the rows: five traces, three of them rolled, one bus event rolled.
    expect((await obs.graph(owner, systemId, {}, at("2026-12-11T00:00:00Z"))).observed).toMatchObject({ traces: 5, observations: 5 });
    // A longer window does not reopen a rolled day: a row for it is refused.
    await governance.updateRetentionPolicy(owner, { ...base, observationRetentionDays: 400 });
    const reopened = await obs.record(owner, systemId, { source: "pipes", payload: [ob("f", "2026-12-02T05:00:00Z"), ob("g", "2026-12-06T00:00:00Z")] }, at("2026-12-11T00:00:00Z"));
    expect([reopened.added.map((o) => o.id), reopened.expired]).toEqual([["g"], 1]);
    const late2 = await obs.recordLineage(owner, systemId, [{ id: "ev-old", type: "x", source: "s", time: "2026-12-09T00:00:00Z" }, { id: "ev-day", type: "x", source: "s", time: "2026-12-03T01:00:00Z" }], at("2026-12-11T00:00:00Z"));
    expect(late2).toEqual({ added: 0, duplicates: 0, expired: 2 });
  });
});
