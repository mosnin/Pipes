import { describe, expect, it } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { createWorkflowServices } from "@/domain/workflow";
import { canonicalJson, snapshotVersionId } from "@/domain/runs/version";

// A run's version is the hash of what it froze, never the name of whatever version was newest.

async function world() {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const ctx = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const owner = { ...ctx, plan: "Builder" as const };
  const systemId = (await repos.systems.list(ctx.workspaceId))[0]!.id;
  const runs = createWorkflowServices(repos).runs;
  return { repos, services, ctx: owner, systemId, runs };
}

describe("run versions", () => {
  it("serializes equal content the same way, whatever the key order", () => {
    expect(canonicalJson({ b: 1, a: [{ d: undefined, c: 2 }] })).toBe(canonicalJson({ a: [{ c: 2 }], b: 1 }));
  });

  it("labels a run with the hash of the snapshot it froze", async () => {
    const { ctx, systemId, runs } = await world();
    const run = await runs.start(ctx, { systemId, trigger: "mcp" });
    expect(run.versionId).toMatch(/^wfv_[0-9a-f]{32}$/);
    expect(run.versionId).toBe(await snapshotVersionId(run.snapshot));
    const again = await runs.start(ctx, { systemId, trigger: "mcp" });
    expect(again.versionId).toBe(run.versionId);
  });

  it("names a run only while the graph is the named one", async () => {
    const { ctx, services, systemId, runs } = await world();
    await services.versions.create(ctx, systemId, "v1");
    const named = await runs.start(ctx, { systemId, trigger: "mcp" });
    expect(named.versionName).toBe("v1");

    // Edit after naming: the run must not claim it ran v1.
    await services.graph.mutate(ctx, { action: "addNode", systemId, type: "Agent", title: "Added after v1", x: 10, y: 10 });
    const edited = await runs.start(ctx, { systemId, trigger: "mcp" });
    expect(edited.versionName).toBeUndefined();
    expect(edited.versionId).not.toBe(named.versionId);
    expect(edited.versionId).toBe(await snapshotVersionId(edited.snapshot));
    expect(edited.snapshot.nodes.some((n) => n.title === "Added after v1")).toBe(true);

    // Naming the new graph names the runs that freeze it.
    await services.versions.create(ctx, systemId, "v2");
    const renamed = await runs.start(ctx, { systemId, trigger: "mcp" });
    expect(renamed.versionName).toBe("v2");
    expect(renamed.versionId).toBe(edited.versionId);
  });
});
