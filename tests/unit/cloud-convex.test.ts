// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { convexWorld } from "../support/convex-world";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { activity, overview, queue, reviews } from "@/domain/cloud/overview";
import { neighborhood, workGraph } from "@/domain/cloud/topology";
import { graphNeighbors, projection, syncProjection } from "@/lib/cloud/aura";
import { createRunService } from "@/domain/runs/service";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const fixture = async () => {
  const { repos, owner, other } = await convexWorld();
  let clock = Date.now();
  const runtime = { repos, runs: createRunService(repos), now: () => clock };
  const library = catalog(runtime);
  const jobs = projects(runtime);
  const version = await library.draft(owner, { plan: {
    name: "Synthetic audit", goal: "Review a fixture",
    tasks: [{ id: "look", title: "Read", role: "Reader", failureRate: 0 }, { id: "check", title: "Review", kind: "approval", needs: ["look"], costMicros: 0, failureRate: 0 }]
  } });
  const report = await library.evaluateVersion(owner, version.id);
  await library.review(owner, version.id, "publish", report.id);
  const { id } = await jobs.start(owner, version.id, "Restricted text", "launch");
  return { id, owner, other, jobs, repos, now: () => clock, tick: (ms: number) => { clock += ms; } };
};

describe("Convex fleet", () => {
  it("dispatches once, exposes expired leases, and removes completed work from all active queues", async () => {
    const { id, owner, other, jobs, repos, now, tick } = await fixture();
    expect((await queue(repos, other, now())).ready).toHaveLength(0);
    expect((await queue(repos, owner, now(), "NoRole")).ready).toHaveLength(0);
    expect((await queue(repos, owner, now(), "Reader")).ready).toMatchObject([{ id, roles: ["Reader"] }]);
    const claims = await Promise.all(Array.from({ length: 12 }, (_, i) => jobs.execute(owner, id, { op: "claim", leaseSeconds: 15 }, "take-" + i)));
    expect(claims.filter((x) => x.work)).toHaveLength(1);
    expect(await queue(repos, owner, now())).toEqual({ ready: [], due: [], more: false });
    tick(16000);
    expect((await queue(repos, owner, now())).due).toEqual([id]);
    await jobs.execute(owner, id, { op: "sync" }, "check-expiry");
    const attempt = await jobs.execute(owner, id, { op: "claim", role: "Reader" }, "second");
    expect(attempt.work?.attempt).toBe(2);
    await jobs.execute(owner, id, { op: "report", taskId: "look", attempt: 2, success: true, costMicros: 0, result: "Private receipt" }, "done");
    expect((await reviews(repos, owner)).items).toMatchObject([{ project: id, id: "check" }]);
    expect((await reviews(repos, other)).items).toEqual([]);
    expect(JSON.stringify(await activity(repos, owner))).not.toMatch(/Restricted text|Private receipt/);
    await jobs.execute(owner, id, { op: "decide", taskId: "check", approve: true, result: "OK" }, "approve");
    expect((await reviews(repos, owner)).items).toEqual([]);
    expect((await queue(repos, owner, now() + 1e7)).due).toEqual([]);
    expect((await overview(repos, owner)).projects).toMatchObject([{ id, state: "completed" }]);
  });

  it("projects opaque IDs, bounds traversal and intersects graph results with current permissions", async () => {
    const { repos, owner, other, id } = await fixture();
    const graph = workGraph(await overview(repos, owner));
    const focus = "project:" + id;
    expect(neighborhood(graph, focus, 2)?.links.length).toBe(2);
    expect(neighborhood(graph, focus, 2, 2)?.more).toBe(true);
    expect(neighborhood(workGraph(await overview(repos, other)), focus)).toBeNull();
    const key = "synthetic".repeat(5);
    const scoped = projection(graph, owner.workspaceId, key);
    const reversed = projection({ nodes: [...graph.nodes].reverse(), links: [...graph.links].reverse() }, owner.workspaceId, key);
    expect(reversed.version).toBe(scoped.version);
    expect(JSON.stringify(scoped)).not.toMatch(/Restricted text|Synthetic audit|sys_|prj_|bp_/);
    expect(projection(graph, other.workspaceId, key).nodes).not.toEqual(scoped.nodes);
    const config = { url: "https://example.test", user: "test", password: "test", key };
    const response = (row: unknown[]) => async () => Response.json({ data: { values: [row] } });
    const result = await graphNeighbors(config, graph, owner.workspaceId, focus, response([100, scoped.nodes.map((n) => n.id)]));
    expect(result?.keys).toEqual([graph.links.find((l) => l.to === focus)?.from]);
    await expect(syncProjection(config, graph, owner.workspaceId, 100, response([]))).rejects.toThrow("newer graph");
    await expect(syncProjection(config, graph, owner.workspaceId, 100, response([scoped.version]))).resolves.toMatchObject({ at: 100, objects: graph.nodes.length });
  });
});
