// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { applyMemberEvent, signIn } from "@/lib/admetos/core";
import { CONSUMED_EVENT_TYPES, MEMBER_REMOVED, MEMBER_ROLE_CHANGED, PERSON_ERASED, admetosConsumerConfig, memberChange, parseEnvelope, receiveDelivery, sealSecret, secretAad, signWebhook, type InboundStore } from "@/lib/admetos/inbound";
import { dbMemberRepo, dbRepo } from "@/lib/admetos/store";
import { store as mockStore, type DbShape } from "@/lib/convex/store";
import { createMockRepositories } from "@/lib/repositories/mock";
import { actingOwner, admetosAgentWorkspaceContext, getProtocolContext } from "@/lib/protocol/auth";
import { hashAgentToken } from "@/lib/protocol/tokens";

/**
 * Leaving an Admetos org (docs/admetos.md, "Leaving an org"): Accounts'
 * member.removed ends the person's membership in the workspace mirroring the
 * org, the sessions opened there and the agent tokens they created there;
 * member.role_changed follows an existing membership and never makes one.
 */

const ISSUER = "https://accounts.test";
const KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 1)).toString("base64");
const ENV = {
  ADMETOS_ISSUER: ISSUER,
  ADMETOS_CLIENT_ID: "pipes-web",
  ADMETOS_CLIENT_SECRET: "client-secret-placeholder",
  ADMETOS_EVENTS_URL: "https://events.test",
  ADMETOS_WEBHOOK_SECRET_KEY: KEY
};
const cfg = admetosConsumerConfig(ENV)!;
const SECRETS: Record<string, string> = { org_1: "whsec_acme", org_2: "whsec_other" };

afterEach(() => {
  vi.unstubAllEnvs();
});

function emptyDb(): DbShape {
  return { users: [], workspaces: [], memberships: [], planState: [], agentTokens: [], audits: [], admetosIdentities: [], admetosSessions: [], admetosLogoutJtis: [], admetosSubscriptions: [], admetosInboundEvents: [] } as unknown as DbShape;
}

/** Ada owns org_1's workspace (an org owner), Bo is a member there; both signed in through Admetos. Bo also created an agent token. */
async function world() {
  const db = emptyDb();
  const repo = dbRepo(db);
  const now = Date.now();
  const org = (role: "owner" | "admin" | "member", id = "org_1") => ({ id, slug: id, name: id, role });
  const ada = await signIn(repo, { issuer: ISSUER, subject: "sub_ada", email: "ada@example.com", emailVerified: true, name: "Ada", sid: "sid_ada", org: org("owner"), expiresAt: now + 60_000 }, now);
  const bo = await signIn(repo, { issuer: ISSUER, subject: "sub_bo", email: "bo@example.com", emailVerified: true, name: "Bo", sid: "sid_bo", org: org("member"), expiresAt: now + 60_000 }, now);
  // Bo also belongs to org_2's workspace, through a sign-in there.
  const boElsewhere = await signIn(repo, { issuer: ISSUER, subject: "sub_bo", email: "bo@example.com", emailVerified: true, name: "Bo", sid: "sid_bo2", org: org("member", "org_2"), expiresAt: now + 60_000 }, now);
  if (!ada.ok || !bo.ok || !boElsewhere.ok) throw new Error("sign-in failed");
  const workspaceId = bo.workspaceId;
  const boId = db.users.find((u) => u.email === "bo@example.com")!.id;
  db.agentTokens.push({ id: "tok_bo", workspaceId, name: "ci", capabilities: [], tokenHash: "h", tokenPreview: "p", createdByUserId: boId, createdAt: "" });
  db.agentTokens.push({ id: "tok_bo_other", workspaceId: boElsewhere.workspaceId, name: "ci", capabilities: [], tokenHash: "h2", tokenPreview: "p", createdByUserId: boId, createdAt: "" });
  for (const orgId of ["org_1", "org_2"]) {
    db.admetosSubscriptions.push({ orgId, subscriptionId: `sub_${orgId}`, filter: MEMBER_REMOVED, endpoint: "https://pipes.test/api/auth/admetos/events", sealedSecret: await sealSecret(cfg.secretKey, SECRETS[orgId], secretAad(orgId, `sub_${orgId}`)), createdAt: now });
  }
  const store: InboundStore = {
    sealedSecrets: async (orgId) => db.admetosSubscriptions.filter((r) => r.orgId === orgId),
    apply: (input) => applyMemberEvent(dbMemberRepo(db), input, Date.now())
  };
  const member = (userId: string, wid = workspaceId) => db.memberships.find((m) => m.workspaceId === wid && m.userId === userId) ?? null;
  return { db, store, workspaceId, otherWorkspaceId: boElsewhere.workspaceId, boId, adaId: db.users.find((u) => u.email === "ada@example.com")!.id, boSession: bo.sessionId, boOtherSession: boElsewhere.sessionId, member };
}

let counter = 0;
function envelope(type: string, subject: string, data: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  return JSON.stringify({
    specversion: "1.0",
    id: `evt_${++counter}`,
    source: "adm://accounts",
    type,
    time: new Date().toISOString(),
    subject: `urn:admetos:accounts:person:${subject}`,
    datacontenttype: "application/json",
    orgid: "org_1",
    actortype: "system",
    actorid: "accounts",
    data: { org: "org_1", memberId: `mem_${subject}`, userId: subject, role: "member", by: "usr_owner", ...(type === MEMBER_REMOVED ? { reason: "removed" } : { previousRole: "member" }), ...data },
    ...over
  });
}

const signed = async (body: string, secret = SECRETS.org_1) => signWebhook(secret, body);

describe("Accounts' member events", () => {
  it("a signed removal ends the membership, the sessions opened there and the tokens made there, and is audited", async () => {
    const w = await world();
    const body = envelope(MEMBER_REMOVED, "sub_bo");
    expect(await receiveDelivery(cfg, w.store, body, await signed(body))).toEqual({ status: 204, outcome: "applied" });
    expect(w.member(w.boId)).toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boSession)?.revokedAt).not.toBeNull();
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo")?.revokedAt).toBeTruthy();
    // Org_2's workspace, its session and its token are untouched.
    expect(w.member(w.boId, w.otherWorkspaceId)).not.toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boOtherSession)?.revokedAt).toBeNull();
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo_other")?.revokedAt).toBeUndefined();
    expect(w.db.audits).toEqual([expect.objectContaining({ actorType: "system", actorId: "admetos:accounts", workspaceId: w.workspaceId, action: "member.removed", targetId: w.boId })]);
  });

  it("a replay changes nothing", async () => {
    const w = await world();
    const body = envelope(MEMBER_REMOVED, "sub_bo");
    const signature = await signed(body);
    await receiveDelivery(cfg, w.store, body, signature);
    w.db.memberships.push({ id: "mem_back", workspaceId: w.workspaceId, userId: w.boId, role: "Editor", createdAt: "" });
    expect(await receiveDelivery(cfg, w.store, body, signature)).toEqual({ status: 204, outcome: "duplicate" });
    expect(w.member(w.boId)).not.toBeNull();
    expect(w.db.audits).toHaveLength(1);
  });

  it("answers 401 to a wrong, missing, stale or borrowed signature and changes nothing", async () => {
    const w = await world();
    const body = envelope(MEMBER_REMOVED, "sub_bo");
    expect((await receiveDelivery(cfg, w.store, body, await signed(body, "whsec_wrong"))).status).toBe(401);
    expect((await receiveDelivery(cfg, w.store, body, null)).status).toBe(401);
    expect((await receiveDelivery(cfg, w.store, body, await signWebhook(SECRETS.org_1, body, Math.floor(Date.now() / 1000) - 301))).status).toBe(401);
    expect((await receiveDelivery(cfg, w.store, envelope(MEMBER_REMOVED, "sub_ada"), await signed(body))).status).toBe(401);
    expect(w.member(w.boId)).not.toBeNull();
    expect(w.db.admetosInboundEvents).toHaveLength(0);
  });

  it("leaves everything alone for another org's event", async () => {
    const w = await world();
    // Org_2's event signed with org_1's secret: refused.
    const foreign = envelope(MEMBER_REMOVED, "sub_ada", { org: "org_2" }, { orgid: "org_2" });
    expect((await receiveDelivery(cfg, w.store, foreign, await signed(foreign))).status).toBe(401);
    // Signed for org_1 but the payload names org_2: acknowledged, ignored.
    const mismatch = envelope(MEMBER_REMOVED, "sub_bo", { org: "org_2" });
    expect(await receiveDelivery(cfg, w.store, mismatch, await signed(mismatch))).toEqual({ status: 204, outcome: "ignored" });
    // A real org_2 removal of Ada, who is not in org_2's workspace: nothing in org_1 moves.
    expect(await receiveDelivery(cfg, w.store, foreign, await signed(foreign, SECRETS.org_2))).toEqual({ status: 204, outcome: "no_member" });
    expect(w.member(w.adaId)).not.toBeNull();
    expect(w.member(w.boId)).not.toBeNull();
    expect(w.db.admetosSessions.every((s) => s.revokedAt === null)).toBe(true);
  });

  it("follows a role change on an existing membership and never makes one", async () => {
    const w = await world();
    // Cy has an Admetos identity and an account, but no membership in org_1's workspace.
    w.db.users.push({ id: "usr_cy", externalId: "admetos|sub_cy", email: "cy@example.com", name: "Cy", createdAt: "" });
    w.db.admetosIdentities.push({ issuer: ISSUER, subject: "sub_cy", externalId: "admetos|sub_cy", createdAt: 0 });
    const cy = envelope(MEMBER_ROLE_CHANGED, "sub_cy", { role: "owner" });
    expect(await receiveDelivery(cfg, w.store, cy, await signed(cy))).toEqual({ status: 204, outcome: "no_member" });
    expect(w.member("usr_cy")).toBeNull();
    const stranger = envelope(MEMBER_ROLE_CHANGED, "sub_nobody", { role: "admin" });
    expect(await receiveDelivery(cfg, w.store, stranger, await signed(stranger))).toEqual({ status: 204, outcome: "no_member" });
    expect(w.db.memberships).toHaveLength(3);

    const bo = envelope(MEMBER_ROLE_CHANGED, "sub_bo", { role: "admin" });
    expect(await receiveDelivery(cfg, w.store, bo, await signed(bo))).toEqual({ status: 204, outcome: "applied" });
    expect(w.member(w.boId)?.role).toBe("Admin");
    expect(w.member(w.boId, w.otherWorkspaceId)?.role).toBe("Editor");
    expect(w.db.audits).toEqual([expect.objectContaining({ action: "member.role_changed", targetId: w.boId })]);
  });

  it("refuses a removed owner's agent tokens until someone holds the Owner role again", async () => {
    const w = await world();
    const repos = {
      memberships: { list: async (wid: string) => w.db.memberships.filter((m) => m.workspaceId === wid).map((m) => ({ userId: m.userId, role: m.role })) },
      entitlements: { getPlan: async () => "Free" as const }
    } as never;
    const workspace = { id: w.workspaceId, ownerId: w.adaId };
    const agent = { agent: { id: "agt_ci000001", name: "CI" }, canWrite: true, capabilities: [] };
    expect((await admetosAgentWorkspaceContext(repos, workspace, agent)).userId).toBe(w.adaId);

    const removed = envelope(MEMBER_REMOVED, "sub_ada", { role: "owner" });
    expect(await receiveDelivery(cfg, w.store, removed, await signed(removed))).toEqual({ status: 204, outcome: "applied" });
    expect(w.member(w.adaId)).toBeNull();
    // The workspace still names Ada as its owner, but nobody acts for her there any more.
    expect(w.db.workspaces.find((x) => x.id === w.workspaceId)?.ownerId).toBe(w.adaId);
    const refused = await admetosAgentWorkspaceContext(repos, workspace, agent).catch((e: unknown) => e);
    expect(refused).toMatchObject({ code: "PERMISSION_DENIED", status: 403 });

    // An admin promoted to owner in Admetos becomes who agent tokens act as.
    const promoted = envelope(MEMBER_ROLE_CHANGED, "sub_bo", { role: "owner" });
    expect(await receiveDelivery(cfg, w.store, promoted, await signed(promoted))).toEqual({ status: 204, outcome: "applied" });
    expect((await admetosAgentWorkspaceContext(repos, workspace, agent)).userId).toBe(w.boId);
  });

  it("acts for the recorded owner only while they hold the Owner role there", () => {
    expect(actingOwner("usr_a", [{ userId: "usr_a", role: "Owner" }, { userId: "usr_b", role: "Owner" }])).toBe("usr_a");
    expect(actingOwner("usr_a", [{ userId: "usr_a", role: "Admin" }, { userId: "usr_b", role: "Editor" }])).toBeNull();
    expect(actingOwner("usr_a", [{ userId: "usr_b", role: "Editor" }, { userId: "usr_c", role: "Owner" }])).toBe("usr_c");
    expect(actingOwner("usr_a", [])).toBeNull();
  });

  it("keeps a removed owner's workspace open to its other members and closed to the owner", async () => {
    const w = await world();
    const removed = envelope(MEMBER_REMOVED, "sub_ada", { role: "owner" });
    await receiveDelivery(cfg, w.store, removed, await signed(removed));
    mockStore.writeDb(w.db);
    const repos = createMockRepositories();

    const bo = await repos.users.provision({ externalId: "admetos|sub_bo", email: "bo@example.com", name: "Bo", workspaceId: w.workspaceId });
    expect(bo).toMatchObject({ userId: w.boId, workspaceId: w.workspaceId, role: "Editor" });
    const systemId = await repos.systems.create({ workspaceId: w.workspaceId, userId: w.boId, name: "Intake", description: "" });
    expect((await repos.systems.list(w.workspaceId)).map((s) => s.id)).toContain(systemId);

    // Ada still has an account, but signing in does not put her back in the workspace she owned.
    const ada = await repos.users.provision({ externalId: "admetos|sub_ada", email: "ada@example.com", name: "Ada", workspaceId: w.workspaceId });
    expect(ada.userId).toBe(w.adaId);
    expect(ada.workspaceId).not.toBe(w.workspaceId);
  });

  it("refuses a Pipes protocol token once the person who made it is no longer a member", async () => {
    const w = await world();
    w.db.agentTokens.push({ id: "tok_ada", workspaceId: w.workspaceId, name: "ci", capabilities: ["systems:read"], tokenHash: hashAgentToken("ptk_ada_secret"), tokenPreview: "p", createdByUserId: w.adaId, createdAt: "" });
    mockStore.writeDb(w.db);
    const call = () => getProtocolContext(new Request("https://pipes.test/api/protocol/systems", { headers: { authorization: "Bearer ptk_ada_secret" } }));
    expect((await call()).ctx).toMatchObject({ userId: w.adaId, workspaceId: w.workspaceId });

    // Removed without the token being revoked (it predates the event, say): it still stops working.
    const db = mockStore.readDb();
    db.memberships = db.memberships.filter((m) => !(m.workspaceId === w.workspaceId && m.userId === w.adaId));
    mockStore.writeDb(db);
    expect(await call().catch((e: unknown) => e)).toMatchObject({ code: "AUTH_INVALID", status: 401 });
  });

  const erasure = (subject: string, data: Record<string, unknown> = {}, over: Record<string, unknown> = {}) =>
    envelope(PERSON_ERASED, subject, { memberId: undefined, role: undefined, previousRole: undefined, ...data }, over);

  it("a signed erasure ends the membership and the person's data in that org, and the account once no org holds them", async () => {
    const w = await world();
    (w.db as unknown as { feedback: unknown[] }).feedback = [
      { id: "fb_bo", workspaceId: w.workspaceId, createdBy: w.boId, actorType: "user", actorId: w.boId, category: "bug", severity: "low", summary: "s", details: "d", page: "/", userEmail: "bo@example.com", status: "new", createdAt: "", updatedAt: "" },
      { id: "fb_bo_other", workspaceId: w.otherWorkspaceId, createdBy: w.boId, actorType: "user", actorId: w.boId, category: "bug", severity: "low", summary: "s", details: "d", page: "/", userEmail: "bo@example.com", status: "new", createdAt: "", updatedAt: "" }
    ];
    (w.db as unknown as { invites: unknown[] }).invites = [{ id: "inv_bo", workspaceId: w.workspaceId, email: "Bo@example.com", role: "Editor", token: "t", status: "pending", createdAt: "", expiresAt: "" }];
    const body = erasure("sub_bo");
    expect(await receiveDelivery(cfg, w.store, body, await signed(body))).toEqual({ status: 204, outcome: "applied" });
    expect(w.member(w.boId)).toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boSession)?.revokedAt).not.toBeNull();
    expect(w.db.feedback.find((f) => f.id === "fb_bo")?.userEmail).toBeUndefined();
    expect(w.db.feedback.find((f) => f.id === "fb_bo_other")?.userEmail).toBe("bo@example.com");
    expect(w.db.invites[0].status).toBe("canceled");
    // Still in org_2's workspace: the account, that membership and its session stay.
    const bo = () => w.db.users.find((u) => u.id === w.boId)!;
    expect(bo()).toMatchObject({ name: "Bo", email: "bo@example.com" });
    expect(w.member(w.boId, w.otherWorkspaceId)).not.toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boOtherSession)?.revokedAt).toBeNull();
    expect(w.db.audits.map((a) => a.action)).toEqual(["member.removed", "person.erased"]);

    // Org_2's erasure arrives: now nothing holds them, and the account is erased.
    const other = erasure("sub_bo", { org: "org_2" }, { orgid: "org_2" });
    expect(await receiveDelivery(cfg, w.store, other, await signed(other, SECRETS.org_2))).toEqual({ status: 204, outcome: "applied" });
    expect(bo()).toMatchObject({ name: "Former member", email: "" });
    expect(w.db.admetosSessions.filter((s) => s.subject === "sub_bo").every((s) => s.revokedAt !== null && s.email === "" && s.name === "Former member")).toBe(true);
    expect(w.db.agentTokens.filter((t) => t.createdByUserId === w.boId).every((t) => t.revokedAt)).toBe(true);
    // Ada is untouched.
    expect(w.db.users.find((u) => u.id === w.adaId)).toMatchObject({ name: "Ada", email: "ada@example.com" });
    expect(w.member(w.adaId)).not.toBeNull();
  });

  it("an erasure replayed changes nothing", async () => {
    const w = await world();
    const body = erasure("sub_bo");
    const signature = await signed(body);
    await receiveDelivery(cfg, w.store, body, signature);
    w.db.memberships.push({ id: "mem_back", workspaceId: w.workspaceId, userId: w.boId, role: "Editor", createdAt: "" });
    expect(await receiveDelivery(cfg, w.store, body, signature)).toEqual({ status: 204, outcome: "duplicate" });
    expect(w.member(w.boId)).not.toBeNull();
    expect(w.db.audits).toHaveLength(2);
  });

  it("another org's erasure touches nothing in this org", async () => {
    const w = await world();
    // Ada is in no workspace of org_2's: nothing of hers moves.
    const foreign = erasure("sub_ada", { org: "org_2" }, { orgid: "org_2" });
    expect((await receiveDelivery(cfg, w.store, foreign, await signed(foreign))).status).toBe(401);
    expect(await receiveDelivery(cfg, w.store, foreign, await signed(foreign, SECRETS.org_2))).toEqual({ status: 204, outcome: "no_member" });
    expect(w.member(w.adaId)).not.toBeNull();
    expect(w.db.users.find((u) => u.id === w.adaId)).toMatchObject({ name: "Ada", email: "ada@example.com" });
    expect(w.db.admetosSessions.every((s) => s.revokedAt === null)).toBe(true);
    // Bo erased in org_2 keeps org_1.
    const bo = erasure("sub_bo", { org: "org_2" }, { orgid: "org_2" });
    await receiveDelivery(cfg, w.store, bo, await signed(bo, SECRETS.org_2));
    expect(w.member(w.boId)).not.toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boSession)?.revokedAt).toBeNull();
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo")?.revokedAt).toBeUndefined();
  });

  it("an erasure before member.removed still ends access, and the removal after it does nothing", async () => {
    const w = await world();
    const erased = erasure("sub_bo");
    await receiveDelivery(cfg, w.store, erased, await signed(erased));
    expect(w.member(w.boId)).toBeNull();
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo")?.revokedAt).toBeTruthy();
    const removed = envelope(MEMBER_REMOVED, "sub_bo");
    expect(await receiveDelivery(cfg, w.store, removed, await signed(removed))).toEqual({ status: 204, outcome: "no_member" });
  });

  it("acts only on Accounts events whose payload and subject agree with the envelope", () => {
    const read = (b: string) => memberChange(parseEnvelope(b)!);
    expect(read(envelope(MEMBER_REMOVED, "sub_bo", { reason: "left" }))).toEqual({ kind: "removed", subject: "sub_bo", role: "member", reason: "left" });
    expect(read(envelope(MEMBER_REMOVED, "sub_bo", {}, { source: "adm://govern" }))).toBeNull();
    expect(read(envelope(MEMBER_REMOVED, "sub_bo", {}, { subject: "urn:admetos:accounts:person:sub_ada" }))).toBeNull();
    expect(read(envelope(MEMBER_ROLE_CHANGED, "sub_bo", { role: "agent" }))).toBeNull();
    expect(read(erasure("sub_bo"))).toEqual({ kind: "erased", subject: "sub_bo" });
    expect(read(erasure("sub_bo", { org: "org_2" }))).toBeNull();
  });

  it("is off, and the route answers 404, without the sealing key", async () => {
    const { ADMETOS_WEBHOOK_SECRET_KEY: _unused, ...rest } = ENV;
    expect(admetosConsumerConfig(rest)).toBeNull();
    expect(admetosConsumerConfig({ ...ENV, ADMETOS_WEBHOOK_SECRET_KEY: Buffer.from("short").toString("base64") })).toBeNull();
    vi.stubEnv("ADMETOS_WEBHOOK_SECRET_KEY", "");
    const { POST } = await import("@/app/api/auth/admetos/events/route");
    const res = await POST(new Request("https://pipes.test/api/auth/admetos/events", { method: "POST", body: "{}" }));
    expect(res.status).toBe(404);
  });

  it("answers through the route over the mock database, and 401 to a bad signature", async () => {
    for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
    vi.stubEnv("PIPES_USE_MOCKS", "true");
    const { mockAdmetosStore } = await import("@/lib/admetos/store");
    const { POST } = await import("@/app/api/auth/admetos/events/route");
    const tag = Math.random().toString(36).slice(2);
    const orgId = `org_${tag}`;
    const store = mockAdmetosStore();
    const out = await store.signIn({ issuer: ISSUER, subject: `sub_${tag}`, email: `${tag}@example.com`, emailVerified: true, name: "Dee", sid: null, org: { id: orgId, slug: "acme", name: "Acme", role: "member" }, expiresAt: Date.now() + 60_000 });
    if (!out.ok) throw new Error(out.reason);
    await store.saveSubscription({ orgId, subscriptionId: `sub_${tag}`, filter: MEMBER_REMOVED, endpoint: "https://pipes.test/api/auth/admetos/events", sealedSecret: await sealSecret(cfg.secretKey, "whsec_route", secretAad(orgId, `sub_${tag}`)) });
    const body = envelope(MEMBER_REMOVED, `sub_${tag}`, { org: orgId }, { orgid: orgId });
    const post = (signature: string) => POST(new Request("https://pipes.test/api/auth/admetos/events", { method: "POST", body, headers: { "admetos-signature": signature } }));
    expect((await post(await signWebhook("whsec_wrong", body))).status).toBe(401);
    expect(await store.session(out.sessionId)).not.toBeNull();
    expect((await post(await signWebhook("whsec_route", body))).status).toBe(204);
    expect(await store.session(out.sessionId)).toBeNull();
  });

  it("declares exactly the types it consumes, at this app's route, with the scope to subscribe", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/admetos-app.json"), "utf8"));
    expect(manifest.events.subscribes.map((s: { filter: string }) => s.filter)).toEqual([...CONSUMED_EVENT_TYPES]);
    for (const s of manifest.events.subscribes) expect(new URL(s.endpoint).pathname).toBe("/api/auth/admetos/events");
    expect(manifest.auth.scopes).toContain("events:subscribe");
  });
});
