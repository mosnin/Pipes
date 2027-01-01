import { inProfile, requirements, type ToolAccess } from "@/lib/protocol/access";
import { hasCapability } from "@/lib/protocol/capabilities";
import type { AppContext } from "@/lib/repositories/contracts";
import { WORKFLOW_TOOLS, type McpTool } from "./workflow-tools";
import { CLOUD_TOOLS } from "./cloud-tools";
import { STUDIO_TOOLS } from "./studio-tools";
import { MODEL_TOOLS } from "./model-tools";

export type { McpTool, ToolContext, ToolEffect } from "./workflow-tools";

/** Authoritative registry for packaging, grant planning and contract checks.
 * The HTTP endpoint imports just one family after checking a request. */
const families = {
  workflow: WORKFLOW_TOOLS,
  model: MODEL_TOOLS,
  cloud: CLOUD_TOOLS,
  studio: STUDIO_TOOLS
};

export const MCP_TOOLS: McpTool[] = Object.values(families).flat();

export function toolFamilies(): Record<string, keyof typeof families> {
  return Object.fromEntries(Object.entries(families).flatMap(([family, tools]) =>
    tools.map(tool => [tool.name, family as keyof typeof families])));
}

/** Tools that change something, metered against a token's write limit. */
export const WRITE_TOOLS: ReadonlySet<string> = new Set(MCP_TOOLS.filter((t) => t.effect !== "read").map((t) => t.name));

export function toolDescriptors() {
  return MCP_TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
}

const workspaceOnly = new Set([...CLOUD_TOOLS, ...STUDIO_TOOLS].map((t) => t.name));

/** Only public discovery metadata goes to the access planner. Do not
 * serialize tool handlers or fetch workspace data to estimate exposure. */
export function accessCatalog():ToolAccess[] {
  const encoder=new TextEncoder();
  return toolDescriptors().map((descriptor,i)=>{
    const {name,capability,effect}=MCP_TOOLS[i];
    return {name,capability,effect,workspace:workspaceOnly.has(name),bytes:encoder.encode(JSON.stringify(descriptor)).length};
  });
}

/** Optional discovery hints reduce tool tokens. They never grant a capability. */
export function availableTools(ctx: AppContext, profile?: string | null) {
  return toolDescriptors().filter(({ name }, index) =>
    (!ctx.mcpTools || ctx.mcpTools.includes(name)) && inProfile(name,profile) && (!ctx.systemScope || !workspaceOnly.has(name)) &&
    (ctx.actorType === "user" || requirements(MCP_TOOLS[index]).every(cap=>hasCapability(ctx.capabilities,cap))));
}
