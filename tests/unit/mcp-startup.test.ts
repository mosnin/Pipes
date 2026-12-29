// @vitest-environment node
import { readdirSync, existsSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { POST } from "@/app/api/mcp/route";

const imports = vi.hoisted(() => vi.fn(() => { throw new Error("Unexpected handler import."); }));
vi.mock("@/lib/mcp/tools", imports);
vi.mock("@/lib/mcp/workflow-tools", imports);
vi.mock("@/lib/mcp/studio-tools", imports);
vi.mock("@/lib/mcp/model-tools", imports);
vi.mock("@/lib/mcp/cloud-tools", imports);

it("can authenticate, list, load a prompt and reject malformed requests without any handler bundle", async () => {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const ctx = await repos.users.provision({ externalId: "mock|discovery", email: "discovery@pipes.local", name: "Agent" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const issue = (name: string, capabilities: (typeof AGENT_CAPABILITIES)[number][]) =>
    services.protocol.createToken({ ...ctx, plan: "Builder" }, { name, capabilities });
  const full = await issue("Full", [...AGENT_CAPABILITIES]);
  const partial = await issue("Restricted", ["runs:read"]);
  const post = (token: string, profile = "") => POST(new Request("https://pipes.local/api/mcp" + profile,{
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(["initialize", "tools/list", "prompts/list", "prompts/get", "ping",
      "tools/call", "tools/call", "prompts/get"].map((method, id) => ({
        jsonrpc: "2.0", method, id,
        params: { name: id === 5 ? "toString" : id > 5 ? { toString: null } : "choose-readings" }
      })))
  }));
  expect((await post("bad")).status).toBe(401);
  const wide = await (await post(full.secret)).json();
  expect(wide[1].result.tools).toHaveLength(73);
  const published=readdirSync("src/skills").filter(n=>existsSync("src/skills/"+n+"/SKILL.md")).sort();
  expect(wide[2].result.prompts.map((p:{name:string})=>p.name).sort()).toEqual(published);
  expect(wide[2].result.prompts).toContainEqual(expect.objectContaining({name:"inspect-levels"}));
  expect(wide[2].result.prompts).toContainEqual(expect.objectContaining({name:"plan-repairs"}));
  expect(wide[2].result.prompts).toContainEqual(expect.objectContaining({name:"run-handoff-observer"}));
  expect(wide[2].result.prompts).toContainEqual(expect.objectContaining({name:"observe-a-handoff"}));
  expect(wide[2].result.prompts).toContainEqual(expect.objectContaining({name:"test-dispatch-windows"}));
  expect(wide[3].result.messages[0].content.type).toBe("text");
  expect(wide[4].result).toEqual({});
  expect(wide.slice(5).map((item: {error:{code:number}}) => item.error.code)).toEqual([-32602, -32602, -32602]);
  const scope = "?profile=guide";
  expect((await (await post(partial.secret, scope)).json())[1].result.tools).toEqual([]);
  expect((await (await post(full.secret, scope)).json())[1].result.tools).toHaveLength(3);
  expect(imports).not.toHaveBeenCalled();
});
