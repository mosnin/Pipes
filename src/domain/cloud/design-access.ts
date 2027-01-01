import type { AppContext } from "@/lib/repositories/contracts";
import { BENCHMARK_KIND, EVAL_KIND, PROJECT_KIND, RELEASE_KIND } from "./kinds";

export const ASSEMBLY_KIND = "studio_assembly";
export const STUDY_KIND = "studio_experiment";
export const SWEEP_KIND = "studio_sweep";
export const PART_KIND = "studio_sweep_part";
export type CommitAccess = {
  capability: "systems:design" | "systems:write" | "runs:write";
  tools: readonly string[];
};
export const WORK_ACCESS: CommitAccess = { capability: "runs:write", tools: ["work_project"] };
export const SCREEN_ACCESS: CommitAccess = { capability: "systems:design", tools: ["screen_sweep"] };
const drafts = ["draft_system", "design_system", "refine_system"];

/** Derive the permission and the possible MCP entry points from the storage
 * operation. A profile, supplied tool name or draft state alone cannot
 * authorize an overwrite. draft_system includes an upgrade confirmation. */
export function documentAccess(put: { kind: string; data: unknown; expectedRev: number }): CommitAccess {
  const { kind, data, expectedRev } = put;
  if (kind === PROJECT_KIND) {
    if (expectedRev !== -1) return WORK_ACCESS;
    const trial = (data as { trial?: unknown } | null)?.trial;
    return { capability: "runs:write", tools: [trial ? "launch_trials" : "launch_project"] };
  }
  if (kind === SWEEP_KIND) return { capability: "systems:design", tools: ["run_experiment"] };
  if (kind === PART_KIND) return SCREEN_ACCESS;
  if (expectedRev === -1) {
    if (kind === RELEASE_KIND && (data as { state?: string } | null)?.state === "draft")
      return { capability: "systems:design", tools: drafts };
    if (kind === EVAL_KIND) return { capability: "systems:design", tools: [...drafts, "evaluate_system"] };
    if (kind === ASSEMBLY_KIND) return { capability: "systems:design", tools: ["save_assembly", "derive_assembly"] };
    if (kind === STUDY_KIND) return { capability: "systems:design", tools: ["run_experiment"] };
    if (kind === BENCHMARK_KIND) return { capability: "systems:write", tools: ["register_benchmark"] };
  }
  return { capability: "systems:write", tools: [] };
}

/** Check the current workspace, identity, membership and grant inside the
 * write transaction. Saving a draft does not require opening dispatch. */
export function designGuard({workspaceId, userId, actorType, actorId, mcpTool}: AppContext) {
  return actorType === "agent" ? {dispatch: {workspaceId, userId, actorType, actorId, ...(mcpTool ? {mcpTool} : {}), requiresOpen: false}} : {};
}
