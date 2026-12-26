import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { POST } from "@/app/api/mcp/route";

// The design tools that used to live on the retired /api/protocol/mcp endpoint, on /api/mcp.
const DB_FILE = path.join(process.cwd(), ".pipes-db.json");

async function setup(capabilities: string[]) {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const ctx = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const token = await services.protocol.createToken({ ...ctx, plan: "Builder" }, { name: "Designer", capabilities: capabilities as never });
  const systemId = await services.systems.create(ctx, { name: "Intake", description: "" });
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await POST(new Request("http://localhost/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token.secret}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }));
    return (await res.json()).result as { isError?: boolean; content: { text: string }[]; structuredContent: any };
  };
  return { repos, services, ctx, systemId, call };
}

describe("design tools on /api/mcp", () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
  });

  it("edits the graph, checks it, saves a version and imports a copy", async () => {
    const { repos, systemId, call } = await setup(["systems:read", "graph:write", "validation:read", "versions:write", "schema:read", "import:write"]);
    const a = await call("edit_workflow_graph", { systemId, action: "addNode", type: "Input", title: "Request" });
    const b = await call("edit_workflow_graph", { systemId, action: "addNode", type: "Output", title: "Answer" });
    expect(a.isError).toBeUndefined();
    const pipe = await call("edit_workflow_graph", { systemId, action: "addPipe", fromNodeId: a.structuredContent.id, toNodeId: b.structuredContent.id });
    expect(pipe.isError).toBeUndefined();
    expect((await repos.systems.getBundle(systemId)).pipes).toHaveLength(1);

    const report = await call("validate_workflow", { systemId });
    expect(report.isError).toBeUndefined();
    expect(report.structuredContent.issues).toEqual([]);
    expect(report.structuredContent.paths).toBeUndefined();
    const review = await call("validate_workflow", { systemId, paths: true });
    expect(review.structuredContent.paths).toMatchObject({
      entry: a.structuredContent.id, reachable: 2, covered: 1, through: [pipe.structuredContent.id]
    });
    const example = await call("validate_workflow", { systemId, pipe: pipe.structuredContent.id });
    expect(example.structuredContent.paths.example).toMatchObject({
      nodes: [a.structuredContent.id, b.structuredContent.id], pipes: [pipe.structuredContent.id], stop: "end"
    });

    expect((await call("create_workflow_version", { systemId, name: "First cut" })).isError).toBeUndefined();

    const exported = await call("export_workflow", { systemId });
    const imported = await call("import_workflow", { schema: JSON.stringify(exported.structuredContent) });
    expect(imported.isError).toBeUndefined();
    expect(imported.structuredContent.systemId).not.toBe(systemId);

    const removed = await call("edit_workflow_graph", { systemId, action: "deleteNode", nodeId: a.structuredContent.id });
    expect(removed.isError).toBeUndefined();
  });

  it("refuses steps from another workflow and unknown actions", async () => {
    const { services, ctx, systemId, call } = await setup(["systems:read", "graph:write"]);
    const other = await services.systems.create(ctx, { name: "Other", description: "" });
    const node = await call("edit_workflow_graph", { systemId: other, action: "addNode", title: "Elsewhere" });
    const res = await call("edit_workflow_graph", { systemId, action: "deleteNode", nodeId: node.structuredContent.id });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/not found in this workflow/);
    expect((await call("edit_workflow_graph", { systemId, action: "dropTable" })).isError).toBe(true);
  });

  it("needs the capability for each tool", async () => {
    const { systemId, call } = await setup(["systems:read"]);
    for (const name of ["edit_workflow_graph", "validate_workflow", "create_workflow_version", "import_workflow"]) {
      const res = await call(name, { systemId, action: "addNode", title: "x", schema: "{}" });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toMatch(/capability/);
    }
  });
});
