// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DELETE, GET, POST } from "@/app/api/mcp/route";
import published from "../../integrations/fabric1/catalog.json";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { createRunService } from "@/domain/runs/service";
import { createBoundedServices } from "@/domain/services/bounded";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { createMockRepositories } from "@/lib/repositories/mock";
import { formatMcpCheck, readToolsFromManifest, runMcpCheck, runMcpEvals } from "../support/mcp-check";

// /api/mcp under MCPJam (the Admetos repository's platform/docs/testing/mcp.md): the real route, its real
// token check and the real tools, over the mock repositories. `npm run mcp:check` runs this file alone and prints
// every rule; `MCP_CHECK_UPDATE=1` rewrites the committed tool surface. Model evals run only with MCP_EVALS=1.

const URL_ = "https://pipes.admetos.org/api/mcp";
const SNAPSHOT = path.join(process.cwd(), "tests/mcp-surface/pipes.json");
const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/admetos-app.json"), "utf8"));
const handler: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  return request.method === "GET" ? GET() : request.method === "DELETE" ? DELETE() : POST(request);
};

const READ_CAPABILITIES = AGENT_CAPABILITIES.filter((c) => c.endsWith(":read"));

async function world() {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const ctx = await repos.users.provision({ externalId: "mock|mcp-check", email: "owner@pipes.local", name: "Alex Rivera" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const full = await services.protocol.createToken({ ...ctx, plan: "Builder" }, { name: "Check", capabilities: [...AGENT_CAPABILITIES] });
  const reader = await services.protocol.createToken({ ...ctx, plan: "Builder" }, { name: "Reader", capabilities: READ_CAPABILITIES as never });
  const systemId = await services.systems.create(ctx, { name: "Intake", description: "A small workflow" });
  return { ctx: { ...ctx, plan: "Builder" as const }, services, repos, full: full.secret, reader: reader.secret, systemId };
}

async function call(token: string, name: string, args: Record<string, unknown>) {
  const res = await handler(URL_, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = (await res.json()) as { error?: unknown; result?: { isError?: boolean; content: { text: string }[]; structuredContent?: any } };
  if (!body.result) throw new Error(`${name}: ${JSON.stringify(body)}`);
  return body.result;
}

describe("Pipes MCP check", { timeout: 120_000 }, () => {
  it("passes the MCPJam check against /api/mcp", async () => {
    if (process.env.MCP_CHECK_UPDATE === "1") {
      // Discovery captured the catalog on import. A parallel catalog rewrite can
      // otherwise produce a snapshot with new prompts but stale tool schemas.
      const { agentKit } = await import("@/lib/skills/agent-kit");
      const current = JSON.parse(Buffer.from(agentKit({})["fabric1/catalog.json"]).toString());
      expect(JSON.stringify(published) === JSON.stringify(current),
        "Rebuild and review the agent catalog first, then update the MCP snapshot in a new process.").toBe(true);
    }
    const w = await world();
    const a = await call(w.full, "edit_workflow_graph", { systemId: w.systemId, action: "addNode", type: "Input", title: "Request" });
    const b = await call(w.full, "edit_workflow_graph", { systemId: w.systemId, action: "addNode", type: "Output", title: "Answer" });
    await call(w.full, "edit_workflow_graph", { systemId: w.systemId, action: "addPipe", fromNodeId: a.structuredContent.id, toNodeId: b.structuredContent.id });
    const started = await call(w.full, "start_run", { systemId: w.systemId });
    expect(started.isError, started.content[0]?.text).toBeUndefined();
    const runId = (started.structuredContent.runId ?? started.structuredContent.run?.id ?? started.structuredContent.id) as string;
    const model = await call(w.full, "create_model", { name: "Queue" });
    expect(model.isError, model.content[0]?.text).toBeUndefined();
    const modelId = (model.structuredContent.id ?? model.structuredContent.model?.id) as string;
    const loop = await call(w.full, "create_loop", {
      systemId: w.systemId,
      name: "Weekly",
      version: { objective: "Keep intake moving", measures: [], triggers: [{ type: "manual" }], autonomy: "propose" },
    });
    const loopId = (loop.structuredContent.loop?.id ?? loop.structuredContent.id) as string;
    const replayed = await call(w.full, "replay_workflow_version", { systemId: w.systemId });
    expect(replayed.isError, replayed.content[0]?.text).toBeUndefined();
    const replayId = replayed.structuredContent.replay.id as string;

    const runtime = { runs: createRunService(w.repos), repos: w.repos, now: Date.now };
    const versions = catalog(runtime);
    const draft = await versions.draft(w.ctx, { brief: { name: "Review", goal: "Prepare a summary", steps: "Read + Verify -> Combine" } });
    const score = await versions.evaluateVersion(w.ctx, draft.id, { trials: 256 });
    await versions.review(w.ctx, draft.id, "publish", score.id);
    const project = await projects(runtime).start(w.ctx, draft.id, "Input", "first");
    const report = await runMcpCheck({
      name: "pipes",
      target: { url: URL_, fetch: handler, token: w.full },
      readTools: readToolsFromManifest(manifest),
      fixtures: {
        check_states: { source: "drive" },
        plan_measurements: { source:"cooling" },
        plan_repairs: { source: "inference", query: { preset: "inference" } },
        check_transition: { source: "changeover", query: { preset: "changeover" } },
        explain_change: { source: "packing", query: { preset: "packing" } },
        simulate_assembly: { source: "water", path: "delivery.level", samples: 5 },
        get_system: { version: draft.id },
        get_project: { project: project.id },
        get_evaluation: { report: score.id },
        get_benchmark: {},
        inspect_sweep: { view:"history" },
        get_product_map: {},
        measure_system: { version: draft.id },
        get_work_graph: { focus: "project:" + project.id },
        get_workflow: { systemId: w.systemId },
        get_current_step: { runId },
        get_run: { runId },
        get_run_events: { runId },
        export_workflow: { systemId: w.systemId },
        validate_workflow: { systemId: w.systemId },
        get_skill: { name: "walk-a-run" },
        get_loop: { loopId },
        measure_loop: { loopId },
        get_observed_map: { systemId: w.systemId },
        get_replay: { replayId },
        get_model: { modelId },
        check_model: { modelId },
        simulate_model: { modelId },
        explain_model: { modelId },
        get_agent_observation: { modelId, agentId: "none" },
      },
      toolErrorsExpected: { get_agent_observation: "the new model has no agent nodes" },
      snapshot: { path: SNAPSHOT },
      auth: { missingStatus: 401, notApplicable: "Pipes refuses writes by capability, as a tool error (checked in the next test); there is no 403" },
    });
    expect(report.failures, formatMcpCheck(report)).toEqual([]);
  });

  it("refuses a write from a token without the capability, as a tool error, and still reads", async () => {
    const w = await world();
    const write = await call(w.reader, "start_run", { systemId: w.systemId });
    expect(write.isError).toBe(true);
    expect(write.content[0]!.text).toMatch(/missing the runs:write capability/);
    const read = await call(w.reader, "list_workflows", {});
    expect(read.isError).toBeUndefined();
  });

  it("answers 401 with a challenge for no token and for a token that is not one", async () => {
    const none = await handler(URL_, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) });
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toMatch(/^Bearer /);
    const bad = await handler(URL_, { method: "POST", headers: { authorization: "Bearer not-a-token", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) });
    expect(bad.status).toBe(401);
  });

  it("model evals pick the tool a person means (only with MCP_EVALS=1)", async () => {
    const w = await world();
    const out = await runMcpEvals({
      target: { url: URL_, fetch: handler, token: w.full },
      cases: [
        { id: "start", prompt: "Start the Intake workflow", expectTool: "start_run" },
        { id: "list", prompt: "Which workflows do we have?", expectTool: "list_workflows" },
      ],
    });
    if (out) for (const r of out) expect(r.accuracy, r.id).toBeGreaterThanOrEqual(0.66);
  });
});
