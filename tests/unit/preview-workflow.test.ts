// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createWorkflow, portable } from "@/app/preview/workflow";
import { createSample } from "@/app/preview/sample";
import { inspectPaths } from "@/domain/simulation/paths";
import { validateSystem } from "@/domain/validation";
import { sampleSystemId } from "@/lib/convex/mockData";
import { createBoundedServices } from "@/domain/services/bounded";
import { createMockRepositories } from "@/lib/repositories/mock";

describe("portable workspace draft", () => {
  it("keeps immutable versions across edits, undo, redo and history forks", () => {
    const flow = createWorkflow();
    const v1 = flow.pin();
    const second = flow.apply({ action: "insert", type: "HumanApproval", placement: { split: "pipe_1" } });
    expect(second.pipes).toHaveLength(5);
    expect(flow.simulate().trace.steps).toHaveLength(6);
    expect(flow.simulate(undefined, v1).trace.steps).toHaveLength(5);
    expect(flow.apply({ action: "undo" }).id).toBe(v1);
    expect(flow.apply({ action: "redo" })).toBe(second);
    flow.apply({ action: "undo" });
    expect(flow.apply({ action: "name", name: "Escalation" }).id).not.toBe(second.id);
    expect(flow.canRedo()).toBe(false);
    expect(flow.simulate(undefined, v1).snapshot.name).toBe("Support triage router");
    expect(() => createWorkflow().simulate(undefined, second.id)).toThrow(/version/);
  });
  it("rejects impossible splices atomically and cleans up ports on removal", () => {
    const flow = createWorkflow();
    const before = flow.read();
    expect(() => flow.apply({ action: "insert", type: "Input", placement: { split: "pipe_1" } })).toThrow();
    expect(flow.read()).toBe(before);
    expect(flow.canUndo()).toBe(false);
    expect(() => flow.apply({ action: "link", source: "n_input", target: "n_classifier" })).toThrow(/already/);
    const next = flow.apply({ action: "delete", nodes: ["n_classifier"] });
    expect(next.pipes).toHaveLength(2);
    expect(next.ports.some((p) => p.nodeId === "n_classifier")).toBe(false);
    flow.apply({ action: "undo" });
    expect(flow.read()).toBe(before);
  });
  it("exports a clean single workflow that the normal import path can reconstruct", async () => {
    const flow = createWorkflow();
    flow.apply({ action: "name", name: "Policy lookup" });
    flow.apply({ action: "insert", type: "Router", placement: { split: "pipe_2" } });
    const id = flow.read().nodes.at(-1)!.id;
    flow.apply({ action: "edit", id, title: "Check policy", description: "Check the region" });
    flow.apply({ action: "link", source: id, target: "n_unlinked" });
    flow.apply({ action: "move", id, x: 420, y: 144 });
    const doc = portable(flow.read());
    expect(doc).toMatchObject({ systems: [{ name: "Policy lookup" }], users: [], roles: [], comments: [], versions: [], workspaces: [], invites: [], agentTokens: [], simulationRuns: [] });
    expect(JSON.stringify(doc)).not.toMatch(/@pipes|ptk_|usr_1|wks_1/);
    expect(doc.nodes.at(-1)?.position).toEqual({ x: 420, y: 144 });
    expect(validateSystem(doc.systems[0], doc.nodes, doc.ports, doc.pipes).isValid).toBe(true);
    const repos = createMockRepositories();
    const services = createBoundedServices(repos);
    const user = await repos.users.provision({ externalId: "mock|preview", name: "Owner", email: "owner@example.test" });
    const ctx = { ...user, plan: "Builder" as const };
    await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: ctx.plan, status: "active" });
    const result = await services.importExport.importSchema(ctx, JSON.stringify(doc), "new");
    if (!("systemId" in result) || !result.systemId) throw new Error("Expected an imported workflow");
    const imported = await services.systems.getBundle(ctx, result.systemId);
    expect(imported.system.name).toBe("Policy lookup");
    expect(imported.nodes.map((n) => n.title)).toEqual(doc.nodes.map((n) => n.title));
    expect(inspectPaths(imported.nodes, imported.pipes)).toMatchObject({ reachable: 7, steps: 7, available: 6, covered: 6 });
  });
  it("stores historical traces and pins a system's workflow at design time", async () => {
    const sample = createSample({ id: "space", name: "Space", seed: "empty" });
    const flow = sample.workflow;
    const old = flow.read();
    sample.simulate();
    const recorded = sample.snapshot().runs[0].id;
    const { id: version } = await sample.write({ action: "draft", plan: {
      name: "Support handoff", goal: "Triage support tickets",
      tasks: [{ id: "triage", title: "Check", kind: "workflow", workflowId: sampleSystemId, failureRate: 0 }]
    } }) as { id: string };
    flow.apply({ action: "insert", type: "Guardrail", placement: { split: "pipe_2" } });
    expect(sample.simulation(recorded)?.snapshot).toBe(old);
    const { id: report } = await sample.write({ action: "evaluate", version, options: { trials: 160, seed: 5 } }) as { id: string };
    await sample.write({ action: "review", decision: "publish", version, report });
    const { id } = await sample.write({ action: "launch", version, input: "Trial" }) as { id: string };
    expect(sample.team(id)).toBe(1);
    const child = sample.snapshot().runs[0];
    expect(child).toMatchObject({ versionId: old.id, stepCount: 5, projectId: id, status: "completed" });
    expect(sample.simulation(child.id)?.snapshot).toBe(old);
    expect(sample.simulate().steps).toHaveLength(6);
  });
});
