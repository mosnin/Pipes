// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentRunService } from "@/domain/services/agent_builder";
import { AgentPolicyService, DEFAULT_AGENT_POLICY } from "@/domain/services/agent_policy";
import { convexWorld } from "../support/convex-world";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("Convex builder records", () => {
  it("streams a complete builder run through the production adapter", async () => {
    const { repos, owner, run, key, agent } = await convexWorld();
    const service = new AgentRunService(repos);
    await service.streamRun(owner, { runId: run.id, message: "Design a reliable support workflow", systemName: "Routing" });
    const events = await agent.listRunEvents(key);
    expect(events.find((event) => event.type === "run_failed")).toBeUndefined();
    expect((await agent.listStageRecords(key)).length).toBeGreaterThan(2);
    expect((await agent.listToolCalls(key)).length).toBeGreaterThan(0);
    expect((await service.listProposals(owner, {})).length).toBeGreaterThan(0);
    expect((await agent.listEvaluationRecords(key)).length).toBeGreaterThan(0);
  });

  it("persists the administrator's policy, freezes run policy and updates usage in place", async () => {
    const { repos, owner, run, key, agent, other } = await convexWorld();
    const service = new AgentPolicyService(repos);
    const custom = { ...DEFAULT_AGENT_POLICY, cost: { ...DEFAULT_AGENT_POLICY.cost, maxRunCostUsd: 0.20 } };
    const original = await service.getPolicy(owner, {});
    const current = await service.updatePolicy(owner, { ...custom, expectedUpdatedAt: original.updatedAt });
    await expect(service.updatePolicy(owner, { ...DEFAULT_AGENT_POLICY, expectedUpdatedAt: original.updatedAt })).rejects.toMatchObject({ status: 409 });
    expect((await service.getPolicy(owner, {})).updatedAt).toBe(current.updatedAt);
    const snapshot = await service.resolveRunPolicySnapshot(owner, key);
    expect(snapshot.cost.maxRunCostUsd).toBe(0.20);
    await service.updatePolicy(owner, DEFAULT_AGENT_POLICY);
    expect((await service.resolveRunPolicySnapshot(owner, key)).id).toBe(snapshot.id);
    expect((await agent.listPolicyDecisionRecords(key)).map((x) => x.subject)).toEqual(["run_policy_snapshot"]);
    await service.recordRuntimeUsage(owner, { runId: run.id, providerCalls: 1, estimatedCostUsd: 0.003 });
    const initial = await agent.getRuntimeUsageRecord(key);
    await service.recordRuntimeUsage(owner, { runId: run.id, providerCalls: 2 });
    expect(await agent.getRuntimeUsageRecord(key)).toMatchObject({ id: initial?.id, providerCalls: 2, estimatedCostUsd: 0.003 });
    expect(await agent.getAgentPolicy({ workspaceId: other.workspaceId })).toBeNull();
  });

  it("filters evaluation records, preserves sources and isolates workspaces", async () => {
    const { key, agent, other } = await convexWorld();
    const at = new Date().toISOString();
    const entry = await agent.addEvaluationRecord({
      ...key, type: "validation_quality", scope: "run", status: "computed", score: { value: 0.75, label: "Pass" },
      signals: [{ key: "cases", value: 4, explanation: "fixtures" }], rationale: "Three of four", outcome: "good",
      subjectRef: key.runId, createdAt: at, updatedAt: at
    });
    expect(await agent.listEvaluationRecords({ ...key, scope: "run" })).toEqual([entry]);
    expect(await agent.listEvaluationRecords({ ...key, scope: "plan" })).toEqual([]);
    expect(await agent.listEvaluationRecords({ ...key, workspaceId: other.workspaceId })).toEqual([]);
    await expect(agent.addEvaluationRecord({ ...entry, workspaceId: other.workspaceId })).rejects.toThrow("Run not found");
    const lesson = await agent.addLearningArtifact({ ...key, type: "run_lesson", title: "Evidence", summary: "Check inputs", confidence: "medium", sourceEvaluationIds: [entry.id], createdAt: at });
    expect((await agent.listLearningArtifacts(key))[0]).toEqual(lesson);
  });

  it("scopes review, visibility and handoff writes and reads", async () => {
    const { key, agent, other, owner } = await convexWorld();
    const at = new Date().toISOString();
    const userId = owner.userId;
    const r = await agent.upsertRunReviewer({ ...key, userId, role: "Admin", status: "reviewing", joinedAt: at, updatedAt: at });
    await agent.upsertRunReviewer({ ...r, status: "idle" });
    expect(await agent.listRunReviewers(key)).toMatchObject([{ id: r.id, status: "idle" }]);
    const target = { targetType: "run" as const, targetId: key.runId };
    const thread = await agent.addReviewThread({ ...key, ...target, createdBy: userId, createdAt: at, status: "open" });
    const comment = await agent.addReviewComment({ ...key, ...target, authorId: userId, body: "Check timing", threadId: thread.id, createdAt: at });
    expect(await agent.listReviewComments({ ...key, threadId: thread.id })).toEqual([comment]);
    const answer = { threadId: thread.id, workspaceId: other.workspaceId, status: "resolved" as const, resolvedBy: userId, resolvedAt: at };
    expect(await agent.resolveReviewThread(answer)).toBe(false);
    expect(await agent.resolveReviewThread({ ...answer, workspaceId: owner.workspaceId })).toBe(true);
    expect(await agent.listReviewThreads(key)).toMatchObject([{ status: "resolved" }]);
    const handoff = await agent.addHandoffRecord({ ...key, fromUserId: userId, toUserId: userId, note: "Review", stage: "review", pendingApprovalCount: 0, openQuestions: [], unresolvedThreadIds: [], status: "pending", createdAt: at });
    expect(await agent.updateHandoffStatus({ handoffId: handoff.id, workspaceId: other.workspaceId, status: "accepted" })).toBe(false);
    expect(await agent.updateHandoffStatus({ handoffId: handoff.id, workspaceId: owner.workspaceId, status: "accepted" })).toBe(true);
    expect(await agent.listHandoffRecords(key)).toMatchObject([{ status: "accepted" }]);
  });
});
