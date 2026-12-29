import { randomBytes, randomUUID } from "node:crypto";
import type { WorkGraph } from "@/domain/cloud/topology";
import { graphConfig, graphNeighbors, projection, syncProjection } from "./aura";

// A command-line commissioning check. No workspace store, generic statement
// input or commit operation is available to this module.
const fixture: WorkGraph = {
  nodes: ["system", "workflow", "project", "run"].map((kind) => ({
    kind: kind as WorkGraph["nodes"][number]["kind"],
    key: kind + ":synthetic",
    ref: "synthetic", title: "Synthetic check", href: "/synthetic"
  })),
  links: [
    { from: "system:synthetic", to: "workflow:synthetic", relation: "uses" },
    { from: "system:synthetic", to: "project:synthetic", relation: "launches" },
    { from: "run:synthetic", to: "project:synthetic", relation: "child of" }
  ]
};
const smaller: WorkGraph = { nodes: fixture.nodes.slice(0, 3), links: fixture.links.slice(0, 2) };
const count = `CALL () {
  MATCH (n:Fabric1Object) WHERE n.tenant IN $tenants RETURN count(n) AS items
  UNION ALL
  MATCH (n:Fabric1Workspace) WHERE n.tenant IN $tenants RETURN count(n) AS items
} RETURN sum(items)`;
const affinityHeader = "neo4j-cluster-affinity";
const requireTrue = (condition: boolean) => {
  if (!condition) throw new Error("Graph check failed.");
};

async function checkedBody(response: Response) {
  requireTrue(response.ok && !response.redirected);
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  requireTrue(!body.errors || (Array.isArray(body.errors) && !body.errors.length));
  return body;
}

export async function checkGraph(env: Record<string, string | undefined>, send = fetch) {
  const tests: string[] = [];
  let step = "configuration";
  let rollback = "not_started";
  let absence = "unverified";
  const report = (ok: boolean) => ({
    schema: "fabric1.graph-check.v1", ok, step, tests, rollback, absence
  });
  const config = graphConfig({ ...env, FABRIC_GRAPH_KEY: randomBytes(32).toString("hex") });
  if (!config) return report(false);
  const auth = "Basic " + Buffer.from(config.user + ":" + config.password).toString("base64");
  const first = randomUUID(), other = randomUUID();
  const tenants = [first, other].map(id => projection(fixture, id, config.key).tenant);
  const counts = JSON.stringify({ statement: count, parameters: { tenants } });
  const base = config.url;
  let route = "", affinity = "";
  const request = (path: string, body?: string, member?: string) => send(base + path, {
    method: body === undefined ? "DELETE" : "POST",
    headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json",
      ...(member ? { [affinityHeader]: member } : {}) },
    body, cache: "no-store", redirect: "error", credentials: "omit", signal: AbortSignal.timeout(12_000)
  });
  const adapter: typeof fetch = (url, init) => {
    if (!route || !affinity || url !== base || init?.method !== "POST" || typeof init.body !== "string") {
      throw new Error("No active graph check.");
    }
    return request(route, init.body, affinity);
  };
  const verifySize = async (n: number, active = true) => {
    const doc = await checkedBody(await request(active ? route : "", counts, active ? affinity : ""));
    requireTrue(JSON.stringify(doc.data?.values) === JSON.stringify([[n]]));
  };
  const passed = () => tests.push(step);
  const focus = "project:synthetic";
  const read = async (graph: WorkGraph, workspace: string, stamp: number, keys: string[]) => {
    const result = await graphNeighbors(config, graph, workspace, focus, adapter);
    requireTrue(result?.at === stamp && JSON.stringify(result.keys) === JSON.stringify(keys));
  };
  try {
    step = "open";
    const response = await request("/tx", counts);
    const doc = await checkedBody(response);
    const tx = doc.transaction?.id;
    affinity = response.headers.get(affinityHeader) ?? "";
    if (typeof tx !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(tx) || !affinity) return report(false);
    route = "/tx/" + tx;
    rollback = "unconfirmed";
    try {
      requireTrue(JSON.stringify(doc.data?.values) === "[[0]]");
      passed();
      step = "write";
      await syncProjection(config, fixture, first, 100, adapter);
      await read(fixture, first, 100, ["system:synthetic", "run:synthetic"]);
      passed();
      step = "isolation";
      requireTrue(await graphNeighbors(config, fixture, other, focus, adapter) === null);
      await syncProjection(config, fixture, other, 99, adapter);
      await verifySize(10);
      passed();
      step = "scope";
      requireTrue(await graphNeighbors(config, smaller, first, focus, adapter) === null);
      passed();
      step = "ordering";
      let refused = false;
      try {
        await syncProjection(config, smaller, first, 98, adapter);
      } catch (error) {
        if (!(error instanceof Error && error.message.includes("newer graph"))) throw error;
        refused = true;
      }
      requireTrue(refused);
      await read(fixture, first, 100, ["system:synthetic", "run:synthetic"]);
      passed();
      step = "replace";
      await syncProjection(config, smaller, first, 101, adapter);
      await read(smaller, first, 101, ["system:synthetic"]);
      await read(fixture, other, 99, ["system:synthetic", "run:synthetic"]);
      await verifySize(9);
      passed();
      step = "rollback";
    } finally {
      try {
        await checkedBody(await request(route, undefined, affinity));
        rollback = "acknowledged";
      } finally {
        route = "";
        affinity = "";
        if (step === "rollback" && rollback === "acknowledged") {
          passed();
          step = "absence";
        }
        await verifySize(0, false);
        absence = "confirmed";
      }
    }
    passed();
    step = "complete";
    return report(true);
  } catch {
    // Only fixed stage names escape. Never print a provider body or a tenant.
    return report(false);
  }
}
