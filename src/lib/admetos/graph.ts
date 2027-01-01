/**
 * The Admetos Graph (ADR 0067) over HTTP: the production adapter behind the observed map's
 * `GraphReader` port (src/domain/observed/graph.ts). Lifted from Scalar's signal adapter
 * (Sicarii `src/lib/signals/adapters.ts`): Pipes' machine token for the org at the events
 * audience with `events:read`, a 401 drops the cached token and tries once more, anything else
 * that is not an answer throws `GraphUnavailable` so the map says so.
 *
 * Inert unless the bus is configured (docs/admetos.md) and the workspace mirrors an org.
 */
import { GraphUnavailable, type GraphReader, type Neighbourhood } from "@/domain/observed/graph";
import { admetosBusConfig, BusTokenCache, busTokenKey, machineToken, timedFetch, type AdmetosBusConfig, type PublishDeps } from "./bus";
import { admetosStore } from "./server";

const tokens = new BusTokenCache();

export function httpGraphReader(cfg: AdmetosBusConfig, orgId: string, deps: PublishDeps): GraphReader {
  async function get(path: string): Promise<unknown> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const tok = await machineToken(cfg, orgId, deps, "events:read");
      if (!tok.ok) throw new GraphUnavailable(tok.outcome.kind === "published" ? "token refused" : tok.outcome.reason);
      let res: Response;
      try {
        res = await timedFetch(deps.fetch, `${cfg.eventsUrl}${path}`, { headers: { authorization: `Bearer ${tok.token}`, accept: "application/json" }, redirect: "manual" });
      } catch {
        throw new GraphUnavailable("no answer in time");
      }
      if (res.status === 401 && attempt === 0) {
        deps.cache.evict(busTokenKey(cfg, orgId, "events:read"));
        continue;
      }
      if (!res.ok) throw new GraphUnavailable(`HTTP ${res.status}`);
      return res.json();
    }
    throw new GraphUnavailable("token refused");
  }
  return {
    async neighbours(urn, depth) {
      const q = new URLSearchParams({ urn, depth: String(depth), limit: "100" });
      const body = (await get(`/v1/graph/neighbours?${q.toString()}`)) as Partial<Neighbourhood> | null;
      if (!body || !Array.isArray(body.nodes) || !Array.isArray(body.edges)) throw new GraphUnavailable("an answer Pipes could not read");
      return { root: String(body.root ?? urn), nodes: body.nodes, edges: body.edges, truncated: Boolean(body.truncated) };
    }
  };
}

/** The Graph reader for a workspace, or null when the bus is not configured or no org is mirrored. */
export async function graphReaderFor(workspaceId: string, source: Record<string, string | undefined> = process.env, expectedOrganization?: string): Promise<GraphReader | null> {
  const cfg = admetosBusConfig(source);
  if (!cfg) return null;
  const orgId = await admetosStore(source).orgOfWorkspace(workspaceId).catch(() => null);
  if (!orgId || (expectedOrganization !== undefined && orgId !== expectedOrganization)) return null;
  return httpGraphReader(cfg, orgId, { fetch, now: Date.now, cache: tokens });
}
