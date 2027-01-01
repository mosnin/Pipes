// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { getConvexHttpClient } from "@/lib/convex/httpClient";
import { api, internal } from "../../convex/_generated/api";
import { convexWorld } from "../support/convex-world";
import { catalog } from "@/domain/cloud/catalog";
import { delivery, taskCards, taskReference, cardCount } from "@/domain/cloud/directory";
import { directory } from "@/domain/cloud/sharing";
import { planOf } from "@/domain/cloud/plan";
import { projects } from "@/domain/cloud/projects";
import { startProject } from "@/domain/cloud/runtime";
import { createRunService } from "@/domain/runs/service";
import { buildEnvelope, locateObject, MAX_LINKS, objectUrn } from "@/lib/admetos/events-contract";
import { type ClaimedRow } from "@/lib/admetos/outbox";
import type { AppContext } from "@/lib/repositories/contracts";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

async function fixture() {
  const { repos, owner, other, t } = await convexWorld();
  // Bypass only the 2 ms client batching delay so scheduled drains stay frozen.
  repos.documents.applyProject = async (request) => (await getConvexHttpClient().mutation(api.documents.applyProject, { items: [request] } as never))[0] as never;
  const runtime = { repos, runs: createRunService(repos), now: Date.now };
  const versions = catalog(runtime);
  const jobs = projects(runtime);
  const v = await versions.draft(owner, { plan: {
    name: "Confidential", goal: "Private goal",
    tasks: [{ id: "secretOne", title: "Sensitive", failureRate: 0 }, { id: "secretTwo", title: "Private", needs: ["secretOne"], failureRate: 0 }]
  } });
  const evalRun = await versions.evaluateVersion(owner, v.id);
  await versions.review(owner, v.id, "publish", evalRun.id);
  const { id } = await jobs.start(owner, v.id, "The actual project input", "fixture");
  const ws = owner.workspaceId as Id<"workspaces">;
  await t.run((ctx) => ctx.db.patch(ws, { admetosOrgId: "org-test" }));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubEnv("ADMETOS_ISSUER", "https://accounts.example.test");
  vi.stubEnv("ADMETOS_CLIENT_ID", "pipes");
  vi.stubEnv("ADMETOS_CLIENT_SECRET", "synthetic");
  vi.stubEnv("ADMETOS_EVENTS_URL", "https://events.example.test");
  vi.stubGlobal("fetch", () => Promise.reject(new Error("No network in this test")));
  const view = async () => {
    const data = await directory(repos, owner, id);
    if (!("counts" in data) || !data.counts) throw new Error("Expected a receipt summary");
    return data;
  };
  const change = async (enabled: boolean, as: AppContext = owner) => {
    const { revision, projectRevision } = await view();
    return directory(repos, as, id, { enabled, revision, projectRevision });
  };
  const claim = async () => await t.mutation(internal.admetosOutbox.claim, { limit: 25 }) as ClaimedRow[];
  const settle = (row: ClaimedRow, status = "sent") => t.mutation(internal.admetosOutbox.settle,
    { eventId: row.eventId, claimId: row.claimId, settlement: { status, attempts: 1, at: Date.now(), error: "test_failure" } });
  return { t, repos, ws, id, jobs, owner, other, view, change, claim, settle };
}

it("preserves every edge at maximum fan-in without exposing authored identifiers", async () => {
  const roots = Array.from({ length: 32 }, (_, i) => ({ id: "sensitive" + i, title: "secret title" }));
  const plan = planOf({ name: "private", goal: "sensitive", tasks: [
    ...roots, ...Array.from({ length: 96 }, (_, i) => ({ id: "child" + i, title: "hidden", needs: roots.map((r) => r.id) }))
  ] });
  const id = "prj_" + "9".repeat(32);
  const p = startProject({ id, input: "sensitive", version: "private" }, { plan, actor: { type: "user", id: "owner" }, at: 1 });
  p.sharing = { enabled: true, generation: 1, at: 2 };
  const cards = taskCards(p, plan);
  expect(cards.length).toEqual(224);
  expect(cards.length).toEqual(cardCount(plan));
  expect(delivery(p, plan).total).toBe(224);
  expect(cards.every((c) => c.links!.length <= MAX_LINKS)).toBe(true);
  expect(JSON.stringify(cards)).not.toMatch(/secret|private|sensitive|hidden|owner|child/);
  const refs = roots.map((_, i) => taskReference(id, 1, i + 1));
  for (let i = 33; i <= 128; i++) {
    const forTask = cards.filter((r) => r.id === id + ".1." + i);
    expect(forTask.flatMap((r) => r.links!).filter((l) => refs.includes(l.urn))).toHaveLength(32);
    expect(new Set(forTask.flatMap((r) => r.links!).map((l) => l.urn))).toEqual(new Set([...refs, objectUrn("project", id), objectUrn("task_links", id + ".1." + i)]));
    for (const card of forTask) expect(locateObject(card.kind, card.id)).toEqual("/projects/" + id + "?slot=" + i + "&grant=1");
  }
  p.sharing.enabled = false;
  const removal = await buildEnvelope(taskCards(p, plan)[0], "org", "workspace");
  expect(removal.data).toEqual({ workspaceId: "workspace" });
  expect(removal.type).toEqual("com.admetos.pipes.task.deleted");
  expect(locateObject("task", id + ".1.129")).toBeNull();
  expect(locateObject("task", "other")).toBeNull();
});

it("shares, updates and removes in one workspace and tracks receipts without touching runtime clocks", async () => {
  const { repos, id, jobs, owner, other, change, view, claim, settle } = await fixture();
  expect(await view()).toMatchObject({ enabled: false, manage: true, revision: -1, available: true, slots: [] });
  await expect(directory(repos, other, id)).rejects.toMatchObject({ code: "not_found" });
  await expect(change(true, { ...owner, role: "Editor" })).rejects.toMatchObject({ code: "not_allowed" });
  await expect(change(true, { ...owner, actorType: "agent", capabilities: ["systems:write"] })).rejects.toMatchObject({ code: "not_allowed" });
  const action = { enabled: true, projectRevision: 0, revision: -1 };
  const concurrent = await Promise.allSettled([directory(repos, owner, id, action), directory(repos, owner, id, action)]);
  expect(concurrent.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await view()).counts).toEqual({ total: 2, pending: 2, sent: 0, failed: 0 });
  const first = await claim();
  expect(first).toHaveLength(2);
  expect(JSON.stringify(first)).not.toMatch(/secret|Sensitive|Confidential|Private|actual project input/);
  await jobs.execute(owner, id, { op: "claim", leaseSeconds: 60 }, "take");
  // Claims may use the next millisecond to establish ordering.
  await new Promise<void>((done) => setImmediate(done));
  const rows = await claim();
  expect(rows.filter((r) => r.envelope.type.endsWith("task.changed"))).toHaveLength(1);
  for (const row of rows) await settle(row);
  for (const row of first) await settle(row);
  expect((await view()).counts).toMatchObject({ sent: 2, pending: 0 });
  const before = await jobs.detail(owner, id);
  await change(false);
  const after = await jobs.detail(owner, id);
  expect(before.project.updatedAt).toEqual(after.project.updatedAt);
  expect(before.project.work).toEqual(after.project.work);
  expect((await view()).slots).toEqual([]);
  const removals = await claim();
  expect(removals).toHaveLength(2);
  expect(removals.every((r) => r.envelope.type.endsWith("task.deleted") && !r.envelope.data.object)).toBe(true);
  await expect(change(true)).rejects.toMatchObject({ code: "conflict" });
  for (const row of removals) await settle(row);
  expect((await view()).counts).toMatchObject({ sent: 2, failed: 0, pending: 0 });
  await change(true);
  expect((await view()).slots).toContain(taskReference(id, 2, 1));
});

it.each(["membership", "organization", "withdrawal", "removed"] as const)("fences pending task cards after %s changes", async (scenario) => {
  const { owner, ws, t, change, view, claim } = await fixture();
  await change(true);
  if (scenario === "organization") await t.run((ctx) => ctx.db.patch(ws, { admetosOrgId: "other" }));
  if (scenario === "removed") await t.run((ctx) => ctx.db.patch(ws, { admetosEndedAt: Date.now() }));
  if (scenario === "membership") {
    const uid = owner.userId as Id<"users">;
    const row = await t.run((ctx) => ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) =>
      q.eq("workspaceId", ws).eq("userId", uid)).unique());
    await t.run((ctx) => ctx.db.patch(row!._id, { role: "Viewer" }));
  }
  if (scenario === "withdrawal") await change(false);
  else expect(await view()).toMatchObject({ paused: true, slots: [] });
  const rows = await claim();
  expect(rows.filter((r) => r.envelope.type.endsWith(".changed"))).toHaveLength(0);
  expect(rows.filter((r) => r.envelope.type.endsWith(".deleted"))).toHaveLength(scenario === "withdrawal" ? 2 : 0);
});

it("keeps late acknowledgements out of the removal summary", async () => {
  const { change, view, claim, settle } = await fixture();
  await change(true);
  const first = await claim();
  await change(false);
  const remove = await claim();
  await settle(remove[0]);
  await settle(remove[1], "dead");
  for (const row of first) await settle(row);
  expect((await view()).counts).toEqual({ total: 2, sent: 1, failed: 1, pending: 0 });
  expect(await settle(first[0])).toBe(false);
});

it("can request a new removal delivery after a failed acknowledgement", async () => {
  const { repos, owner, id, change, view, claim, settle } = await fixture();
  await change(true);
  await change(false);
  for (const row of await claim()) await settle(row, "dead");
  const { projectRevision, revision, counts } = await view();
  expect(counts.failed).toBe(2);
  await directory(repos, owner, id, { projectRevision, revision, retryRemoval: true, enabled: false });
  const rows = await claim();
  expect(rows.every((r) => r.envelope.type.endsWith(".deleted"))).toBe(true);
  for (const row of rows) await settle(row);
  expect((await view()).counts).toMatchObject({ sent: 2, pending: 0, failed: 0 });
});

it("reads only connected live records, excludes local cards and never forwards a related title", async () => {
  const { related, visibleCard } = await import("@/domain/cloud/connected");
  const { owner, id } = await fixture();
  const item = { kind: "project" as const, ref: id, key: "project:" + id, title: "Task", href: "/projects/" + id };
  const root = objectUrn("project", id);
  const link = objectUrn("project_ref", id + ".1.1");
  const external = "urn:admetos:orbit:project:sample";
  const missing = "urn:admetos:orbit:project:other";
  const deleted = "urn:admetos:orbit:project:removed";
  const node = (urn: string, depth: number) => ({ id: urn, depth, urns: [urn], card: { is: "document", title: "untrusted content" } });
  const reader = {
    async neighbours(urn: string) {
      return { root: urn, truncated: false,
        nodes: urn === root ? [node(root, 0), node(link, 1), node(external, 2), node(missing, 1), { ...node(deleted, 1), card: undefined }] :
          [{ ...node(external, 0), urns: [external, missing], records: [{ urn: external, card: { is: "document" } }] }],
        edges: [{ from: link, to: root, rel: "part_of" }, { from: link, to: external, rel: "about" },
          { from: deleted, to: root, rel: "about" }, { from: missing, to: root, rel: "bad" }] };
    }
  };
  expect(await visibleCard(reader, external)).toBe(true);
  expect(await visibleCard(reader, missing)).toBe(false);
  expect(await visibleCard(reader, root)).toBe(false);
  const direct = await related(owner, item, 1, 5, async () => reader);
  expect(direct.items).toHaveLength(0);
  const response = await related(owner, item, 2, 5, async () => reader);
  expect(response.items).toEqual([{ urn: external, app: "orbit", distance: 2, direction: "out", relation: "about" }]);
  expect(JSON.stringify(response)).not.toContain("untrusted content");
  await expect(related({ ...owner, actorType: "agent", capabilities: ["systems:write"] }, item, 2, 5, async () => reader))
    .rejects.toMatchObject({ code: "not_allowed" });
  expect((await related(owner, item, 2, 5, async () => null)).state).toEqual("off");
  expect((await related(owner, item, 2, 5, async () => { throw new Error("offline"); })).state).toEqual("unavailable");
});

it("checks the external target before linking it and removes that edge on withdrawal", async () => {
  const graph = await import("@/lib/admetos/graph");
  const { repos, owner, id, view, claim, change } = await fixture();
  const external = "urn:admetos:orbit:project:shared";
  const record = { is: "document", title: "Untrusted external text" };
  vi.spyOn(graph, "graphReaderFor").mockResolvedValue({ async neighbours() {
    return { edges: [], root: external, truncated: false, nodes: [
      { id: external, urns: [external], depth: 0, card: record, records: [{ urn: external, card: record }] }
    ] };
  } });
  const options = { enabled: true, revision: -1, projectRevision: 0 };
  await expect(directory(repos, owner, id, { ...options, related: external + "-private" })).rejects.toMatchObject({ code: "conflict" });
  await directory(repos, owner, id, { ...options, related: external });
  expect((await view()).counts.total).toEqual(3);
  const items = await claim();
  const shared = items.find((r) => r.envelope.subject.includes(":project_ref:"))!.envelope;
  expect(shared.data.links).toContainEqual({ rel: "about", urn: external });
  expect(JSON.stringify(shared)).not.toContain(record.title);
  await change(false);
  const removals = await claim();
  expect(removals.map((r) => r.envelope.subject)).toContain(shared.subject);
  expect(JSON.stringify(removals)).not.toContain(external);
});

it("withdraws during worker progress without losing a claim or re-enabling the old grant", async () => {
  const { repos, jobs, owner, id, change, view } = await fixture();
  await change(true);
  const commit = repos.documents.commit.bind(repos.documents);
  const before = await view();
  const conflict = vi.spyOn(repos.documents, "commit").mockImplementationOnce(async (request) => {
    await jobs.execute(owner, id, { op: "claim", leaseSeconds: 60 }, "take-during-withdrawal");
    return commit(request);
  });
  await change(false);
  expect(conflict).toHaveBeenCalledTimes(2);
  const after = await view();
  expect(after.projectRevision).toBe(before.projectRevision + 2);
  expect(after.revision).toBe(before.revision + 1);
  expect(after.enabled).toBe(false);
  await expect(directory(repos, owner, id, { enabled: false, revision: before.revision, projectRevision: before.projectRevision }))
    .rejects.toMatchObject({ code: "conflict" });
});
