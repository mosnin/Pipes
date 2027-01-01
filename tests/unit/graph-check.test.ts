import { describe, expect, it } from "vitest";
import { checkGraph } from "@/lib/cloud/graph-check";

const env = {
  NEO4J_URI: "neo4j+s://fixture.databases.neo4j.io", NEO4J_DATABASE: "neo4j",
  NEO4J_USERNAME: "operator", NEO4J_PASSWORD: "private-local-password", FABRIC_GRAPH_KEY: "x".repeat(64)
};
const base = "https://fixture.databases.neo4j.io/db/neo4j/query/v2";
const affinity = "neo4j-cluster-affinity";
type Graph = {
  at: number; version: string; nodes: {id: string}[]; links: {a:string;b:string}[];
};

function service(failure = "") {
  const log: { path: string; method: string; init: RequestInit }[] = [];
  const data = new Map<string, Graph>();
  const ok = (rows: unknown[][]) => Response.json({ data: { values: rows } }, { status: 202 });
  const fail = () => Response.json({ errors: [{ message: env.NEO4J_PASSWORD }] }, { status: 202 });
  let inserts = 0;
  const send: typeof fetch = async (url, init = {}) => {
    const path = String(url).slice(base.length);
    log.push({ path, method: init.method!, init });
    if (path === "/tx") {
      if (failure === "401") return new Response(null, { status:401 });
      if (failure === "no-tx") return fail();
      return Response.json({ transaction: { id: failure === "id" ? "../invalid" : "tx07" },
        data: { values: [[failure === "occupied" ? 1 : 0]] } }, {
        status: 202, headers: failure === "affinity" ? {} : { [affinity]: "member-private" }
      });
    }
    if (init.method === "DELETE") {
      if (failure === "rollback") return fail();
      data.clear();
      return new Response(null, { status: 202 });
    }
    const { statement, parameters: p } = JSON.parse(init.body as string);
    if (path === "") return ok([[failure === "residue" ? 1 : 0]]);
    if (p.tenants) return ok([[[...data.values()].reduce((n, v) => n + 1 + v.nodes.length, 0)]]);
    const stored = data.get(p.tenant);
    if (statement.includes("MERGE")) {
      inserts++;
      if (failure === "lost") throw new Error(env.NEO4J_PASSWORD);
      if (failure === "malformed") return fail();
      if (stored && stored.at > p.at && failure !== "backwards") return ok([]);
      data.set(p.tenant, p);
      return ok([[p.version, p.at]]);
    }
    if (!stored && failure === "shared") return ok([[100, []]]);
    if (!stored || stored.version !== p.version) return ok([]);
    return ok([[stored.at, stored.links.flatMap(l => l.a === p.focus ? [l.b] : l.b === p.focus ? [l.a] : [])]]);
  };
  return { log, send, writes: () => inserts, data };
}

describe("Aura commissioning", () => {
  it("exercises the production adapter without a production graph key, sends writes only to an explicit transaction, then reads again", async () => {
    const server = service();
    const result = await checkGraph({ ...env, FABRIC_GRAPH_KEY: undefined }, server.send);
    expect(result).toEqual({
      schema:"fabric1.graph-check.v1", ok:true, step:"complete",
      tests:["open","write","isolation","scope","ordering","replace","rollback","absence"],
      rollback:"acknowledged", absence:"confirmed"
    });
    expect(server.writes()).toBe(4);
    expect(server.data.size).toBe(0);
    const { log } = server;
    expect(log[0].path).toBe("/tx");
    expect(log.at(-2)).toMatchObject({ path:"/tx/tx07", method:"DELETE" });
    expect(log.at(-1)).toMatchObject({ path:"", method:"POST" });
    for (const {path,init} of log) {
      expect(init.redirect).toBe("error");
      expect(init.credentials).toBe("omit");
      expect(["","/tx","/tx/tx07"]).toContain(path);
      const headers = new Headers(init.headers);
      expect(headers.has(affinity)).toBe(path === "/tx/tx07");
      expect(headers.get("Authorization")).toMatch(/^Basic /);
      if (!init.body) continue;
      const q = JSON.parse(init.body as string);
      if (!q.parameters.tenants) expect(path).toBe("/tx/tx07");
      else expect(q.statement).toContain("count(");
      expect(init.body).not.toMatch(/synthetic|operator|member-private|private-local/);
    }
  });

  it("rejects a missing database, mismatched domain or untrusted transaction path before writes", async () => {
    const service1 = service();
    for (const uri of ["", "https://fixture.databases.neo4j.io/transaction", "https://example.org"]) {
      expect(await checkGraph({ ...env, NEO4J_URI:uri }, service1.send)).toMatchObject({ ok:false, step:"configuration" });
    }
    expect(service1.log).toHaveLength(0);
    for (const error of ["id","401","affinity","no-tx"]) {
      const mock = service(error);
      expect((await checkGraph(env,mock.send)).ok).toBe(false);
      expect(mock.log).toHaveLength(1);
      expect(mock.writes()).toBe(0);
    }
  });

  it("requests rollback on any error inside the transaction, rejects provider errors in a 202 and never prints provider details", async () => {
    for (const error of ["occupied","lost","malformed","shared","backwards","rollback","residue"]) {
      const mock = service(error);
      const result = await checkGraph(env,mock.send);
      expect(result.ok,error).toBe(false);
      expect(result.rollback).toBe(error === "rollback" ? "unconfirmed" : "acknowledged");
      expect(mock.log.slice(-2).map(row => row.method)).toEqual(["DELETE","POST"]);
      expect(result.absence).toBe(error === "residue" ? "unverified" : "confirmed");
      expect(JSON.stringify(result)).not.toMatch(/private|neo4j|fixture|tenant|member|tx07/);
    }
  });
});
