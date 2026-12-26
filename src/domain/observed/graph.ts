/**
 * What the rest of the organization does with a workflow, read from the Admetos Graph (ADR 0067):
 * the records in other apps that link to the workflow, and to them, on the bus. Pipes designs the
 * workflow; the Graph is where the other apps say, through their own events, that they use it.
 *
 * The reader is a port. The production adapter is `src/lib/admetos/graph.ts`; tests and mock mode
 * use a fake. With no reader configured the map is "designed only" and says so.
 */

/** The parts of the Graph's node (Admetos `apps/events/src/node.ts`) Pipes reads. */
export type GraphCard = { is: string; title: string };
export type GraphNodeLite = { id: string; urns: string[]; records?: { urn: string; card?: unknown }[]; card?: GraphCard; depth: number };
export type GraphEdge = { from: string; rel: string; to: string };
export type Neighbourhood = { root: string; nodes: GraphNodeLite[]; edges: GraphEdge[]; truncated: boolean };

export interface GraphReader {
  neighbours(urn: string, depth: number): Promise<Neighbourhood>;
}

/** Thrown when the Graph cannot answer, so the map says so instead of reporting nothing seen. */
export class GraphUnavailable extends Error {
  constructor(reason: string) {
    super(`The Admetos Graph is unavailable: ${reason}`);
    this.name = "GraphUnavailable";
  }
}

export type ObservedLink = {
  urn: string;
  app: string;
  /** The universal kind on its card, when it has one. */
  is?: string;
  title?: string;
  /** How it joins the workflow: the relation, and whether the workflow is its source or target. */
  rel: string;
  direction: "in" | "out";
  depth: number;
};

export type GraphLayer =
  | { state: "off" }
  | { state: "unavailable"; reason: string }
  | { state: "read"; links: ObservedLink[]; apps: Array<{ app: string; records: number }>; truncated: boolean };

const URN = /^urn:admetos:([a-z][a-z0-9-]*[a-z0-9]):([a-z][a-z0-9_]{0,39}):([A-Za-z0-9._~-]{1,128})$/;

export const appOf = (urn: string): string | undefined => URN.exec(urn)?.[1];

/**
 * The records in other apps joined to the workflow, nearest first. Pipes' own records are left
 * out (the map already shows them), and so are `same_as` rows, which name the same thing twice.
 */
export function linksFrom(rootUrns: readonly string[], nb: Neighbourhood, self = "pipes"): Extract<GraphLayer, { state: "read" }> {
  const roots = new Set(rootUrns);
  const byId = new Map(nb.nodes.map((n) => [n.id, n]));
  const urnsOf = (id: string) => new Set(byId.get(id)?.urns ?? [id]);
  const isRoot = (id: string) => [...urnsOf(id)].some((u) => roots.has(u)) || roots.has(id);
  const seen = new Map<string, ObservedLink>();
  for (const n of nb.nodes) {
    if (isRoot(n.id)) continue;
    const app = appOf(n.id);
    if (!app || app === self) continue;
    const edge = nb.edges.find((e) => e.rel !== "same_as" && ((e.from === n.id && isRoot(e.to)) || (e.to === n.id && isRoot(e.from)))) ?? nb.edges.find((e) => e.rel !== "same_as" && (e.from === n.id || e.to === n.id));
    if (!edge) continue;
    seen.set(n.id, {
      urn: n.id,
      app,
      ...(n.card ? { is: n.card.is, title: n.card.title } : {}),
      rel: edge.rel,
      direction: edge.from === n.id ? "in" : "out",
      depth: n.depth
    });
  }
  const links = [...seen.values()].sort((a, b) => a.depth - b.depth || (a.app < b.app ? -1 : a.app > b.app ? 1 : a.urn < b.urn ? -1 : 1));
  const count = new Map<string, number>();
  for (const l of links) count.set(l.app, (count.get(l.app) ?? 0) + 1);
  return { state: "read", links, apps: [...count.entries()].map(([app, records]) => ({ app, records })).sort((a, b) => b.records - a.records || (a.app < b.app ? -1 : 1)), truncated: nb.truncated };
}
