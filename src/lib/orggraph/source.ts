/**
 * Which source feeds the organization map (ADR 0010). The map reads one
 * provider-neutral `OrgGraphSource`; this is the composition root that picks
 * it. Demo mode reads the deterministic fixture. A live deployment reads
 * nothing until an Admetos adapter is configured: the map then says it has
 * no graph yet rather than drawing someone else's organization.
 */
import { resolveRuntimeMode } from "@/lib/env";
import { fixtureSource, type OrgGraphParts, type OrgGraphSource } from "@/domain/orggraph";

const emptySource: OrgGraphSource = {
  name: "none",
  async load(workspaceId: string): Promise<OrgGraphParts> {
    return { workspaceId, asOf: new Date(0).toISOString(), manifests: [], structure: { systems: [], nodes: [], edges: [], bindings: [], roles: {} }, observations: [] };
  }
};

export function orgGraphSource(): OrgGraphSource {
  return resolveRuntimeMode().mode === "provider" ? emptySource : fixtureSource;
}
