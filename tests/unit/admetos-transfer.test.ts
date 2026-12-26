// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { api, internal } from "../../convex/_generated/api";
import { convexWorld } from "../support/convex-world";
import { PROJECT_KIND, QUEUE_INDEX, PROJECT_SUMMARY, RELEASE_KIND } from "@/domain/cloud/kinds";
import { queue } from "@/domain/cloud/overview";

const issuer = "https://accounts.example.test";
const orgId = "org_migration";
const subject = "user_migration";
const iso = () => new Date().toISOString();

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

async function setup() {
  const world = await convexWorld();
  vi.stubEnv("ADMETOS_ISSUER", issuer);
  const { t, owner } = world;
  const ownerId = owner.userId as Id<"users">;
  const workspaceId = owner.workspaceId as Id<"workspaces">;
  const target = { ownerId, workspaceId, issuer, subject, orgId };
  const approval = { ...target, reference: "MIG-482", confirm: workspaceId + "=>" + orgId };
  const input = {
    issuer, subject, email: "North@example.test", emailVerified: true, name: "North", sid: "fixture",
    org: { id: orgId, slug: "north", name: "North Inc", role: "owner" as const, membershipVersion: 9 },
    expiresAt: Date.now() + 60000
  };
  const signIn = (patch = {}) => t.mutation(api.admetos.signInWithAdmetos, {
    input: { ...input, ...patch }, serverKey: process.env.PIPES_CONVEX_SERVER_KEY!
  });
  return { ...world, target, approval, input, workspaceId, ownerId, signIn };
}

it("preserves scoped records and plan in the same transaction as the approved owner's first sign-in", async () => {
  const { t, target, approval, workspaceId, ownerId, systemId, input, signIn, repos, other } = await setup();
  const createdAt = iso();
  const sample = await t.run(async (ctx) => {
    await ctx.db.patch(workspaceId, { plan: "Builder" });
    const token = await ctx.db.insert("agent_tokens", {
      workspaceId, name: "old", createdAt, capabilities: [], createdByUserId: other.userId as Id<"users">, tokenHash: "fixture", tokenPreview: "test"
    });
    const invite = await ctx.db.insert("system_invites", { workspaceId, status: "pending", email: "invited@example.test", role: "Viewer",
      token: "fixture", createdAt, expiresAt: new Date(Date.now() + 60000).toISOString(), invitedBy: ownerId });
    const project = await ctx.db.insert("documents", { kind: PROJECT_KIND, docId: "stable", data: { state: "running" },
      workspaceId, createdAt, updatedAt: createdAt });
    return { token, invite, project };
  });
  expect(await t.query(internal.transfer.preview, target)).toEqual({ workspaceId, orgId, plan: "Builder", workflows: 1, more: false });
  await expect(t.mutation(internal.transfer.stage, { ...approval, confirm: "other" })).rejects.toThrow(/confirmation_required/);
  expect(await signIn()).toMatchObject({ ok: false, reason: "account_link_required" });
  const stage = await t.mutation(internal.transfer.stage, approval);
  await expect(t.mutation(internal.transfer.stage, approval)).rejects.toThrow(/already_staged/);
  for (const patch of [{ issuer: "https://elsewhere.test" }, { subject: "other" }, { email: "wrong@example.test" },
    { emailVerified: false }, { org: { ...input.org, role: "member" } }]) {
    expect(await signIn(patch)).toMatchObject({ ok: false, reason: "transfer_reserved" });
  }
  expect((await t.run((ctx) => ctx.db.get(workspaceId)))?.admetosOrgId).toBeUndefined();
  expect(await signIn()).toMatchObject({ ok: true, linked: true, workspaceId });
  expect(await signIn()).toMatchObject({ ok: true, linked: false, workspaceId });
  expect((await repos.systems.list(workspaceId))[0].id).toBe(systemId);
  await t.run(async (ctx) => {
    expect(await ctx.db.get(workspaceId)).toMatchObject({ ownerId, plan: "Builder", admetosOrgId: orgId });
    expect((await ctx.db.get(stage.id))?.state).toBe("applied");
    expect((await ctx.db.get(sample.token))?.revokedAt).toBeTruthy();
    expect((await ctx.db.get(sample.invite))?.status).toBe("canceled");
    expect(await ctx.db.get(sample.project)).toMatchObject({ workspaceId, data: { state: "running" } });
  });
  await expect(t.mutation(internal.transfer.stage, approval)).rejects.toThrow(/already_bound/);
});

it("supports cancel, expiry and transactional rollback when an operator changes the source", async () => {
  const { t, approval, signIn, workspaceId, other, ownerId } = await setup();
  const stage = () => t.mutation(internal.transfer.stage, approval);
  const a = await stage();
  await t.mutation(internal.transfer.cancel, { id: a.id });
  expect(await signIn()).toMatchObject({ ok: false, reason: "account_link_required" });
  const b = await stage();
  await t.run((ctx) => ctx.db.patch(b.id, { expiresAt: Date.now() - 1 }));
  expect(await signIn()).toMatchObject({ ok: false, reason: "account_link_required" });
  const c = await stage();
  await t.run((ctx) => ctx.db.patch(workspaceId, { ownerId: other.userId as Id<"users"> }));
  await expect(signIn()).rejects.toThrow(/owner_required/);
  await t.run(async (ctx) => {
    expect((await ctx.db.get(c.id))?.state).toBe("staged");
    expect((await ctx.db.get(workspaceId))?.admetosOrgId).toBeUndefined();
    expect(await ctx.db.query("admetos_identities").collect()).toEqual([]);
    await ctx.db.patch(workspaceId, { ownerId });
  });
  expect(await signIn()).toMatchObject({ ok: true, linked: true, workspaceId });
});

it("indexes earlier accounts in bounded pages and never trusts a partial email lookup", async () => {
  const { t, signIn } = await setup();
  await t.run(async (ctx) => {
    for (let i = 0; i < 218; i++) await ctx.db.insert("users", { externalId: "old_" + i, email: i + "@EXAMPLE.test",
      name: "Fixture", createdAt: iso(), updatedAt: iso() });
  });
  await expect(signIn()).rejects.toThrow(/identity_index_pending/);
  expect(await t.mutation(internal.admetos.indexIdentities, {})).toEqual({ processed: 200, more: true });
  expect(await t.mutation(internal.admetos.indexIdentities, {})).toEqual({ processed: 18, more: false });
  expect(await t.mutation(internal.admetos.indexIdentities, {})).toEqual({ processed: 0, more: false });
  expect(await signIn({ email: "1@example.test" })).toMatchObject({ ok: false, reason: "account_link_required" });
});

it("recovers older fleet queue entries without including external tasks in read-only leases", async () => {
  const { t, repos, owner, workspaceId } = await setup();
  const roles = ["Analyst", "Publisher"];
  const tasks = [{ id: "read", kind: "agent", role: roles[0], costMicros: 10, effect: "read" },
    { id: "send", kind: "agent", role: roles[1], costMicros: 10, effect: "external" }];
  const now = Date.now();
  await t.run(async (ctx) => {
    const add = (kind: string, docId: string, data: object, refId?: string) => ctx.db.insert("documents",
      { kind, docId, data, refId, workspaceId, createdAt: iso(), updatedAt: iso() });
    await add(RELEASE_KIND, "version", { plan: { tasks } });
    for (let i = 0; i < 11; i++) {
      const id = "p" + String(i).padStart(2, "0");
      await add(QUEUE_INDEX, id, { id, rev: 0, roles, nextCheck: now + 200, updatedAt: now + i }, "ready");
      await add(PROJECT_SUMMARY, id, { version: "version", ready: ["read", "send"], remaining: 50 });
    }
  });
  const page = await t.mutation(internal.documents.reindexWork, {});
  expect(page).toEqual({ processed: 8, after: "p07" });
  expect(await t.mutation(internal.documents.reindexWork, { after: page.after! })).toEqual({ processed: 3, after: null });
  await t.mutation(internal.documents.reindexWork, {});
  expect((await queue(repos, owner, now, "Analyst", 12, true)).ready).toHaveLength(11);
  expect((await queue(repos, owner, now, "Publisher", 12, true)).ready).toHaveLength(0);
  expect((await queue(repos, owner, now, "Publisher", 12, false)).ready).toHaveLength(11);
});
