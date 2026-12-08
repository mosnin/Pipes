import { canonicalJson, sha256Hex } from "@/domain/runs/version";
import type { SgGraph } from "./recursion";
import type { Template } from "./templates";

/**
 * A published system graph: the graph and the templates it carries, frozen.
 * Its id is the hash of its canonical content, as a loop version's is, so the
 * same content always has the same id and a changed byte has another.
 */
export type SystemGraphContent = { graph: SgGraph; templates: Record<string, Template> };

export async function systemVersionIds(content: SystemGraphContent): Promise<{ versionId: string; contentHash: string }> {
  const contentHash = await sha256Hex(canonicalJson(content));
  return { versionId: `sgv_${contentHash.slice(0, 32)}`, contentHash };
}
