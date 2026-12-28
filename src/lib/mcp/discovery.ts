import { inProfile } from "@/lib/protocol/access";
import { hasCapability, parseCapabilityList } from "@/lib/protocol/capabilities";
import type { AppContext } from "@/lib/repositories/contracts";
import type { McpTool } from "./tools";
import catalog from "../../../integrations/fabric1/catalog.json";

/**
 * Public, actor-independent data only. Never cache a user's filtered catalog.
 * Tests rebuild the kit from live handlers, including ordering and access needs.
 * This projection can suggest or hide tools. It cannot authorize a call.
 */
const families: Record<string, string> = catalog.families;
const published = new Map(catalog.descriptors.map(descriptor => {
  const { name } = descriptor;
  const family = Object.hasOwn(families, name) ? families[name] : undefined;
  const entry = Object.hasOwn(catalog.assignments.tools, name)
    ? catalog.assignments.tools[name as keyof typeof catalog.assignments.tools] : undefined;
  const needs = parseCapabilityList(entry?.needs ?? []);
  if (!family || !needs.length || needs.length !== entry?.needs.length)
    throw new Error("Rebuild the Fabric1 agent catalog.");
  return [name, { descriptor, family, needs, write: entry.effect !== "read" }];
}));

export function discover(ctx: AppContext, profile?: string | null) {
  const visible = [];
  for (const [name, { descriptor, family, needs }] of published) {
    if ((ctx.mcpTools && !ctx.mcpTools.includes(name)) || !inProfile(name, profile)) continue;
    if (ctx.systemScope && (family === "studio" || family === "cloud")) continue;
    if (ctx.actorType !== "user" && !needs.every(key => hasCapability(ctx.capabilities, key))) continue;
    visible.push(descriptor);
  }
  return visible;
}

/** Unknown names fail closed. This is a display hint for list_skills. */
export function changesState(name: string) {
  return published.get(name)?.write ?? true;
}

export function knownTool(name: unknown): name is string {
  return typeof name === "string" && published.has(name);
}

// The client never controls an import path. Resolve by name again in the
// real module. An unavailable family or stale entry cannot execute a sibling.
export async function resolveTool(name: string): Promise<McpTool | undefined> {
  const family = published.get(name)?.family;
  let tools: McpTool[];
  switch (family) {
    case "workflow": tools = (await import("./workflow-tools")).WORKFLOW_TOOLS; break;
    case "model": tools = (await import("./model-tools")).MODEL_TOOLS; break;
    case "cloud": tools = (await import("./cloud-tools")).CLOUD_TOOLS; break;
    case "studio": tools = (await import("./studio-tools")).STUDIO_TOOLS; break;
    default: return;
  }
  return tools.find(tool => tool.name === name);
}
