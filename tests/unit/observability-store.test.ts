import { describe, expect, it, vi } from "vitest";
import { createWorkflowServices } from "@/domain/workflow";
import { TRACE_QUEUE } from "@/domain/cloud/kinds";
import { RUN_EVENT_KIND } from "@/domain/rails/journal";
import type { RunEvent } from "@/domain/rails/types";
import { BUS_LINEAGE_KIND, NAME_BINDING_KIND, OBSERVATION_KIND } from "@/domain/services/observability";
import { createMockRepositories } from "@/lib/repositories/mock";
import type { AppContext } from "@/lib/repositories/contracts";
import { LANGFUSE_ROWS, OTLP_REQUEST, PLANTED_OUTPUT, PLANTED_PROMPT } from "../support/observability-fixtures";

vi.setConfig({ testTimeout: 300_000 });
// The fixtures are dated 2026-12-01; pin the clock so the default thirty-day retention window keeps them.
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T00:00:00Z") });

async function world() {
  const repos = createMockRepositories();
  const seeded = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  const owner: AppContext = { ...seeded, plan: "Builder" };
  const viewer: AppContext = { ...owner, userId: "usr_viewer", actorId: "usr_viewer", role: "Viewer" };
  const other = await repos.users.provision({ externalId: "mock|usr_2", email: "other@pipes.local", name: "Sam Okafor" });
  const intruder: AppContext = { ...other, plan: "Builder" };
  const systemId = await repos.systems.create({ workspaceId: owner.workspaceId, userId: owner.userId, name: "Observed", description: "" });
  const node = (title: string, type: string) => repos.graph.addNode({ systemId, type, title, x: 0, y: 0 });
  const plan = await node("Plan", "Agent");
  const fetch = await node("Fetch", "Tool");
  const ship = await node("Ship", "Action");
  await repos.graph.addPipe({ systemId, fromNodeId: plan, toNodeId: fetch });
  await repos.graph.addPipe({ systemId, fromNodeId: fetch, toNodeId: ship });
  return { repos, owner, viewer, intruder, systemId, plan, fetch, ship, obs: createWorkflowServices(repos).observability };
}
const refusal = (p: Promise<unknown>) => p.then(() => null, (e: Error & { code?: string }) => e.code ?? e.constructor.name);

/** Langfuse rows bound to this world's nodes, with the planted prompt and output still in them. */
const langfuseFor = (plan: string, fetch: string) => LANGFUSE_ROWS.map((r) => (r.id === "obs-gen-1" ? { ...r, metadata: { ...r.metadata, "pipes.node.id": plan } } : r.id === "obs-tool-1" ? { ...r, metadata: { "pipes.node.id": fetch } } : r));

describe("the observation store", () => {
  it("never persists a payload: the stored rows hold neither the prompt nor the output", async () => {
    const { repos, owner, systemId, plan, fetch, obs } = await world();
    const otlp = JSON.parse(JSON.stringify(OTLP_REQUEST).replaceAll("SYSTEM", systemId));
    await obs.record(owner, systemId, { source: "otlp", payload: otlp });
    await obs.record(owner, systemId, { source: "langfuse", payload: langfuseFor(plan, fetch) });
    await obs.recordLineage(owner, systemId, [{ id: "ev-1", type: "com.example.done", source: "example", time: "2026-12-01T10:00:00Z", data: { text: PLANTED_PROMPT } }]);
    const rows = [];
    for (const kind of [OBSERVATION_KIND, BUS_LINEAGE_KIND, NAME_BINDING_KIND]) rows.push(...(await repos.documents.list(kind, { workspaceId: owner.workspaceId })));
    expect(rows.length).toBe(7);
    const persisted = JSON.stringify(rows);
    expect(persisted).not.toContain("PLANTED-PROMPT");
    expect(persisted).not.toContain("PLANTED-OUTPUT");
    expect(PLANTED_OUTPUT.startsWith("PLANTED-OUTPUT")).toBe(true);
  });

  it("ingests idempotently, compares with the designed workflow, and expands one trace", async () => {
    const { owner, viewer, systemId, plan, fetch, ship, obs } = await world();
    const first = await obs.record(owner, systemId, { source: "langfuse", payload: langfuseFor(plan, fetch) });
    const again = await obs.record(owner, systemId, { source: "langfuse", payload: langfuseFor(plan, fetch) });
    expect([first.added.length, again.added.length, again.duplicates, again.observations]).toEqual([3, 0, 3, 3]);
    const g = await obs.graph(viewer, systemId, { traceId: "trace-1" });
    expect(g.observed.nodes.map((n) => n.key)).toEqual([`node:${fetch}`, `node:${plan}`, "trace:planner"].sort());
    expect(g.comparison.designedOnly).toEqual({ nodes: [`node:${ship}`], edges: [[`node:${fetch}`, `node:${ship}`]] });
    expect(g.comparison.both.edges).toEqual([[`node:${plan}`, `node:${fetch}`]]);
    expect(g.comparison.observedOnly).toEqual({ nodes: [], edges: [] });
    expect(g.trace?.expanded.nodes.map((n) => n.id)).toEqual(["obs-root-1", "obs-gen-1", "obs-tool-1"]);
    // The window defaults to the span observed: one trace, the planner's steps on the bound nodes.
    expect(g.operations).toMatchObject({ traces: 1, window: { start: "2026-12-01T10:00:00.000Z", end: "2026-12-01T10:00:09.000Z" } });
    expect(g.operations?.nodes.map((n) => [n.key, n.visits])).toEqual([[`node:${fetch}`, 1], [`node:${plan}`, 1]].sort());
    expect(g.operations?.bottleneck).toBe(`node:${plan}`);
    const empty = await obs.graph(viewer, systemId, { from: "2026-12-02T00:00:00Z" });
    expect(empty.observed.observations).toBe(0);
  });

  it("binds by a confirmed name mapping, and an explicit node id still wins", async () => {
    const { owner, systemId, plan, ship, obs } = await world();
    await obs.bindNames(owner, systemId, { fetch: ship, plan: ship });
    await obs.record(owner, systemId, { source: "langfuse", payload: langfuseFor(plan, "") .map((r) => (r.id === "obs-tool-1" ? { ...r, metadata: {} } : r)) });
    const keys = (await obs.graph(owner, systemId)).observed.nodes.map((n) => n.key);
    expect(keys).toEqual([`node:${plan}`, `node:${ship}`, "trace:planner"].sort());
    expect(await refusal(obs.bindNames(owner, systemId, { fetch: "nd_elsewhere" }))).toBe("bad_request");
  });

  it("reads Pipes' own journal for a run of this system only", async () => {
    const { repos, owner, systemId, plan, fetch, obs } = await world();
    const actor = { type: "user" as const, id: owner.userId };
    const put = (runId: string, e: Omit<RunEvent, "runId" | "actor">) => repos.documents.put({ kind: RUN_EVENT_KIND, id: `${runId}:${e.seq}`, workspaceId: owner.workspaceId, refId: runId, data: { ...e, runId, actor } });
    await put("run_a", { seq: 1, at: "2026-12-01T08:00:00Z", type: "run.started", data: { systemId, input: PLANTED_PROMPT, startNodeId: plan } });
    await put("run_a", { seq: 2, at: "2026-12-01T08:00:02Z", type: "step.completed", data: { nodeId: plan, outcome: "success", output: PLANTED_OUTPUT, next: fetch } });
    await put("run_a", { seq: 3, at: "2026-12-01T08:00:05Z", type: "step.completed", data: { nodeId: fetch, outcome: "success" } });
    await put("run_b", { seq: 1, at: "2026-12-01T08:00:00Z", type: "run.started", data: { systemId: "sys_other" } });
    const result = await obs.record(owner, systemId, { source: "journal", payload: { runId: "run_a" } });
    expect(result.added.map((o) => [o.type, o.name])).toEqual([["chain", "run"], ["agent", plan], ["tool", fetch]]);
    expect((await obs.graph(owner, systemId)).comparison.both.edges).toEqual([[`node:${plan}`, `node:${fetch}`]]);
    expect(await refusal(obs.record(owner, systemId, { source: "journal", payload: { runId: "run_b" } }))).toBe("not_found");
  });

  it("answers not found for another workspace's system, refuses a viewer's write and an observation naming another system", async () => {
    const { owner, viewer, intruder, systemId, plan, fetch, obs } = await world();
    expect(await refusal(obs.graph(intruder, systemId))).toBe("not_found");
    expect(await refusal(obs.record(intruder, systemId, { source: "langfuse", payload: langfuseFor(plan, fetch) }))).toBe("not_found");
    expect(await refusal(obs.recordLineage(intruder, systemId, []))).toBe("not_found");
    expect(await refusal(obs.graph({ ...owner, systemScope: "sys_other" }, systemId))).toBe("not_found");
    expect(await refusal(obs.record(viewer, systemId, { source: "langfuse", payload: langfuseFor(plan, fetch) }))).not.toBeNull();
    const elsewhere = JSON.parse(JSON.stringify(OTLP_REQUEST).replaceAll("SYSTEM", "sys_elsewhere"));
    expect(await refusal(obs.record(owner, systemId, { source: "otlp", payload: elsewhere }))).toBe("bad_request");
    expect(await refusal(obs.record(owner, systemId, { source: "langfuse", payload: [{ id: "x" }] }))).toBe("bad_request");
  });

  it("draws bus lineage as edges between the nodes of cause and effect", async () => {
    const { owner, systemId, plan, fetch, obs } = await world();
    const added = await obs.recordLineage(owner, systemId, [
      { id: "ev-1", type: "a", source: "x", time: "2026-12-01T10:00:00Z", pipesnodeid: plan },
      { id: "ev-2", type: "b", source: "y", time: "2026-12-01T10:00:01Z", causationid: "ev-1", pipesnodeid: fetch },
      { id: "ev-2", type: "b", source: "y", time: "2026-12-01T10:00:01Z", causationid: "ev-1", pipesnodeid: fetch }
    ]);
    expect(added).toEqual({ added: 2, duplicates: 1, expired: 0 });
    const g = await obs.graph(owner, systemId);
    expect(g.observed.edges).toEqual([{ from: `node:${plan}`, to: `node:${fetch}`, evidence: "bus", count: 1 }]);
    expect(g.comparison.both.edges).toEqual([[`node:${plan}`, `node:${fetch}`]]);
  });
});

it("collects a terminal run automatically, survives a failed acknowledgement, and never exposes payloads", async () => {
  const { repos, systemId, owner, intruder, viewer, obs } = await world();
  const { runs } = createWorkflowServices(repos);
  const run = await runs.start(owner, { systemId, trigger: "manual", input: { text: PLANTED_PROMPT } });
  expect(await repos.documents.get(TRACE_QUEUE, run.id)).toBeNull();
  await runs.cancel(owner, run.id, PLANTED_OUTPUT);
  expect(await repos.documents.get(TRACE_QUEUE, run.id)).toMatchObject({ workspaceId: owner.workspaceId, refId: systemId });
  expect(await refusal(obs.graph(intruder, systemId))).toBe("not_found");
  const remove = vi.spyOn(repos.documents, "remove").mockRejectedValueOnce(new Error("retry"));
  const partial = await obs.graph(viewer, systemId);
  expect(partial.collection.more).toBe(true);
  remove.mockRestore();
  const graph = await obs.graph(viewer, systemId, { traceId: run.id });
  expect(graph.collection).toEqual({ collected: 1, more: false });
  expect(graph.observed.traces).toBe(1);
  expect(JSON.stringify(graph)).not.toContain(PLANTED_PROMPT);
  expect(JSON.stringify(graph)).not.toContain(PLANTED_OUTPUT);
  expect(await repos.documents.get(TRACE_QUEUE, run.id)).toBeNull();
  expect((await obs.graph(owner, systemId)).collection.collected).toBe(0);
});

it("collects untouched terminal journals during retention sweeps", async () => {
  const { repos, systemId, owner, obs } = await world();
  const { runs } = createWorkflowServices(repos);
  const run = await runs.start(owner, { systemId, trigger: "manual" });
  await runs.cancel(owner, run.id);
  await obs.sweepAll();
  expect(await repos.documents.get(TRACE_QUEUE, run.id)).toBeNull();
  expect((await obs.graph(owner, systemId)).observed.traces).toBe(1);
});
