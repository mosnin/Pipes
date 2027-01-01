import { createHmac } from "node:crypto";
import type { WorkGraph } from "@/domain/cloud/topology";

type Env = Record<string, string | undefined>;
export function graphConfig(env: Env = process.env) {
  const { NEO4J_URI: uri, NEO4J_DATABASE: db, NEO4J_USERNAME: user, NEO4J_PASSWORD: password, FABRIC_GRAPH_KEY: key } = env;
  if (!uri || !db || !user || !password || !key || key.length < 32) return null;
  // Server-defined Aura DNS names only. No arbitrary hosts, proxies, path overrides or redirects.
  const host = /^(?:neo4j\+s|https):\/\/([a-z0-9-]+\.databases\.neo4j\.io)\/?$/.exec(uri)?.[1];
  if (!host || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(db)) return null;
  return { url: "https://" + host + "/db/" + db + "/query/v2", user, password, key };
}
type Config = NonNullable<ReturnType<typeof graphConfig>>;

export function projection(graph: WorkGraph, workspaceId: string, key: string) {
  const token = (scope: string) => createHmac("sha256", key).update(JSON.stringify(["fabric1:v1", workspaceId, scope])).digest("hex");
  const tenant = token("workspace");
  const nodes = graph.nodes.map((n) => ({ id: token(n.key), kind: n.kind }));
  const links = graph.links.map((l) => ({ a: token(l.from), b: token(l.to), relation: l.relation }));
  // Result order is not stable across source stores. Keep the index order for looking up refs.
  const version = token(JSON.stringify([nodes.map((n) => JSON.stringify(n)).sort(), links.map((l) => JSON.stringify(l)).sort()]));
  return { tenant, version, nodes, links };
}

async function query(config: Config, statement: string, parameters: object, send = fetch): Promise<unknown[][]> {
  try {
    const response = await send(config.url, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
      headers: { "Content-Type": "application/json", Accept: "application/json",
        Authorization: "Basic " + Buffer.from(config.user + ":" + config.password).toString("base64") },
      body: JSON.stringify({ statement, parameters })
    });
    if (!response.ok) throw new Error();
    const body = await response.json() as { errors?: unknown[]; data?: { values?: unknown[][] } };
    if (body.errors?.length || !Array.isArray(body.data?.values)) throw new Error();
    return body.data.values;
  } catch {
    throw new Error("The graph service is unavailable. The workspace remains the source of truth.");
  }
}

// One transactional replacement scoped to this tenant and our own label. No unrelated node or edge deletion.
// An existing unexpected relationship makes DELETE fail closed and rolls the entire transaction back.
const WRITE = `
MERGE (root:Fabric1Workspace {tenant: $tenant})
SET root.stamp = coalesce(root.stamp, 0) + 1
WITH root
WHERE coalesce(root.at, 0) <= $at
CALL (root) {
  MATCH (n:Fabric1Object {tenant: $tenant})-[r:FABRIC1_LINK]->(m:Fabric1Object {tenant: $tenant})
  DELETE r
}
CALL (root) {
  MATCH (old:Fabric1Object {tenant: $tenant})
  DELETE old
}
CALL (root) {
  UNWIND $nodes AS item
  CREATE (:Fabric1Object {tenant: $tenant, ref: item.id, kind: item.kind})
}
CALL (root) {
  UNWIND $links AS link
  MATCH (a:Fabric1Object {tenant: $tenant, ref: link.a}), (b:Fabric1Object {tenant: $tenant, ref: link.b})
  CREATE (a)-[:FABRIC1_LINK {relation: link.relation}]->(b)
}
SET root.version = $version, root.at = $at
RETURN root.version, root.at`;

const READ = `
MATCH (root:Fabric1Workspace {tenant: $tenant, version: $version})
MATCH (focus:Fabric1Object {tenant: $tenant, ref: $focus})
OPTIONAL MATCH (focus)-[r:FABRIC1_LINK]-(neighbor:Fabric1Object {tenant: $tenant})
RETURN root.at, collect(DISTINCT neighbor.ref)[0..200]`;

export async function syncProjection(config: Config, graph: WorkGraph, workspaceId: string, at: number, send = fetch) {
  const params = projection(graph, workspaceId, config.key);
  if (params.nodes.length > 1000 || params.links.length > 3000) throw new Error("This projection exceeds the workspace graph limit.");
  const result = await query(config, WRITE, { ...params, at }, send);
  if (result[0]?.[0] !== params.version) throw new Error("A newer graph has already been saved. Refresh and try again.");
  return { at, objects: params.nodes.length, links: params.links.length };
}

export async function graphNeighbors(config: Config, graph: WorkGraph, workspaceId: string, focus: string, send = fetch) {
  const { tenant, version, nodes } = projection(graph, workspaceId, config.key);
  const index = graph.nodes.findIndex((n) => n.key === focus);
  if (index < 0) return null;
  const rows = await query(config, READ, { tenant, version, focus: nodes[index].id }, send);
  if (!rows.length || !Array.isArray(rows[0][1])) return null;
  const found = new Set(rows[0][1]);
  // A projection never expands a caller's permissions. Intersect with the current authorized graph.
  const allowed = new Set(graph.links.flatMap((edge) => edge.from === focus ? [edge.to] : edge.to === focus ? [edge.from] : []));
  return { at: Number(rows[0][0]), keys: graph.nodes.flatMap((n, i) => found.has(nodes[i].id) && allowed.has(n.key) ? [n.key] : []) };
}
