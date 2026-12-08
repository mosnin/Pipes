import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { AgentRunService } from "@/domain/services/agent_builder";
import { AgentOperationsService } from "@/domain/services/agent_operations";
import { AgentCollaborationService } from "@/domain/services/agent_collaboration";
import { HandoffGenerationService } from "@/domain/services/handoff_generation";
import { mapProtocolError } from "@/lib/protocol/errors";
import type { AppContext } from "@/lib/repositories/contracts";

// Workspace A is the seeded one (wks_1, its owner usr_1). Workspace B belongs to a brand-new
// account, whose own workspace makes it Owner there. Nothing B does may read or change A.

const serverApp = vi.fn();
vi.mock("@/lib/composition/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/composition/server")>()), getServerApp: () => serverApp() }));

const now = () => new Date().toISOString();

async function world() {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const a = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  const b = await repos.users.provision({ externalId: "mock|intruder", email: "intruder@other.example", name: "Other Owner" });
  expect(b.workspaceId).not.toBe(a.workspaceId);
  expect(b.role).toBe("Owner");
  const systemId = (await repos.systems.list(a.workspaceId))[0].id;
  const bundle = await repos.systems.getBundle(systemId);
  const nodeId = bundle.nodes[0].id;
  const pipeId = bundle.pipes[0].id;
  await services.versions.create(a, systemId, "baseline");
  const versionId = (await repos.versions.list(systemId))[0].id;
  serverApp.mockResolvedValue({ ctx: b, services, repositories: repos });
  return { repos, services, a, b, systemId, nodeId, pipeId, versionId };
}

/** A foreign id must answer exactly as a missing one does. */
async function expectNotFound(promise: Promise<unknown>, kind: string) {
  const error = await promise.then(() => null, (e) => e);
  expect(error, `${kind} should be refused`).toBeTruthy();
  expect((error as Error).message).toBe(`${kind} not found.`);
  expect(mapProtocolError(error).status).toBe(404);
}

async function snapshot(repos: ReturnType<typeof createMockRepositories>, systemId: string) {
  const bundle = await repos.systems.getBundle(systemId);
  return JSON.stringify({ nodes: bundle.nodes, pipes: bundle.pipes, comments: bundle.comments, versions: bundle.versions.length });
}

describe("cross-tenant refusal: systems, graph, versions, export", () => {
  beforeEach(() => serverApp.mockReset());

  it("refuses every system service for another workspace's system, and says not found exactly as for a missing one", async () => {
    const { repos, services, b, systemId, nodeId, pipeId, versionId } = await world();
    // On every plan, so no entitlement check can answer first.
    await repos.entitlements.upsertPlanState({ workspaceId: b.workspaceId, plan: "Builder", status: "active" });
    const before = await snapshot(repos, systemId);

    for (const id of [systemId, "sys_missing"]) {
      await expectNotFound(services.systems.getBundle(b, id), "System");
      await expectNotFound(services.systems.archive(b, id), "System");
      await expectNotFound(services.systems.restore(b, id), "System");
      await expectNotFound(services.library.markOpened(b, id), "System");
      await expectNotFound(services.library.setFavorite(b, id, true), "System");
      await expectNotFound(services.library.setTags(b, id, ["x"]), "System");
      await expectNotFound(services.versions.list(b, id), "System");
      await expectNotFound(services.versions.create(b, id, "stolen"), "System");
      await expectNotFound(services.versions.restore(b, id, versionId), "System");
      await expectNotFound(services.schema.export(b, id), "System");
      await expectNotFound(services.importExport.exportSystem(b, id), "System");
      await expectNotFound(services.presence.list(b, id), "System");
      await expectNotFound(services.presence.upsert(b, { systemId: id }), "System");
      await expectNotFound(services.comments.add(b, { systemId: id, body: "hi" }), "System");
      await expectNotFound(services.graph.mutate(b, { action: "addNode", systemId: id, type: "Agent", title: "x" }), "System");
      await expectNotFound(services.ai.suggestEdits(b, id, "x"), "System");
      await expectNotFound(services.admin.inspectSystem(b, id), "System");
    }
    for (const id of [nodeId, "n_missing"]) {
      await expectNotFound(services.graph.mutate(b, { action: "updateNode", nodeId: id, title: "pwned" }), "Node");
      await expectNotFound(services.graph.mutate(b, { action: "deleteNode", nodeId: id }), "Node");
    }
    for (const id of [pipeId, "pipe_missing"]) await expectNotFound(services.graph.mutate(b, { action: "deletePipe", pipeId: id }), "Pipe");
    // A pipe in B's own system may not reach into A's nodes.
    const own = await services.systems.create(b, { name: "Mine" });
    const ownNode = (await services.graph.mutate(b, { action: "addNode", systemId: own, type: "Agent", title: "mine" })) as string;
    await expectNotFound(services.graph.mutate(b, { action: "addPipe", systemId: own, fromNodeId: ownNode, toNodeId: nodeId }), "Node");
    await expectNotFound(services.comments.add(b, { systemId: own, body: "hi", nodeId }), "Node");
    await expectNotFound(services.importExport.planMerge(b, await services.schema.export(b, own), systemId), "System");
    await expectNotFound(new HandoffGenerationService(repos).generate(b, { systemId, target: "codex" }), "System");
    await expectNotFound(services.protocol.createToken(b, { name: "x", capabilities: ["systems:read"], systemId }), "System");

    expect(await snapshot(repos, systemId)).toBe(before);
    expect((await repos.systems.get(systemId))?.archivedAt).toBeUndefined();
  });

  it("still serves the owning workspace", async () => {
    const { services, a, systemId, nodeId } = await world();
    expect((await services.systems.getBundle(a, systemId)).system.id).toBe(systemId);
    await services.graph.mutate(a, { action: "updateNode", nodeId, title: "Renamed" });
    expect((await services.systems.getBundle(a, systemId)).nodes.find((n) => n.id === nodeId)?.title).toBe("Renamed");
    expect((await services.versions.list(a, systemId)).length).toBeGreaterThan(0);
  });

  it("keeps a system-scoped token to its one system inside its own workspace", async () => {
    const { services, a, systemId, nodeId } = await world();
    const other = await services.systems.create({ ...a, plan: "Pro" }, { name: "Other" });
    const scoped: AppContext = { ...a, actorType: "agent", actorId: "tok_1", capabilities: ["graph:write"], systemScope: other };
    await expect(services.graph.mutate(scoped, { action: "updateNode", nodeId, title: "x" })).rejects.toMatchObject({ code: "SCOPE_VIOLATION" });
    await expect(services.systems.getBundle(scoped, systemId)).rejects.toMatchObject({ code: "SCOPE_VIOLATION" });
  });

  it("refuses the routes: system read and write, graph, versions, schema export", async () => {
    const { repos, systemId, nodeId, versionId } = await world();
    const before = await snapshot(repos, systemId);
    const params = { params: Promise.resolve({ systemId }) };

    const system = await import("@/app/api/systems/[systemId]/route");
    const read = await system.GET(new Request("http://localhost"), params);
    expect(read.status).toBe(404);
    expect((await read.json()).error).toBe("System not found.");
    for (const action of ["archive", "restore"]) {
      const res = await system.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ action }) }), params);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("System not found.");
    }

    const graph = await import("@/app/api/graph/route");
    for (const body of [{ action: "deleteNode", nodeId }, { action: "updateNode", nodeId, title: "x" }, { action: "addNode", systemId, type: "Agent", title: "x" }]) {
      const res = await graph.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify(body) }));
      expect((await res.json()).ok).toBe(false);
    }

    const versions = await import("@/app/api/systems/[systemId]/versions/route");
    expect((await (await versions.GET(new Request("http://localhost"), params)).json()).error).toBe("System not found.");
    expect((await (await versions.POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ name: "x" }) }), params)).json()).error).toBe("System not found.");
    expect((await (await versions.PUT(new Request("http://localhost", { method: "PUT", body: JSON.stringify({ versionId }) }), params)).json()).error).toBe("System not found.");

    const exportRoute = await import("@/app/api/schema-export/route");
    await expect(exportRoute.GET(new Request(`http://localhost/api/schema-export?systemId=${systemId}`))).rejects.toThrow("System not found.");

    expect(await snapshot(repos, systemId)).toBe(before);
  });

  it("refuses the protocol API for a token from another workspace", async () => {
    const { repos, services, b, systemId, nodeId } = await world();
    // Protocol tokens are a Pro feature: B pays, and still reaches nothing of A's.
    await repos.entitlements.upsertPlanState({ workspaceId: b.workspaceId, plan: "Builder", status: "active" });
    const token = await services.protocol.createToken({ ...b, plan: "Builder" }, { name: "B agent", capabilities: ["systems:read", "schema:read", "versions:read", "graph:write", "validation:read"] });
    const auth = { authorization: `Bearer ${token.secret}`, "content-type": "application/json" };
    const params = { params: Promise.resolve({ systemId }) };

    const get = await import("@/app/api/protocol/systems/[systemId]/route");
    const res = await get.GET(new Request("http://localhost", { headers: auth }), params);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("NOT_FOUND");

    const schema = await import("@/app/api/protocol/systems/[systemId]/schema/route");
    expect((await schema.GET(new Request("http://localhost", { headers: auth }), params)).status).toBe(404);

    const versions = await import("@/app/api/protocol/systems/[systemId]/versions/route");
    expect((await versions.GET(new Request("http://localhost", { headers: auth }), params)).status).toBe(404);

    const graph = await import("@/app/api/protocol/graph/route");
    const mutate = await graph.POST(new Request("http://localhost", { method: "POST", headers: auth, body: JSON.stringify({ action: "deleteNode", nodeId }) }));
    expect(mutate.status).toBe(404);

    const mcp = await import("@/app/api/mcp/route");
    const call = async (name: string, args: Record<string, unknown>) => (await (await mcp.POST(new Request("http://localhost", { method: "POST", headers: auth, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }))).json()).result;
    for (const [name, args] of [["get_workflow", { systemId }], ["validate_workflow", { systemId }], ["edit_workflow_graph", { systemId, action: "deleteNode", nodeId }]] as const) {
      const res = await call(name, args);
      expect(res.isError).toBe(true);
      expect(res.content[0].text).not.toMatch(/capability/);
    }
  });
});

describe("cross-tenant refusal: agent runs and proposals", () => {
  beforeEach(() => serverApp.mockReset());

  async function agentWorld() {
    const w = await world();
    const runs = new AgentRunService(w.repos);
    const session = await runs.createSession(w.a, { systemId: w.systemId, title: "A's session" });
    const { run } = await runs.createRun(w.a, { sessionId: session.id, systemId: w.systemId, message: "build" });
    const proposal = await w.repos.agentBuilder.addProposal({
      runId: run.id, sessionId: session.id, workspaceId: w.a.workspaceId, targetSystemId: w.systemId, actionId: "act_1", actionType: "delete_node",
      actor: { actorType: "user", actorId: w.a.userId, workspaceId: w.a.workspaceId }, payload: { actionType: "delete_node", nodeId: w.nodeId },
      rationale: "cleanup", riskClass: "review_required", applyMode: "review_required", sequence: 1, validationStatus: "valid", status: "pending_review", proposedAt: now()
    } as never);
    const approval = await w.repos.agentBuilder.addApprovalRequest({ runId: run.id, proposalId: proposal.id, workspaceId: w.a.workspaceId, systemId: w.systemId, targetType: "graph_action", targetRef: proposal.id, reason: "delete", status: "pending", requestedAt: now() });
    return { ...w, runs, session, run, proposal, approval };
  }

  it("refuses run control, replay and comparison from another workspace", async () => {
    const { repos, b, run } = await agentWorld();
    const ops = new AgentOperationsService(repos);
    for (const id of [run.id, "run_missing"]) {
      await expectNotFound(ops.pauseRun(b, id, "x"), "Run");
      await expectNotFound(ops.resumeRun(b, id), "Run");
      await expectNotFound(ops.cancelRun(b, id, "x"), "Run");
      await expectNotFound(ops.retryRun(b, id), "Run");
      await expectNotFound(ops.forkRun(b, id), "Run");
      await expectNotFound(ops.getReplay(b, id), "Run");
      await expectNotFound(ops.compareRuns(b, id, id), "Run");
      await expectNotFound(ops.assignExperimentVariant(b, { runId: id, experimentId: "e", variantId: "v" }), "Run");
    }
    expect((await repos.agentBuilder.getRun(run.id))?.status).toBe("created");
    expect((await repos.agentBuilder.listRunEvents({ sessionId: run.sessionId })).every((e) => e.workspaceId !== b.workspaceId)).toBe(true);
  });

  it("refuses a viewer controlling a run in their own workspace", async () => {
    const { repos, a, run } = await agentWorld();
    await expect(new AgentOperationsService(repos).cancelRun({ ...a, role: "Viewer" }, run.id, "x")).rejects.toThrow("Insufficient permissions.");
  });

  it("refuses approving or applying another workspace's proposal or approval", async () => {
    const { repos, runs, b, proposal, approval, systemId, nodeId } = await agentWorld();
    const before = await snapshot(repos, systemId);
    await expectNotFound(runs.reviewProposal(b, { proposalId: proposal.id, decision: "approved" }), "Proposal");
    await expectNotFound(runs.reviewProposal(b, { proposalId: proposal.id, decision: "rejected" }), "Proposal");
    await expectNotFound(runs.applyProposal(b, proposal.id), "Proposal");
    await expectNotFound(runs.reviewApproval(b, { requestId: approval.id, decision: "approved" }), "Approval");
    await expectNotFound(runs.reviewProposal(b, { proposalId: "prop_missing", decision: "approved" }), "Proposal");
    expect((await repos.agentBuilder.getProposal(proposal.id))?.status).toBe("pending_review");
    expect((await repos.agentBuilder.getApprovalRequest(approval.id))?.status).toBe("pending");
    expect((await repos.systems.getBundle(systemId)).nodes.some((n) => n.id === nodeId)).toBe(true);
    expect(await snapshot(repos, systemId)).toBe(before);
  });

  it("refuses run reads, session reads and new runs on another workspace's session or system", async () => {
    const { repos, runs, b, run, session, systemId } = await agentWorld();
    await expectNotFound(runs.listRunEvents(b, { runId: run.id }), "Run");
    await expectNotFound(runs.listRunEvents(b, { sessionId: session.id }), "Session");
    await expectNotFound(runs.listMessages(b, session.id), "Session");
    await expectNotFound(runs.listProposals(b, { runId: run.id }), "Run");
    await expectNotFound(runs.listProposals(b, { systemId }), "System");
    await expectNotFound(runs.listApprovals(b, { runId: run.id }), "Run");
    await expectNotFound(runs.listAppliedActions(b, { runId: run.id }), "Run");
    for (const read of [runs.getPlan, runs.listToolCalls, runs.listStageRecords, runs.listPlanRevisions, runs.listRoleActivities, runs.listProposalBatches, runs.listSubAgentTasks, runs.listSubAgentResults, runs.listSkillInvocations, runs.listOrchestrationSteps, runs.listReconciliationRecords, runs.getRunPolicy, runs.getRunPolicyEvents] as Array<(ctx: typeof b, runId: string) => Promise<unknown>>) {
      await expectNotFound(read.call(runs, b, run.id), "Run");
    }
    await expectNotFound(runs.listBatchDiffItems(b, { runId: run.id, batchId: "x" }), "Run");
    await expectNotFound(runs.reviewBatchSelection(b, { runId: run.id, batchId: "x", decision: "approve_all" }), "Run");
    await expectNotFound(runs.streamRun(b, { runId: run.id, message: "x" }), "Run");
    await expectNotFound(runs.createRun(b, { sessionId: session.id, message: "x" }), "Session");
    await expectNotFound(runs.createSession(b, { systemId }), "System");
    // Unfiltered lists show only the caller's own rows.
    expect(await runs.listProposals(b, {})).toEqual([]);
    expect(await runs.listApprovals(b, {})).toEqual([]);
    expect(await runs.listRunEvents(b, {})).toEqual([]);
    expect((await repos.agentBuilder.listProposals({})).length).toBeGreaterThan(0);
  });

  it("refuses collaboration on another workspace's run, thread or handoff", async () => {
    const { repos, a, b, run, approval } = await agentWorld();
    const collab = new AgentCollaborationService(repos);
    await expectNotFound(collab.getRunCollaboration(b, { runId: run.id }), "Run");
    await expectNotFound(collab.comments.addComment(b, { runId: run.id, targetType: "proposal_batch", targetId: "x", body: "x" }), "Run");
    await expectNotFound(collab.negotiation.requestRevision(b, { runId: run.id, targetType: "proposal_batch", targetId: "x", rationale: "x", requestedOutcome: "x" }), "Run");
    await expectNotFound(collab.approvals.addApprovalFeedback(b, { runId: run.id, approvalRequestId: approval.id, recommendation: "approve" }), "Run");
    await expectNotFound(collab.handoffs.create(b, { runId: run.id, toUserId: b.userId, note: "x" }), "Run");
    const comment = await collab.comments.addComment(a, { runId: run.id, targetType: "proposal_batch", targetId: "x", body: "mine" });
    const handoff = await collab.handoffs.create(a, { runId: run.id, toUserId: a.userId, note: "x" });
    await expectNotFound(collab.comments.resolveThread(b, { threadId: comment.threadId }), "Thread");
    await expectNotFound(collab.handoffs.accept(b, { handoffId: handoff.id }), "Handoff");
    expect((await repos.agentBuilder.getRun(run.id))?.status).toBe("created");
    expect((await repos.agentBuilder.listHandoffRecords({ runId: run.id }))[0]?.status).toBe("pending");
  });

  it("refuses the agent routes", async () => {
    const { proposal, run } = await agentWorld();
    const approve = await import("@/app/api/agent/proposals/[proposalId]/approve/route");
    const res = await approve.POST(new Request("http://localhost", { method: "POST", body: "{}" }), { params: Promise.resolve({ proposalId: proposal.id }) });
    expect((await res.json()).error).toBe("Proposal not found.");
    const cancel = await import("@/app/api/agent/runs/[runId]/cancel/route");
    expect((await (await cancel.POST(new Request("http://localhost", { method: "POST", body: "{}" }), { params: Promise.resolve({ runId: run.id }) })).json()).error).toBe("Run not found.");
    const replay = await import("@/app/api/agent/runs/[runId]/replay/route");
    expect((await (await replay.GET(new Request("http://localhost"), { params: Promise.resolve({ runId: run.id }) })).json()).error).toBe("Run not found.");
    const policy = await import("@/app/api/agent/runs/[runId]/policy-events/route");
    expect((await (await policy.GET(new Request("http://localhost"), { params: Promise.resolve({ runId: run.id }) })).json()).error).toBe("Run not found.");
  });
});
