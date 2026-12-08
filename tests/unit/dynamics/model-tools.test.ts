import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { POST } from "@/app/api/mcp/route";

// The system model tools on /api/mcp (ADR 0004): build, check, simulate, explain.
const DB_FILE = path.join(process.cwd(), ".pipes-db.json");

async function setup(capabilities: string[]) {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const ctx = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const token = await services.protocol.createToken({ ...ctx, plan: "Builder" }, { name: "Modeller", capabilities: capabilities as never });
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await POST(new Request("http://localhost/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token.secret}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }));
    return (await res.json()).result as { isError?: boolean; content: { text: string }[]; structuredContent: any };
  };
  return { call };
}

describe("system model tools on /api/mcp", () => {
  beforeEach(() => {
    if (fs.existsSync(DB_FILE)) fs.unlinkSync(DB_FILE);
  });

  it("builds a model from a template, finds its loops, simulates and explains it", async () => {
    const { call } = await setup(["systems:read", "systems:write"]);
    const term = await call("get_glossary", { term: "level" });
    expect(term.structuredContent.term.id).toBe("stock");

    const created = await call("create_model", { name: "Adoption", templateId: "limits-to-growth" });
    expect(created.isError).toBeUndefined();
    const id = created.structuredContent.id;
    expect(created.structuredContent.check.errors).toEqual([]);
    expect(created.structuredContent.check.loops.map((l: { label: string }) => l.label).sort()).toEqual(["B1", "B2", "R1"]);

    const run = await call("simulate_model", { modelId: id, points: 50 });
    expect(run.structuredContent.status).toBe("completed");
    expect(run.structuredContent.times).toHaveLength(50);
    expect(run.structuredContent.dominance.phases.length).toBeGreaterThan(1);

    const explained = await call("explain_model", { modelId: id });
    expect(explained.structuredContent.text).toMatch(/R1/);
    expect(explained.structuredContent.terms).toContain("shift-in-dominance");

    const listed = await call("list_models", {});
    expect(listed.structuredContent.models.map((m: { id: string }) => m.id)).toContain(id);

    const stale = await call("update_model", { modelId: id, rev: 99, name: "Nope" });
    expect(stale.isError).toBe(true);
    const renamed = await call("update_model", { modelId: id, rev: 1, name: "Adoption curve" });
    expect(renamed.structuredContent.rev).toBe(2);

    expect((await call("delete_model", { modelId: id })).isError).toBeUndefined();
    expect((await call("get_model", { modelId: id })).isError).toBe(true);
  });

  it("checks an inline graph and refuses a flow between two clouds", async () => {
    const { call } = await setup(["systems:read"]);
    const graph = {
      time: { start: 0, stop: 10, dt: 0.25, unit: "day" },
      nodes: [
        { id: "a", kind: "cloud", name: "Source" },
        { id: "b", kind: "cloud", name: "Sink" },
        { id: "f", kind: "flow", name: "Leak", unit: "item/day", equation: "1" }
      ],
      edges: [
        { id: "e1", kind: "material", from: "a", to: "f" },
        { id: "e2", kind: "material", from: "f", to: "b" }
      ]
    };
    const report = await call("check_model", { graph });
    expect(report.structuredContent.ok).toBe(false);
    expect(report.structuredContent.errors.map((e: { code: string }) => e.code)).toContain("flow_between_clouds");
    // A read-only token cannot write.
    expect((await call("create_model", { name: "x" })).isError).toBe(true);
  });
});
