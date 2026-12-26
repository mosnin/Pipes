import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { MCP_TOOLS, WRITE_TOOLS } from "@/lib/mcp/tools";
import { ADMETOS_OBJECTS, approvalStepId, locateObject } from "@/lib/admetos/events-contract";
import type { AppContext } from "@/lib/repositories/contracts";

// The manifest's mcp block against what /api/mcp really serves. Under ADR 0025 and 0026 the
// gateway trusts only the manifest and treats a tool it does not name as destructive and
// irreversible, so every tool on the route is declared, with the effect the route meters it by.

const context = vi.fn();
vi.mock("@/lib/protocol/auth", () => ({ getProtocolContext: () => context() }));

const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/admetos-app.json"), "utf8"));

async function toolsList(actor: "user" | "agent") {
  const repositories = createMockRepositories();
  const user = await repositories.users.provision({ externalId: "mock|mcp", email: "mcp@pipes.local", name: "Mcp Person" });
  const ctx: AppContext = actor === "user" ? user : { ...user, actorType: "agent", actorId: "tok_mcp", capabilities: [...AGENT_CAPABILITIES] };
  context.mockResolvedValue({ ctx, services: createBoundedServices(repositories), repositories });
  const { POST } = await import("@/app/api/mcp/route");
  const response = await POST(new Request("https://fabric1.si/api/mcp", { method: "POST", headers: { authorization: "Bearer test", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
  expect(response.status).toBe(200);
  const body = await response.json();
  return body.result.tools as { name: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } }[];
}

describe("manifest mcp against /api/mcp", () => {
  it("declares the route's url", () => {
    expect(manifest.mcp.url).toBe("https://fabric1.si/api/mcp");
  });

  it("declares every tool the route lists, once, and nothing else", async () => {
    const declared = manifest.mcp.tools.map((t: { name: string }) => t.name);
    for (const actor of ["user", "agent"] as const) {
      const served = (await toolsList(actor)).map((t) => t.name);
      expect([...served].sort()).toEqual([...declared].sort());
    }
    expect(new Set(declared).size).toBe(declared.length);
  });

  it("declares each tool with the effect the route gives it", async () => {
    const effects = Object.fromEntries(manifest.mcp.tools.map((t: { name: string; effect: string }) => [t.name, t.effect]));
    for (const tool of MCP_TOOLS) expect(effects[tool.name], tool.name).toBe(tool.effect);
    for (const tool of await toolsList("agent")) {
      const effect = effects[tool.name];
      // A tool metered as a write is never declared a read, and the reverse.
      expect(WRITE_TOOLS.has(tool.name), tool.name).toBe(effect !== "read");
      // The hints MCP clients see agree with the declaration.
      expect(Boolean(tool.annotations?.readOnlyHint), tool.name).toBe(effect === "read");
      expect(Boolean(tool.annotations?.destructiveHint), tool.name).toBe(effect === "destructive");
    }
  });
});

describe("manifest objects", () => {
  it("declares the workflow, its runs, the approvals they wait on and loops", () => {
    const kinds = Object.fromEntries(manifest.objects.map((o: { kind: string; is: string }) => [o.kind, o.is]));
    expect(kinds).toMatchObject({ workflow: "document", run: "run", approval_step: "work", loop: "document", loop_version: "document" });
  });

  it("opens every declared object inside Pipes", () => {
    // A loop version needs a lookup to find its loop; the object page does it.
    const project = "prj_" + "c".repeat(32);
    for (const { kind } of ADMETOS_OBJECTS) {
      if (kind === "task" || kind === "task_links" || kind === "project_ref") {
        expect(locateObject(kind, "abc123")).toBeNull();
        expect(locateObject(kind, project + ".2.1")).toBe("/projects/" + project +
          (kind === "project_ref" ? "?sharing=1&grant=2" : "?slot=1&grant=2"));
        continue;
      }
      if (kind !== "loop_version" && kind !== "claim" && kind !== "simulation") expect(locateObject(kind, "abc123"), kind).toMatch(/^\/[a-z]/);
    }
    expect(locateObject("claim", "correction.reject.run.run_abc123")).toBe("/runs/run_abc123");
    expect(locateObject("claim", "abc123")).toBeNull();
    expect(locateObject("simulation", `sys_1.rpl_${"a".repeat(24)}`)).toBe(`/systems/sys_1/observed?replay=sys_1.rpl_${"a".repeat(24)}`);
    expect(locateObject("simulation", "abc123")).toBeNull();
    expect(locateObject("loop", "loop_1")).toBe("/loops/loop_1");
    expect(locateObject("run", "run_1")).toBe("/runs/run_1");
    expect(locateObject("workflow", "sys_1")).toBe("/systems/sys_1");
    expect(locateObject("approval_step", approvalStepId("run_1", "node_2"))).toBe("/runs/run_1");
    expect(locateObject("nope", "x")).toBeNull();
    expect(locateObject("run", "../admin")).toBeNull();
    expect(locateObject("run", "")).toBeNull();
  });
});
