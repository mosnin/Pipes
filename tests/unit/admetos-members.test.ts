// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ACCOUNT_ERASED, MEMBERSHIP_STALE, applyMemberEvent, signIn } from "@/lib/admetos/core";
import { membershipChangeApplies } from "@/lib/admetos/membership";
import {
  AGENT_REVOKED,
  CONSUMED_EVENT_TYPES,
  GOVERN_AGENT_DELETED,
  GOVERN_AGENT_STATUS_CHANGED,
  INSTALLATION_REMOVED,
  MEMBER_REMOVED,
  MEMBER_ROLE_CHANGED,
  ORGANIZATION_DELETED,
  PERSON_ERASED,
  admetosConsumerConfig,
  lifecycleChange,
  memberChange,
  parseEnvelope,
  receiveDelivery,
  sealSecret,
  secretAad,
  signWebhook,
  type InboundStore
} from "@/lib/admetos/inbound";
import { agentWorkspaceIn, dbMemberRepo, dbRepo } from "@/lib/admetos/store";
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
    const account = { externalId: "admetos|sub_ada", email: "ada@example.com", name: "Ada" };
    // A stale org assertion cannot silently reopen a different workspace.
    await expect(repos.users.provision({ ...account, workspaceId: w.workspaceId })).rejects.toThrow("No workspace membership");
    const ada = await repos.users.provision(account);
    expect(ada.userId).toBe(w.adaId);
    expect(ada.workspaceId).not.toBe(w.workspaceId);
  });

  it("refuses a Pipes protocol token once the person who made it is no longer a member", async () => {
    const w = await world();
    w.db.agentTokens.push({ id: "tok_ada", workspaceId: w.workspaceId, name: "ci", capabilities: ["systems:read"], tokenHash: hashAgentToken("ptk_ada_secret"), tokenPreview: "p", createdByUserId: w.adaId, createdAt: new Date().toISOString() });
    // Pipes protocol tokens work on the Pro plan and above.
    w.db.planState = [...w.db.planState.filter((p) => p.workspaceId !== w.workspaceId), { workspaceId: w.workspaceId, plan: "Pro", status: "active", updatedAt: "" }];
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
    // Still in org_2's workspace: the account and that membership wait for org_2's event. Their
    // Admetos account is gone, so the session there ends now and they are refused at sign-in.
    const bo = () => w.db.users.find((u) => u.id === w.boId)!;
    expect(bo()).toMatchObject({ name: "Bo", email: "bo@example.com" });
    expect(w.member(w.boId, w.otherWorkspaceId)).not.toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boOtherSession)?.revokedAt).not.toBeNull();
    expect(w.db.admetosIdentities.find((i) => i.subject === "sub_bo")?.erasedAt).toEqual(expect.any(Number));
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

  it("another org's erasure leaves this org's membership and records, and ends only the person's sessions", async () => {
    const w = await world();
    // Ada is in no workspace of org_2's: her membership and account here wait for org_1's event.
    const foreign = erasure("sub_ada", { org: "org_2" }, { orgid: "org_2" });
    expect((await receiveDelivery(cfg, w.store, foreign, await signed(foreign))).status).toBe(401);
    expect(await receiveDelivery(cfg, w.store, foreign, await signed(foreign, SECRETS.org_2))).toEqual({ status: 204, outcome: "applied" });
    expect(w.member(w.adaId)).not.toBeNull();
    expect(w.db.users.find((u) => u.id === w.adaId)).toMatchObject({ name: "Ada", email: "ada@example.com" });
    expect(w.db.admetosSessions.filter((s) => s.revokedAt !== null).map((s) => s.subject)).toEqual(["sub_ada"]);
    // Bo erased in org_2 keeps org_1's membership and token until org_1's event.
    const bo = erasure("sub_bo", { org: "org_2" }, { orgid: "org_2" });
    await receiveDelivery(cfg, w.store, bo, await signed(bo, SECRETS.org_2));
    expect(w.member(w.boId)).not.toBeNull();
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

  it("refuses an erased person at sign-in: no membership comes back and no session holds their name or email", async () => {
    const w = await world();
    w.db.systems = [{ id: "sys_1", workspaceId: w.workspaceId } as never, { id: "sys_2", workspaceId: w.otherWorkspaceId } as never];
    w.db.presence = [
      { id: "pr_1", systemId: "sys_1", userId: w.boId, name: "Bo", updatedAt: "" },
      { id: "pr_2", systemId: "sys_2", userId: w.boId, name: "Bo", updatedAt: "" },
      { id: "pr_3", systemId: "sys_1", userId: w.adaId, name: "Ada", updatedAt: "" }
    ];
    const body = erasure("sub_bo");
    await receiveDelivery(cfg, w.store, body, await signed(body));
    // Their presence on this org's systems goes; the other org's waits for its own event.
    expect(w.db.presence.map((p) => p.id)).toEqual(["pr_2", "pr_3"]);
    const sessions = w.db.admetosSessions.length;
    const again = await signIn(dbRepo(w.db), { issuer: ISSUER, subject: "sub_bo", email: "bo@example.com", emailVerified: true, name: "Bo", sid: "sid_again", org: { id: "org_1", slug: "org_1", name: "org_1", role: "member" }, expiresAt: Date.now() + 60_000 }, Date.now());
    expect(again).toEqual({ ok: false, reason: ACCOUNT_ERASED });
    expect(w.member(w.boId)).toBeNull();
    expect(w.db.admetosSessions).toHaveLength(sessions);

    // Fully erased, still refused, and the row keeps reading Former member.
    const other = erasure("sub_bo", { org: "org_2" }, { orgid: "org_2" });
    await receiveDelivery(cfg, w.store, other, await signed(other, SECRETS.org_2));
    expect(await signIn(dbRepo(w.db), { issuer: ISSUER, subject: "sub_bo", email: "bo@example.com", emailVerified: true, name: "Bo", sid: null, org: { id: "org_2", slug: "org_2", name: "org_2", role: "member" }, expiresAt: Date.now() + 60_000 }, Date.now())).toEqual({ ok: false, reason: ACCOUNT_ERASED });
    expect(w.db.users.find((u) => u.id === w.boId)).toMatchObject({ name: "Former member", email: "" });
    expect(w.db.presence.map((p) => p.id)).toEqual(["pr_3"]);
    expect(w.db.admetosSessions.filter((s) => s.subject === "sub_bo").every((s) => s.email === "" && s.name === "Former member")).toBe(true);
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

/** An Accounts or Govern lifecycle event about the org itself or one of its agents. */
function lifecycle(type: string, data: Record<string, unknown> = {}, over: Record<string, unknown> = {}) {
  const govern = type.startsWith("com.admetos.govern.");
  return JSON.stringify({
    specversion: "1.0",
    id: `evt_${++counter}`,
    source: govern ? "adm://govern" : "adm://accounts",
    type,
    time: new Date().toISOString(),
    datacontenttype: "application/json",
    orgid: "org_1",
    actortype: "system",
    actorid: govern ? "govern" : "accounts",
    data: govern ? data : { org: "org_1", by: "usr_owner", ...data },
    ...over
  });
}

const AGENT = "agt_planner001";

describe("the org's end", () => {
  it("Pipes removed from the org ends the workspace's Admetos sessions and refuses its agents, and keeps the members", async () => {
    const w = await world();
    const body = lifecycle(INSTALLATION_REMOVED, { appId: "pipes", installationId: "ins_1" });
    expect(await receiveDelivery(cfg, w.store, body, await signed(body))).toEqual({ status: 204, outcome: "applied" });
    expect(w.db.workspaces.find((x) => x.id === w.workspaceId)?.admetosEndedAt).toEqual(expect.any(Number));
    expect(w.db.admetosSessions.filter((s) => s.workspaceId === w.workspaceId).every((s) => s.revokedAt !== null)).toBe(true);
    expect(w.db.admetosSessions.find((s) => s.id === w.boOtherSession)?.revokedAt).toBeNull();
    expect(w.member(w.adaId)).not.toBeNull();
    expect(w.member(w.boId)).not.toBeNull();
    // Pipes' own protocol tokens of members who stay are Pipes' own.
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo")?.revokedAt).toBeUndefined();
    expect(agentWorkspaceIn(w.db, "org_1", AGENT)).toEqual({ ok: false, reason: "ended" });
    expect(agentWorkspaceIn(w.db, "org_2", AGENT)).toMatchObject({ ok: true });
    expect(w.db.audits).toEqual([expect.objectContaining({ action: "installation.removed", targetType: "workspace", targetId: w.workspaceId })]);

    // The same news again, under a new id: nothing more.
    const again = lifecycle(INSTALLATION_REMOVED, { appId: "pipes", installationId: "ins_1" });
    expect(await receiveDelivery(cfg, w.store, again, await signed(again))).toEqual({ status: 204, outcome: "no_member" });
    expect(w.db.audits).toHaveLength(1);

    // Someone signs in through the org again: Pipes is in use there again.
    const back = await signIn(dbRepo(w.db), { issuer: ISSUER, subject: "sub_ada", email: "ada@example.com", emailVerified: true, name: "Ada", sid: null, org: { id: "org_1", slug: "org_1", name: "org_1", role: "owner" }, expiresAt: Date.now() + 60_000 }, Date.now());
    expect(back.ok).toBe(true);
    expect(agentWorkspaceIn(w.db, "org_1", AGENT)).toMatchObject({ ok: true, workspace: { id: w.workspaceId } });
  });

  it("another app's uninstall, or one from anyone but Accounts, changes nothing", async () => {
    const w = await world();
    for (const body of [
      lifecycle(INSTALLATION_REMOVED, { appId: "operate", installationId: "ins_9" }),
      lifecycle(INSTALLATION_REMOVED, { appId: "pipes", installationId: "ins_1" }, { source: "adm://govern" }),
      lifecycle(ORGANIZATION_DELETED, { org: "org_2" })
    ]) {
      expect(await receiveDelivery(cfg, w.store, body, await signed(body))).toEqual({ status: 204, outcome: "ignored" });
    }
    expect(w.db.workspaces.find((x) => x.id === w.workspaceId)?.admetosEndedAt).toBeUndefined();
    expect(w.db.admetosSessions.every((s) => s.revokedAt === null)).toBe(true);
  });

  it("a deleted org ends every membership of its workspace with the tokens made there, and keeps the records", async () => {
    const w = await world();
    w.db.systems = [{ id: "sys_1", workspaceId: w.workspaceId } as never];
    const body = lifecycle(ORGANIZATION_DELETED);
    expect(await receiveDelivery(cfg, w.store, body, await signed(body))).toEqual({ status: 204, outcome: "applied" });
    expect(w.db.memberships.filter((m) => m.workspaceId === w.workspaceId)).toEqual([]);
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo")?.revokedAt).toBeTruthy();
    expect(w.db.admetosSessions.filter((s) => s.workspaceId === w.workspaceId).every((s) => s.revokedAt !== null)).toBe(true);
    expect(agentWorkspaceIn(w.db, "org_1", AGENT)).toEqual({ ok: false, reason: "ended" });
    // Org_2's workspace, Bo's membership, session and token there are untouched.
    expect(w.member(w.boId, w.otherWorkspaceId)).not.toBeNull();
    expect(w.db.admetosSessions.find((s) => s.id === w.boOtherSession)?.revokedAt).toBeNull();
    expect(w.db.agentTokens.find((t) => t.id === "tok_bo_other")?.revokedAt).toBeUndefined();
    expect(w.db.systems.map((x) => x.id)).toEqual(["sys_1"]);
    expect(w.db.audits).toEqual([expect.objectContaining({ action: "organization.deleted", metadata: expect.stringContaining('"members":2') })]);
  });
});

describe("agents Admetos stopped", () => {
  const stopped = (db: DbShape) => agentWorkspaceIn(db, "org_1", AGENT);

  it("agent.revoked refuses the agent's tokens for that org for good", async () => {
    const w = await world();
    const body = lifecycle(AGENT_REVOKED, { agentId: AGENT });
    expect(await receiveDelivery(cfg, w.store, body, await signed(body))).toEqual({ status: 204, outcome: "applied" });
    expect(stopped(w.db)).toEqual({ ok: false, reason: "agent_blocked" });
    expect(agentWorkspaceIn(w.db, "org_1", "agt_someoneelse")).toMatchObject({ ok: true });
    expect(agentWorkspaceIn(w.db, "org_2", AGENT)).toMatchObject({ ok: true });
    const active = lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: AGENT, status: "active" });
    expect(await receiveDelivery(cfg, w.store, active, await signed(active))).toEqual({ status: 204, outcome: "no_member" });
    expect(stopped(w.db)).toEqual({ ok: false, reason: "agent_blocked" });
    expect(w.db.audits).toEqual([expect.objectContaining({ action: "agent.blocked", targetType: "agent", targetId: AGENT })]);
  });

  it("Govern stopping an agent refuses it until Govern says active again, in the order Govern said it; deleting it is for good", async () => {
    const w = await world();
    const at = (ms: number) => new Date(ms).toISOString();
    const t0 = Date.now();
    const suspended = lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: AGENT, status: "suspended" }, { time: at(t0) });
    await receiveDelivery(cfg, w.store, suspended, await signed(suspended));
    expect(stopped(w.db)).toEqual({ ok: false, reason: "agent_blocked" });
    // An "active" older than the suspension arrives late: it does not lift it.
    const stale = lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: AGENT, status: "active" }, { time: at(t0 - 1000) });
    expect(await receiveDelivery(cfg, w.store, stale, await signed(stale))).toEqual({ status: 204, outcome: "no_member" });
    expect(stopped(w.db)).toEqual({ ok: false, reason: "agent_blocked" });
    const active = lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: AGENT, status: "active" }, { time: at(t0 + 1000) });
    expect(await receiveDelivery(cfg, w.store, active, await signed(active))).toEqual({ status: 204, outcome: "applied" });
    expect(stopped(w.db)).toMatchObject({ ok: true });

    // Named by the subject alone, deleted: refused, and a later active changes nothing.
    const deleted = lifecycle(GOVERN_AGENT_DELETED, {}, { subject: AGENT, time: at(t0 + 2000) });
    await receiveDelivery(cfg, w.store, deleted, await signed(deleted));
    const later = lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: AGENT, status: "active" }, { time: at(t0 + 3000) });
    await receiveDelivery(cfg, w.store, later, await signed(later));
    expect(stopped(w.db)).toEqual({ ok: false, reason: "agent_blocked" });
    expect(w.db.admetosAgentBlocks).toEqual([expect.objectContaining({ reason: "govern_deleted" })]);
  });

  it("reads lifecycle events only from their own source, for Pipes, about an agt_ id", () => {
    const read = (b: string) => lifecycleChange(parseEnvelope(b)!);
    expect(read(lifecycle(ORGANIZATION_DELETED))).toEqual({ kind: "org_ended", reason: "organization_deleted" });
    expect(read(lifecycle(INSTALLATION_REMOVED, { appId: "pipes" }))).toEqual({ kind: "org_ended", reason: "installation_removed" });
    expect(read(lifecycle(INSTALLATION_REMOVED, { appId: "symbolic" }))).toBeNull();
    expect(read(lifecycle(AGENT_REVOKED, { agentId: AGENT }))).toMatchObject({ kind: "agent_stopped", agentId: AGENT, block: "revoked" });
    expect(read(lifecycle(AGENT_REVOKED, { agentId: "did:key:z6Mk" }))).toBeNull();
    expect(read(lifecycle(AGENT_REVOKED, { agentId: AGENT }, { source: "adm://govern" }))).toBeNull();
    expect(read(lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: AGENT, status: "paused" }, { source: "adm://govern/eu-1" }))).toMatchObject({ kind: "agent_stopped", block: "govern_status" });
    expect(read(lifecycle(GOVERN_AGENT_STATUS_CHANGED, { agentId: "did:web:agent.example", status: "paused" }))).toBeNull();
    expect(read(lifecycle(GOVERN_AGENT_DELETED, { agentId: AGENT }, { source: "adm://accounts" }))).toBeNull();
    expect(read(lifecycle(GOVERN_AGENT_DELETED, { agentId: AGENT }))).toMatchObject({ kind: "agent_stopped", block: "govern_deleted" });
  });
});

/**
 * Accounts' membership version (src/lib/admetos/membership.ts): events arrive
 * in any order and more than once, and a token can be minted before a change
 * Pipes already applied. Revert `membershipChangeApplies` to `return true` and
 * every case here but the erasure fails.
 */
describe("membership versions", () => {
  const at = (v?: number) => (v === undefined ? {} : { membershipVersion: v });
  const signInAt = (db: DbShape, subject: string, email: string, version?: number) =>
    signIn(dbRepo(db), { issuer: ISSUER, subject, email, emailVerified: true, name: null, sid: null, org: { id: "org_1", slug: "org_1", name: "org_1", role: "member", ...at(version) }, expiresAt: Date.now() + 60_000 }, Date.now());
  const deliver = async (w: Awaited<ReturnType<typeof world>>, body: string) => (await receiveDelivery(cfg, w.store, body, await signed(body))).outcome;
  const markOf = (db: DbShape, subject: string) => db.admetosMembershipMarks?.find((m) => m.issuer === ISSUER && m.orgId === "org_1" && m.subject === subject)?.version;

  it("role changes delivered out of order leave the newer role", async () => {
    const w = await world();
    const role = (r: string, v?: number) => envelope(MEMBER_ROLE_CHANGED, "sub_bo", { role: r, ...at(v) });
    expect(await deliver(w, role("admin", 3))).toBe("applied");
    expect(await deliver(w, role("member", 2))).toBe("ignored");
    expect(await deliver(w, role("admin", 3))).not.toBe("ignored");
    expect(await deliver(w, role("member", 2))).toBe("ignored");
    expect(await deliver(w, role("member"))).toBe("ignored");
    expect(w.member(w.boId)?.role).toBe("Admin");
    expect(markOf(w.db, "sub_bo")).toBe(3);
  });

  it("a token minted before a removal cannot sign back in; a newer one can", async () => {
    const w = await world();
    expect(await deliver(w, envelope(MEMBER_REMOVED, "sub_bo", at(5)))).toBe("applied");
    expect(w.member(w.boId)).toBeNull();
    const sessions = w.db.admetosSessions.length;
    expect(await signInAt(w.db, "sub_bo", "bo@example.com", 4)).toEqual({ ok: false, reason: MEMBERSHIP_STALE });
    expect(await signInAt(w.db, "sub_bo", "bo@example.com")).toEqual({ ok: false, reason: MEMBERSHIP_STALE });
    expect(w.member(w.boId)).toBeNull();
    expect(w.db.admetosSessions).toHaveLength(sessions);
    expect((await signInAt(w.db, "sub_bo", "bo@example.com", 6)).ok).toBe(true);
    expect(w.member(w.boId)?.role).toBe("Editor");
    expect(markOf(w.db, "sub_bo")).toBe(6);
  });

  it("a removal that arrives before the person exists here outranks an older token", async () => {
    const w = await world();
    expect(await deliver(w, envelope(MEMBER_REMOVED, "sub_cy", at(5)))).toBe("no_member");
    expect(markOf(w.db, "sub_cy")).toBe(5);
    const identities = w.db.admetosIdentities.length;
    expect(await signInAt(w.db, "sub_cy", "cy@example.com", 4)).toEqual({ ok: false, reason: MEMBERSHIP_STALE });
    expect(w.db.admetosIdentities).toHaveLength(identities);
    expect((await signInAt(w.db, "sub_cy", "cy@example.com", 5)).ok).toBe(true);
  });

  it("an erasure applies whatever its version", async () => {
    const w = await world();
    expect(await deliver(w, envelope(MEMBER_REMOVED, "sub_bo", at(5)))).toBe("applied");
    const body = envelope(PERSON_ERASED, "sub_bo", { memberId: undefined, role: undefined, previousRole: undefined, ...at(3) });
    expect(await deliver(w, body)).toBe("applied");
    expect(w.db.admetosIdentities.find((i) => i.subject === "sub_bo")?.erasedAt).toBeDefined();
    expect(markOf(w.db, "sub_bo")).toBe(5);
  });

  it("reads the version off events and the org claim, and a malformed one as absent", () => {
    const read = (data: Record<string, unknown>) => memberChange(parseEnvelope(envelope(MEMBER_ROLE_CHANGED, "sub_bo", { role: "admin", ...data }))!);
    expect(read({ membershipVersion: 7 })).toEqual({ kind: "role_changed", subject: "sub_bo", role: "admin", membershipVersion: 7 });
    for (const bad of [0, -1, 1.5, "7", Number.MAX_SAFE_INTEGER + 1]) {
      expect(read({ membershipVersion: bad })).toEqual({ kind: "role_changed", subject: "sub_bo", role: "admin" });
    }
    expect(membershipChangeApplies(undefined, undefined)).toBe(true);
    expect(membershipChangeApplies(5, undefined)).toBe(false);
    expect(membershipChangeApplies(5, 4)).toBe(false);
    expect(membershipChangeApplies(5, 5)).toBe(true);
  });
});
