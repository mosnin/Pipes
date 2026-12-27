// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createWorkflowServices } from "@/domain/workflow";
import { createBoundedServices } from "@/domain/services/bounded";
import { snapshotVersionId } from "@/domain/runs/version";
import { replay } from "@/domain/rails/journal";
import type { WorkflowSnapshot } from "@/domain/runs/types";
import { LOOP_ACTIVATION_KIND, LOOP_COHORT_KIND, LOOP_TIMER_KIND } from "@/domain/loops/kinds";
import { dispatchLoops } from "@/domain/loops/timers";
import { MCP_TOOLS } from "@/lib/mcp/tools";
import { convexWorld, localProvider } from "../support/convex-world";

vi.mock("@/lib/admetos/events", async (original) => ({ ...(await original<typeof import("@/lib/admetos/events")>()), drainSoon: () => undefined }));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const input = {
  objective: "Answer incoming requests",
  measures: [{ id: "rate", label: "Completion", source: { tool: "measure_loop", args: {}, path: "$.metrics.completionRate" },
    direction: "up", horizon: "P7D" }],
  triggers: [{ type: "manual" }, { type: "schedule", cron: "* * * * *", tz: "UTC" }],
  autonomy: "propose"
};
async function world(local = false) {
  const { repos, owner, other } = await (local ? localProvider() : convexWorld());
  const { userId, workspaceId } = owner;
  const systemId = await repos.systems.create({ userId, workspaceId, name: "Follow-up", description: "" });
  const workflow = createWorkflowServices(repos);
  const { loops, runs } = workflow;
  const freeze = vi.spyOn(runs, "snapshot");
  async function design(title: string) {
    const snapshot: WorkflowSnapshot = { nodes: [{ id: "work", type: "Action", title }], pipes: [], steps: {}, routes: {} };
    freeze.mockResolvedValue({ snapshot, workspaceId, versionId: await snapshotVersionId(snapshot), systemName: "Support" });
  }
  await design("Original");
  const { loop, version } = await loops.create(owner, { name: "Service quality", systemId, version: input });
  const admit = (idempotencyKey?: string) => loops.startRun(owner, loop.id, { trigger: "manual", input: "private data", idempotencyKey });
  const review = (activation?: string) => loops.followUp(owner, loop.id, activation);
  return { repos, owner, other, workflow, loops, runs, loop, version, design, admit, review };
}

describe("separate adoption decisions", () => {
  it("preserves the prior and candidate workflow, explicit gate and review revision together", async () => {
    const { loops, owner, loop, version, design, review, repos } = await world();
    expect(await review()).toBeNull();
    const initial = await loops.activate(owner, loop.id);
    const active = await loops.activate(owner, loop.id);
    expect(initial.activationId).toBe(active.activationId);
    await design("Replacement");
    const proposal = await loops.publishVersion(owner, loop.id, input);
    const proposed = proposal.version;
    await expect(loops.activate(owner, loop.id, proposed.id, { expectedRev: active.rev })).rejects.toMatchObject({ code: "conflict" });
    await expect(loops.activate(owner, loop.id, proposed.id, { gate: async () => ({ ok: false, reason: "No stronger evidence" }) })).rejects.toMatchObject({ code: "release_gate" });
    const gate = vi.fn(async () => ({ ok: true as const, replayId: "replay_1" }));
    const current = await loops.activate(owner, loop.id, proposed.id, { gate, expectedRev: proposal.loop.rev, sample: 7 });
    expect(gate).toHaveBeenCalledWith(loop.systemId, { loopId: loop.id, candidate: { loopVersionId: proposed.id, workflowVersionId: proposed.content.workflow.versionId },
      active: { loopVersionId: version.id, workflowVersionId: version.content.workflow.versionId } });
    expect(await review()).toMatchObject({ current: true, first: null, phase: "short_baseline", comparison: null, change: {
      by: { type: "user", id: owner.userId }, sample: 7, id: current.activationId, revision: current.rev, versionId: proposed.id, workflowVersionId: proposed.content.workflow.versionId,
      gate: "passed", replayId: "replay_1", previous: { versionId: version.id, workflowVersionId: version.content.workflow.versionId, activationId: initial.activationId } } });
    expect(await review(initial.activationId)).toMatchObject({ current: false, phase: "initial", first: null });
    expect(await repos.documents.list(LOOP_ACTIVATION_KIND, { workspaceId: owner.workspaceId })).toHaveLength(2);
    await expect(loops.activate(owner, loop.id, version.id, { sample: 101 })).rejects.toMatchObject({ code: "bad_request" });
  });

  it("will not apply a review after a racing release or a revoked membership", async () => {
    const { repos, owner, loop, loops, design, version, review } = await world();
    await design("Candidate");
    const proposal = await loops.publishVersion(owner, loop.id, input);
    await expect(loops.activate(owner, loop.id, proposal.version.id, { gate: async () => {
      await loops.activate(owner, loop.id, version.id);
      return { ok: true, replayId: "old" };
    } })).rejects.toMatchObject({ code: "conflict" });
    expect((await review())?.change.versionId).toBe(version.id);
    await expect(loops.activate(owner, loop.id, proposal.version.id, { gate: async () => {
      await repos.memberships.updateRole(owner.workspaceId, owner.userId, "Viewer");
      return { ok: true, replayId: "revoked" };
    } })).rejects.toMatchObject({ code: "conflict" });
    expect(await repos.documents.list(LOOP_ACTIVATION_KIND, { workspaceId: owner.workspaceId })).toHaveLength(1);
  });

  it("leaves a reviewed schedule intact when an agent proposes another version", async () => {
    const { loops, owner, loop, repos } = await world();
    const pin = await loops.activate(owner, loop.id, loop.latestVersionId, { schedules: true });
    const timer = await repos.documents.get(LOOP_TIMER_KIND, loop.id);
    await loops.publishVersion({ ...owner, actorType: "agent", actorId: "bot" }, loop.id, { ...input, autonomy: "act_with_approval" });
    expect(await repos.documents.get(LOOP_TIMER_KIND, loop.id)).toEqual(timer);
    const jobs = await dispatchLoops(repos, loops, new Date(Date.now() + 120_000));
    expect(jobs).toEqual([{ loopId: loop.id, runId: expect.any(String) }]);
    expect((await loops.followUp(owner, loop.id))?.first).toMatchObject({ activationId: pin.activationId, trigger: "schedule", id: jobs[0].runId });
  });
});

for (const provider of ["fixture", "local"]) {
  it.skipIf(provider === "local" && process.env.FABRIC1_LOAD !== "local")("uses admission order and preserves the first affected run with corrections and retries on " + provider, async () => {
    const { loops, runs, repos, owner, other, loop, version, review, admit } = await world(provider === "local");
    const first = await loops.activate(owner, loop.id, version.id, { sample: 5 });
    const old = [];
    for (let i = 0; i < 6; i++) old.push(await admit());
    const replacement = await loops.publishVersion(owner, loop.id, { ...input, autonomy: "act_with_approval" });
    const active = await loops.activate(owner, loop.id, replacement.version.id, { sample: 5, gate: async () => { throw Error("No workflow change"); } });
    expect(await review()).toMatchObject({ phase: "collecting", change: { gate: "same_workflow" }, before: { count: 5, open: 5, more: true }, first: null });
    const attempts = await Promise.all([admit("one"), admit("one"), admit("one")]);
    expect(new Set(attempts.map((r) => r.id)).size).toBe(1);
    const head = attempts[0];
    const current = [head, ...await Promise.all([admit(), admit("three"), admit(), admit("five")])];
    const surplus = await admit("outside");
    const watch = await review();
    expect(watch).toMatchObject({ phase: "pending", after: { count: 5, open: 5, more: true }, first: { id: head.id } });
    for (const r of old.slice(1)) await runs.complete(owner, r.id, { nodeId: "work", costMicros: 100, output: "private result" });
    await runs.cancel(owner, old[0].id); // Outside the trailing window, despite the late settlement.
    await runs.cancel(owner, surplus.id);
    for (const r of current.slice(1).reverse()) await runs.complete(owner, r.id, { nodeId: "work", costMicros: 125 });
    expect((await review())?.comparison?.adjusted).toMatchObject({ low: expect.closeTo(-0.2, 8), high: 0 });
    await runs.complete(owner, head.id, { nodeId: "work", costMicros: 125 });
    expect((await review())?.phase).toBe("complete");
    await runs.markWrong(owner, head.id);
    const receipt = await review();
    expect(receipt).toMatchObject({ first: { id: head.id, corrected: true, activationId: active.activationId },
      phase: "complete", before: { delivered: 5, canceled: 0, costMicros: 500 }, after: { delivered: 4, corrected: 1, canceled: 0, costMicros: 625, exception: { id: head.id } } });
    expect(receipt?.comparison?.raw.low).toBeCloseTo(-0.2);
    expect(JSON.stringify(receipt)).not.toMatch(/private (data|result)/);
    expect(replay(head.snapshot, await runs.events(owner, head.id))).toMatchObject({ loopActivationId: active.activationId, markedWrong: expect.any(Object) });
    await loops.pause(owner, loop.id);
    const repeat = await loops.activate(owner, loop.id, replacement.version.id, { sample: 5 });
    expect(repeat.activationId).not.toBe(active.activationId);
    await expect(admit("one")).rejects.toMatchObject({ code: "idempotency_conflict" });
    await expect(loops.startRun(owner, loop.id, { trigger: "manual", expectedActivationId: active.activationId })).rejects.toMatchObject({ code: "conflict" });
    expect(await review()).toMatchObject({ comparison: null, first: null, phase: "collecting", before: { delivered: 4, canceled: 1, corrected: 0 } });
    expect((await review(first.activationId))?.first?.id).toBe(old[0].id);
    expect((await review(active.activationId))?.first?.id).toBe(head.id);
    await expect(loops.followUp(other, loop.id, active.activationId)).rejects.toMatchObject({ code: "not_found" });
    await expect(loops.followUp({ ...owner, systemScope: "other" }, loop.id, active.activationId)).rejects.toMatchObject({ code: "not_found" });
    expect(await repos.documents.byCreation(LOOP_COHORT_KIND, other.workspaceId, active.activationId!, 6, "asc")).toEqual([]);
    expect((await loops.measure(owner, loop.id)).count).toBe(6);
    await loops.pause(owner, loop.id);
    expect((await review())?.phase).toBe("interrupted");
  }, 60_000);
}

it("returns scoped compact follow-up evidence to agents and rejects ambiguous selectors", async () => {
  const { loops, loop, owner, repos, workflow, admit } = await world();
  const active = await loops.activate(owner, loop.id);
  const run = await admit("test");
  const measure = MCP_TOOLS.find((t) => t.name === "measure_loop")!;
  const args = { loopId: loop.id, view: "followUp" };
  const ctx = { ...owner, actorType: "agent" as const, actorId: "operator", capabilities: ["systems:read", "runs:read"] };
  const tc = { workflow, services: createBoundedServices(repos), repositories: repos, ctx };
  const result = await measure.handler(args, tc);
  expect(result).toMatchObject({ phase: "initial", id: active.activationId, firstRun: run.id, after: { open: 1 } });
  expect(JSON.stringify(result)).not.toContain(owner.actorId);
  expect(JSON.stringify(result)).not.toContain("private data");
  expect(await measure.handler({ ...args, view: "triggers" }, tc)).toMatchObject({ groups: [{ group: "manual" }] });
  await expect(measure.handler({ ...args, versionId: active.activeVersionId }, tc)).rejects.toMatchObject({ code: "bad_request" });
  await expect(measure.handler({ ...args, activationId: "not-this-loop" }, tc)).rejects.toMatchObject({ code: "not_found" });
  await expect(measure.handler(args, { ...tc, ctx: { ...ctx, capabilities: ["runs:read"] } })).rejects.toMatchObject({ code: "not_allowed" });
  await expect(measure.handler(args, { ...tc, ctx: { ...ctx, capabilities: ["systems:read"] } })).rejects.toMatchObject({ code: "not_allowed" });
  await expect(measure.handler(args, { ...tc, ctx: { ...ctx, systemScope: "different" } })).rejects.toMatchObject({ code: "not_found" });
});

it("keeps the first admission available beyond the version history limit and refuses a foreign pointer", async () => {
  const { loops, repos, owner, loop, review, admit } = await world();
  const initial = await loops.activate(owner, loop.id, loop.latestVersionId, { sample: 5 });
  const first = await admit("retained");
  const header = await repos.documents.get(LOOP_COHORT_KIND, first.id);
  expect(header).not.toBeNull();
  const entries = Array.from({ length: 161 }, (_, n) => {
    const id = "synthetic_" + n;
    const data = { ...header!.data as object, id, status: "completed" };
    return { id, workspaceId: owner.workspaceId, data };
  });
  const [lead, ...rest] = entries;
  const committed = await repos.documents.commit({
    put: { ...lead, kind: LOOP_COHORT_KIND, refId: initial.activationId, expectedRev: -1 },
    inserts: rest.map((row) => ({ ...row, kind: LOOP_COHORT_KIND, refId: initial.activationId }))
  });
  expect(committed.ok).toBe(true);
  expect(await review()).toMatchObject({ first: { id: first.id }, after: { count: 5, open: 1, delivered: 4, more: true } });
  const second = await loops.create(owner, { name: "Other", systemId: loop.systemId, version: input });
  await expect(loops.followUp(owner, second.loop.id, initial.activationId)).rejects.toMatchObject({ code: "not_found" });
});
