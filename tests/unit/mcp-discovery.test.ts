// @vitest-environment node
import { it, expect } from "vitest";
import { accessProfiles } from "@/lib/protocol/access";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { changesState, discover, knownTool, resolveTool } from "@/lib/mcp/discovery";
import { MCP_TOOLS, WRITE_TOOLS, availableTools } from "@/lib/mcp/tools";
import type { AppContext } from "@/lib/repositories/contracts";

const agent: AppContext = {
  workspaceId: "test", userId: "test", role: "Editor", plan: "Builder", actorType: "agent", actorId: "worker"
};

it("resolves every entry to exactly the registered handler and the original usage class", async () => {
  const names = new Set(MCP_TOOLS.map(tool => tool.name));
  expect(names.size).toBe(MCP_TOOLS.length);
  for (const tool of MCP_TOOLS) {
    expect(knownTool(tool.name)).toBe(true);
    expect(changesState(tool.name)).toBe(WRITE_TOOLS.has(tool.name));
    expect(await resolveTool(tool.name)).toBe(tool);
  }
  for (const name of ["", "constructor", "toString", "__proto__", "get_skill ", "../studio-tools"]) {
    expect(knownTool(name)).toBe(false);
    expect(await resolveTool(name)).toBeUndefined();
    expect(changesState(name)).toBe(true);
  }
});

it("preserves the entire serialized response and order across roles, scopes, profiles and exact grants", () => {
  const full = [...AGENT_CAPABILITIES];
  const contexts: AppContext[] = [
    { ...agent, actorType: "user" }, { ...agent, actorType: "user", systemScope: "item" }, agent,
    ...[[], full, ["runs:read", "systems:read"], ["systems:design", "systems:read"],
      ...full.map(c => [c]), ...full.map(c => full.filter(other => other !== c))].flatMap(capabilities =>
      [undefined, "item"].map(systemScope => ({ ...agent, capabilities, systemScope }))),
    ...MCP_TOOLS.map(({ name }) => ({ ...agent, capabilities: full, mcpTools: [name] })),
    { ...agent, capabilities: full, mcpTools: [] },
    { ...agent, capabilities: ["systems:read"], mcpTools: ["get_skill","save_assembly","get_work_graph"] }
  ];
  let comparisons = 0;
  for (const ctx of contexts) {
    for (const profile of [null, ...accessProfiles, "full", "unknown", "__proto__"]) {
      const actual = JSON.stringify(discover(ctx, profile));
      const live = JSON.stringify(availableTools(ctx, profile));
      if (actual !== live) expect(actual, JSON.stringify({ ctx, profile })).toBe(live);
      comparisons++;
    }
  }
  expect(comparisons).toBeGreaterThan(1500);
}, 30_000);
