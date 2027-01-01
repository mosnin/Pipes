import profiles from "@/lib/mcp/profiles.json";
import { AGENT_CAPABILITIES, hasCapability, type AgentCapability } from "./capabilities";

export type ToolAccess = {
  name: string;
  capability: AgentCapability;
  effect: "read" | "write" | "destructive" | "external";
  workspace: boolean;
  bytes: number;
};

const paired = new Set(["get_work_graph", "measure_system", "measure_loop", "get_benchmark", "launch_trials"]);
export const accessProfiles = Object.keys(profiles);
export const roles = {
  reader: {name: "Reader", capabilities: ["systems:read", "schema:read"]},
  designer: {name: "System designer", capabilities: ["systems:read", "systems:design"]},
  operator: {name: "Project operator", capabilities: ["runs:read", "runs:write"]}
} satisfies Record<string, {name:string; capabilities:AgentCapability[]}>;
export type AccessRole = keyof typeof roles;

export function roleFor(selected: string[]) {
  return (Object.keys(roles) as AccessRole[]).find(key => {
    const list = roles[key].capabilities;
    return list.length === selected.length && list.every(c => selected.includes(c));
  });
}

export function validDesignGrant(capabilities: string[], workflow?: string) {
  return !capabilities.includes("systems:design") || capabilities.includes("systems:write") ||
    (!workflow && capabilities.includes("systems:read"));
}

/** Preserve full discovery on unknown profiles. Routes still enforce
 * effects, membership, per-request checks and row access on each call. */
export function inProfile(name:string, profile?:string|null) {
  return !profile || !Object.hasOwn(profiles,profile) || profiles[profile as keyof typeof profiles].includes(name);
}

export function requirements({name,capability}:Pick<ToolAccess,"name"|"capability">):AgentCapability[] {
  return paired.has(name) || capability==="systems:design" ? [capability,"systems:read"] : [capability];
}

export function accessFor(tool:ToolAccess, grants:string[], workflow?:string) {
  if (workflow && tool.workspace) return "Workspace only";
  const needs = requirements(tool).filter(key=>!hasCapability(grants,key));
  return needs.length ? needs.join(" + ") : undefined;
}

export function planAccess(catalog:ToolAccess[], grants:string[], profile:string, workflow?:string, tools?:string[]) {
  const capabilities = AGENT_CAPABILITIES.filter(c=>grants.includes(c));
  const effective = AGENT_CAPABILITIES.filter(c=>hasCapability(grants,c));
  const rows = catalog.map(tool=>{
    const missing=accessFor(tool,capabilities,workflow);
    const excluded=!!tools&&!tools.includes(tool.name);
    return {...tool,missing,excluded,listed:!missing&&!excluded&&inProfile(tool.name,profile)};
  });
  const allowed=rows.filter(t=>!t.missing&&!t.excluded);
  const listed=allowed.filter(t=>t.listed);
  // JSON array includes square brackets and commas between the descriptors.
  const bytes=(items:ToolAccess[])=>2+Math.max(0,items.length-1)+items.reduce((s,t)=>s+t.bytes,0);
  return {capabilities,effective,rows,allowed,listed,bytes:bytes(listed),allBytes:bytes(allowed),
    changes:allowed.filter(t=>t.effect!=="read").length};
}
