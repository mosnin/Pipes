import { describe, expect, it } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { AgentRunService } from "@/domain/services/agent_builder";
import { AgentOperationsService } from "@/domain/services/agent_operations";

const ctx = { userId: "usr_1", workspaceId: "wks_1", role: "Owner", plan: "Pro", actorType: "user" as const, actorId: "usr_1" };

describe("agent operations and tuning", () => {
  it("supports pause resume cancel retry and fork control", async () => {
    const repos = createMockRepositories();
    const runService = new AgentRunService(repos);
    const ops = new AgentOperationsService(repos);
    const systemId = (await repos.systems.list(ctx.workspaceId))[0]?.id;
    if (!systemId) throw new Error("missing system");
    const session = await runService.createSession(ctx as never, { systemId, title: "Ops" });
    const created = await runService.createRun(ctx as never, { sessionId: session.id, systemId, message: "start" });

    await ops.pauseRun(ctx as never, created.run.id, "operator check");
    expect((await repos.agentBuilder.getRun(created.run.id))?.status).toBe("blocked");
    await ops.resumeRun(ctx as never, created.run.id);
    expect((await repos.agentBuilder.getRun(created.run.id))?.status).toBe("running");
    const retried = await ops.retryRun(ctx as never, created.run.id);
    const forked = await ops.forkRun(ctx as never, created.run.id);
    expect(retried.id).not.toBe(created.run.id);
    expect(forked.run.id).not.toBe(created.run.id);
    await ops.cancelRun(ctx as never, created.run.id, "stop");
    expect((await repos.agentBuilder.getRun(created.run.id))?.status).toBe("canceled");
  });

  it("provides replay and comparison summaries", async () => {
    const repos = createMockRepositories();
    const runService = new AgentRunService(repos);
    const ops = new AgentOperationsService(repos);
    const systemId = (await repos.systems.list(ctx.workspaceId))[0]?.id;
    if (!systemId) throw new Error("missing system");
    const session = await runService.createSession(ctx as never, { systemId, title: "Replay" });
    const r1 = await runService.createRun(ctx as never, { sessionId: session.id, systemId, message: "one" });
    const r2 = await runService.createRun(ctx as never, { sessionId: session.id, systemId, message: "two" });
    await runService.streamRun(ctx as never, { runId: r1.run.id, message: "one" });
    await runService.streamRun(ctx as never, { runId: r2.run.id, message: "two" });
    const replay = await ops.getReplay(ctx as never, r1.run.id);
    const comparison = await ops.compareRuns(ctx as never, r1.run.id, r2.run.id);
    expect(replay.summary.stageCount).toBeGreaterThan(0);
    expect(typeof comparison.leftScore).toBe("number");
  }, 15000);

  it("supports preset selection and experiment variant assignment", async () => {
    const repos = createMockRepositories();
    const runService = new AgentRunService(repos);
    const ops = new AgentOperationsService(repos);
    const systemId = (await repos.systems.list(ctx.workspaceId))[0]?.id;
    if (!systemId) throw new Error("missing system");
    const session = await runService.createSession(ctx as never, { systemId, title: "Tuning" });
    const created = await runService.createRun(ctx as never, { sessionId: session.id, systemId, message: "test" });

    const active = await ops.setActivePreset(ctx as never, "cautious_review_preset");
    const presets = await ops.listBuilderPresets(ctx as never);
    const assignment = await ops.assignExperimentVariant(ctx as never, { runId: created.run.id, experimentId: "exp_1", variantId: "variant_a" });
    const outcome = await ops.summarizeExperimentOutcomes(ctx as never, "exp_1");

    expect(active.presetId).toBe("cautious_review_preset");
    expect(presets.length).toBeGreaterThan(0);
    expect(assignment.variantId).toBe("variant_a");
    expect(outcome[0]?.runCount).toBeGreaterThan(0);
  });
});

it("pins a workspace preset, refuses unauthorized selection and holds every cautious edit", async () => {
  const repos = createMockRepositories();
  const service = new AgentRunService(repos);
  const ops = new AgentOperationsService(repos);
  const actor = ctx as never;
  const systemId = (await repos.systems.list(ctx.workspaceId))[0].id;
  const session = await service.createSession(actor, { systemId, title: "Review" });
  const { run } = await service.createRun(actor, { sessionId: session.id, systemId, message: "Add notes" });
  await expect(ops.setActivePreset(actor, "other")).rejects.toThrow();
  for (const who of [{ ...ctx, actorType: "agent" }, { ...ctx, role: "Editor" }]) {
    await expect(ops.setActivePreset(who as never, "fast_draft_preset")).rejects.toThrow();
  }
  await ops.setActivePreset(actor, "cautious_review_preset");
  const race = await Promise.allSettled([1, 2].map(() => service.streamRun(actor, { runId: run.id, message: "Add notes" })));
  expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const requests = await service.listApprovals(actor, { runId: run.id, status: "pending" });
  expect(requests.length).toBeGreaterThan(1);
  expect(await service.listAppliedActions(actor, { runId: run.id })).toHaveLength(0);
  await ops.setActivePreset(actor, "fast_draft_preset");
  expect((await ops.listBuilderPresets(actor)).filter((p) => p.active).map((p) => p.id)).toEqual(["fast_draft_preset"]);
  expect((await repos.agentBuilder.getRunPolicySnapshot({ runId: run.id }))?.presetId).toBe("cautious_review_preset");
  const decision = { requestId: requests[0].id, decision: "approved" as const };
  await expect(service.reviewApproval({ ...ctx, actorType: "agent" } as never, decision)).rejects.toThrow();
  const competing = await Promise.allSettled([service.reviewApproval(actor, decision),
    service.reviewProposal(actor, { proposalId: requests[0].proposalId, decision: "approved" })]);
  expect(competing.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await repos.agentBuilder.getRun(run.id))?.status).toBe("waiting_for_approval");
  expect(await service.listAppliedActions(actor, { runId: run.id })).toHaveLength(1);
  for (const request of requests.slice(1)) await service.reviewApproval(actor, { ...decision, requestId: request.id });
  expect((await repos.agentBuilder.getRun(run.id))?.status).toBe("completed");
  expect(await service.listApprovals(actor, { runId: run.id, status: "pending" })).toHaveLength(0);
}, 20000);
