// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import * as documentFunctions from "../../convex/documents";
import { FOREIGN_DOCUMENT, UNSCOPED_LIST } from "@/lib/convex/documentScope";
import { createMockRepositories } from "@/lib/repositories/mock";

const SECRET = "s".repeat(40);
type Fn = { _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };
const fns = documentFunctions as unknown as Record<string, Fn>;

type Row = { _id: string; kind: string; docId: string; workspaceId: string; refId?: string; data: unknown };

/** Enough of Convex's db for convex/documents.ts: indexed equality reads and writes on one table. */
function fakeDb(rows: Row[]) {
  let next = rows.length;
  const query = () => ({
    withIndex: (_name: string, build: (q: unknown) => unknown) => {
      const eq: Record<string, unknown> = {};
      const q = { eq: (field: string, value: unknown) => ((eq[field] = value), q) };
      build(q);
      const hits = () => rows.filter((r) => Object.entries(eq).every(([k, v]) => (r as Record<string, unknown>)[k] === v));
      return { first: async () => hits()[0] ?? null, collect: async () => hits() };
    }
  });
  return {
    rows,
    ctx: {
      db: {
        query,
        insert: async (_table: string, value: Omit<Row, "_id">) => rows.push({ ...value, _id: `doc_${++next}` }),
        patch: async (id: string, value: Partial<Row>) => Object.assign(rows.find((r) => r._id === id)!, value),
        delete: async (id: string) => rows.splice(rows.findIndex((r) => r._id === id), 1)
      }
    }
  };
}

const bRow = (): Row => ({ _id: "doc_b", kind: "design", docId: "sys_b", workspaceId: "ws_b", refId: "sys_b", data: { rev: 0, secret: "b" } });

afterEach(() => vi.unstubAllEnvs());

describe("Convex document store keeps each workspace's documents", () => {
  it("refuses a put that would take over another workspace's document", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const { rows, ctx } = fakeDb([bRow()]);
    await expect(fns.put._handler(ctx, { serverKey: SECRET, kind: "design", id: "sys_b", workspaceId: "ws_a", data: { secret: "a" } })).rejects.toThrow(FOREIGN_DOCUMENT);
    expect(rows[0]).toMatchObject({ workspaceId: "ws_b", data: { secret: "b" } });
  });

  it("refuses a commit whose put or insert names another workspace's document", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const { rows, ctx } = fakeDb([bRow()]);
    await expect(fns.commit._handler(ctx, { serverKey: SECRET, put: { kind: "design", id: "sys_b", workspaceId: "ws_a", data: { rev: 1 }, expectedRev: 0 } })).rejects.toThrow(FOREIGN_DOCUMENT);
    await expect(
      fns.commit._handler(ctx, { serverKey: SECRET, put: { kind: "run", id: "run_a", workspaceId: "ws_a", data: { rev: 1 }, expectedRev: -1 }, inserts: [{ kind: "design", id: "sys_b", workspaceId: "ws_a", data: {} }] })
    ).rejects.toThrow(FOREIGN_DOCUMENT);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ workspaceId: "ws_b", data: { secret: "b" } });
  });

  it("still updates a document in its own workspace", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const { rows, ctx } = fakeDb([bRow()]);
    await fns.put._handler(ctx, { serverKey: SECRET, kind: "design", id: "sys_b", workspaceId: "ws_b", data: { secret: "b2" } });
    expect(rows[0]).toMatchObject({ workspaceId: "ws_b", data: { secret: "b2" } });
  });

  it("lists one workspace, or every workspace only when asked to", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const { ctx } = fakeDb([bRow(), { ...bRow(), _id: "doc_a", docId: "sys_a", workspaceId: "ws_a", refId: "shared" }, { ...bRow(), _id: "doc_c", docId: "sys_c", refId: "shared" }]);
    await expect(fns.list._handler(ctx, { serverKey: SECRET, kind: "design" })).rejects.toThrow(UNSCOPED_LIST);
    await expect(fns.list._handler(ctx, { serverKey: SECRET, kind: "design", refId: "shared" })).rejects.toThrow(UNSCOPED_LIST);
    const scoped = (await fns.list._handler(ctx, { serverKey: SECRET, kind: "design", workspaceId: "ws_a", refId: "shared" })) as Array<{ id: string }>;
    expect(scoped.map((d) => d.id)).toEqual(["sys_a"]);
    const all = (await fns.list._handler(ctx, { serverKey: SECRET, kind: "design", allWorkspaces: true })) as unknown[];
    expect(all).toHaveLength(3);
  });
});

describe("the mock document store refuses the same things", () => {
  it("refuses cross-workspace writes and unscoped lists", async () => {
    const repos = createMockRepositories();
    await repos.documents.put({ kind: "tenancy_probe", id: "doc_1", workspaceId: "ws_b", data: { secret: "b" } });
    await expect(repos.documents.put({ kind: "tenancy_probe", id: "doc_1", workspaceId: "ws_a", data: { secret: "a" } })).rejects.toThrow(FOREIGN_DOCUMENT);
    await expect(repos.documents.commit({ put: { kind: "tenancy_probe", id: "doc_2", workspaceId: "ws_a", data: { rev: 1 }, expectedRev: -1 }, inserts: [{ kind: "tenancy_probe", id: "doc_1", workspaceId: "ws_a", data: {} }] })).rejects.toThrow(FOREIGN_DOCUMENT);
    expect(await repos.documents.get("tenancy_probe", "doc_2")).toBeNull();
    expect((await repos.documents.get("tenancy_probe", "doc_1"))?.data).toEqual({ secret: "b" });
    await expect(repos.documents.list("tenancy_probe", {} as never)).rejects.toThrow(UNSCOPED_LIST);
    expect(await repos.documents.list("tenancy_probe", { workspaceId: "ws_a" })).toEqual([]);
    expect(await repos.documents.list("tenancy_probe", { allWorkspaces: true })).toHaveLength(1);
  });
});
