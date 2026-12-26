import { authorize, conflict } from "./catalog";
import { RunError } from "@/domain/runs/engine";
import type { GraphReader, Neighbourhood } from "@/domain/observed/graph";
import { graphReaderFor } from "@/lib/admetos/graph";
import { LINK_RELATIONS, OBJECT_URN_PATTERN, objectUrn, type LinkRelation } from "@/lib/admetos/events-contract";
import type { AppContext } from "@/lib/repositories/contracts";
import { subjectId } from "@/domain/studio/ledger";
import type { WorkObject } from "./topology";

export type Adjacent = { urn: string; app: string; distance: number; direction: "out" | "in"; relation: LinkRelation };
export type Related = { state: "off" | "unavailable" | "read"; root: string; items: Adjacent[]; more: boolean };

const appFor = (urn: string) => urn.length <= 256 ? OBJECT_URN_PATTERN.exec(urn)?.[1] : undefined;

/** Confirm this exact record still has a visible, live card, not just an alias or dangling edge. */
export async function visibleCard(reader: GraphReader | null, urn: string) {
  if (!reader || !appFor(urn) || appFor(urn) === "pipes") return false;
  try {
    const result = await reader.neighbours(urn, 1);
    return result.nodes.some((n) => n.depth === 0 && n.urns.includes(urn) &&
      n.records?.some((r) => r.urn === urn && !!r.card));
  } catch { return false; }
}

export async function checkRelated(workspaceId: string, organization: string, urn: string) {
  if (!await visibleCard(await graphReaderFor(workspaceId, undefined, organization), urn)) {
    throw conflict("Use the reference of a live record shared with this organization by another Admetos app.");
  }
}

/** Bound and reconstruct the walk. Only identifiers of live, connected records can cross into this context. */
function collect(nb: Neighbourhood, root: string, depth: number, limit: number): Related {
  const origin = nb.nodes.find((n) => n.depth === 0 && n.urns.includes(root));
  if (!origin) return { state: "read", root, items: [], more: nb.truncated };
  const valid = new Map(nb.nodes.slice(0, 100).filter((n) => !!appFor(n.id)).map((n) => [n.id, n]));
  const seen = new Set([origin.id]);
  const items: Adjacent[] = [];
  const edges = nb.edges.slice(0, 2000);
  let layer = [origin.id];
  for (let distance = 1; distance <= depth; distance++) {
    const next: string[] = [];
    for (const node of layer) for (const edge of edges) {
      const id = edge.from === node ? edge.to : edge.to === node ? edge.from : "";
      const relation = LINK_RELATIONS.find((r) => r === edge.rel && r !== "same_as");
      if (!id || seen.has(id) || !valid.has(id) || !relation) continue;
      const record = valid.get(id)!;
      const app = appFor(id)!;
      if (!record.card) continue;
      next.push(id);
      seen.add(id);
      if (app !== "pipes") items.push({ urn: id, app, distance, direction: edge.from === node ? "out" : "in", relation });
    }
    layer = next;
  }
  return { state: "read", root, items: items.slice(0, limit),
    more: !!nb.truncated || nb.nodes.length > 100 || nb.edges.length > 2000 || items.length > limit };
}

export async function related(ctx: AppContext, node: WorkObject, depth = 2, limit = 10,
  source: typeof graphReaderFor = graphReaderFor): Promise<Related> {
  authorize(ctx);
  authorize(ctx, "workflows.view", "runs:read");
  if (ctx.actorType === "agent" && (!ctx.capabilities?.includes("runs:read") || !ctx.capabilities.includes("systems:read"))) {
    throw new RunError("not_allowed", "Organization links require explicit runs:read and systems:read grants.");
  }
  const root = objectUrn(node.kind === "system" ? "blueprint" : node.kind, node.kind==="assembly" ? await subjectId(ctx.workspaceId,node.ref) : node.ref);
  const empty = { root, items: [], more: false };
  try {
    const reader = await source(ctx.workspaceId);
    if (!reader) return { ...empty, state: "off" };
    const hops = depth === 1 ? 1 : 2;
    const result = await reader.neighbours(root, hops);
    return collect(result, root, hops, Math.max(1, Math.min(30, limit)));
  } catch { return { ...empty, state: "unavailable" }; }
}
