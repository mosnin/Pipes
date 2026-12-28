// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { importBundled } from "./stubs/bundle-contracts";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JWTPayload } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { admetosConfig, gatewayBase, ADMETOS_BACKCHANNEL_PATH, ADMETOS_CALLBACK_PATH, isAdmetosEnabled } from "@/lib/admetos/config";
import { openFlow, openSessionCookie, seal } from "@/lib/admetos/cookies";
import { ACCOUNT_LINKED_ELSEWHERE, activeSession, admetosExternalId, applyMemberEvent, consumeLogoutToken, endSession, revoke, signIn } from "@/lib/admetos/core";
import { backchannelLogout, completeSignIn, currentSession, safeRelativePath, startSignIn } from "@/lib/admetos/flow";
import type { Discovery } from "@/lib/admetos/oidc";
import { admetosSessionDeps } from "@/lib/admetos/server";
import { agentWorkspaceIn, personWorkspaceIn, dbMemberRepo, dbRepo, type AdmetosStore } from "@/lib/admetos/store";
import type { DbShape } from "@/lib/convex/store";

const ISSUER = "https://accounts.test";
const CLIENT_ID = "pipes-web";
const AUDIENCE = "urn:admetos:app:pipes";
const SECRET = "x".repeat(40);
const ENV = {
  ADMETOS_ISSUER: ISSUER,
  ADMETOS_CLIENT_ID: CLIENT_ID,
  ADMETOS_CLIENT_SECRET: "client-secret-placeholder",
  ADMETOS_SESSION_SECRET: SECRET,
  NEXT_PUBLIC_APP_URL: "https://pipes.test"
};
const config = admetosConfig(ENV)!;
const discovery: Discovery = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/oauth2/authorize`,
  token_endpoint: `${ISSUER}/oauth2/token`,
  jwks_uri: `${ISSUER}/.well-known/jwks.json`,
  end_session_endpoint: `${ISSUER}/oauth2/logout`
};
const ORG = { id: "org_abcdefgh12", slug: "acme", name: "Acme", role: "owner" };

let privateKey: CryptoKey;
let otherKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;
const KID = "test-key";

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey;
  const pub = (await exportJWK(pair.publicKey)) as JWK;
  jwks = createLocalJWKSet({ keys: [{ ...pub, kid: KID, alg: "ES256", use: "sig" }] });
});

function sign(payload: JWTPayload, opts: { typ?: string; key?: CryptoKey; exp?: string | number | null; iat?: number } = {}) {
  const jwt = new SignJWT(payload).setProtectedHeader({ alg: "ES256", kid: KID, ...(opts.typ ? { typ: opts.typ } : {}) });
  if (opts.iat !== undefined) jwt.setIssuedAt(opts.iat);
  else jwt.setIssuedAt();
  if (opts.exp !== null) jwt.setExpirationTime(opts.exp ?? "5m");
  return jwt.sign(opts.key ?? privateKey);
}

function idToken(nonce: string, claims: JWTPayload = {}, opts = {}) {
  return sign({ iss: ISSUER, aud: CLIENT_ID, sub: "sub_ada", nonce, email: "ada@example.com", email_verified: true, name: "Ada", sid: "sid_1", ...claims }, opts);
}

function accessToken(claims: JWTPayload = {}, opts: { typ?: string } = {}) {
  return sign({ iss: ISSUER, aud: AUDIENCE, sub: "sub_ada", org: ORG, sid: "sid_1", ...claims }, { typ: "at+jwt", ...opts });
}

function logoutToken(claims: JWTPayload = {}, opts: { typ?: string; iat?: number } = {}) {
  return sign(
    { iss: ISSUER, aud: CLIENT_ID, sub: "sub_ada", sid: "sid_1", jti: `jti_${Math.random()}`, events: { "http://schemas.openid.net/event/backchannel-logout": {} }, ...claims },
    { typ: "logout+jwt", exp: null, ...opts }
  );
}

function emptyDb(): DbShape {
  return {
    users: [],
    workspaces: [],
    memberships: [],
    planState: [],
    agentTokens: [],
    admetosIdentities: [],
    admetosSessions: [],
    admetosLogoutJtis: [],
    audits: [],
    admetosSubscriptions: [],
    admetosInboundEvents: []
  } as unknown as DbShape;
}

function memoryStore(db: DbShape, now: () => number = Date.now): AdmetosStore {
  const repo = dbRepo(db);
  return {
    signIn: (input) => signIn(repo, input, now()),
    session: (id) => activeSession(repo, id, now()),
    endSession: (id) => endSession(repo, id, now()),
    revoke: (input) => revoke(repo, input, now()),
    consumeLogoutToken: (input) => consumeLogoutToken(repo, input, now()),
    personWorkspace: (key) => personWorkspaceIn(db, key),
    agentWorkspace: async (orgId, agentId) => agentWorkspaceIn(db, orgId, agentId),
    orgOfWorkspace: async (workspaceId) => db.workspaces.find((w) => w.id === workspaceId)?.admetosOrgId ?? null,
    applyMemberEvent: (input) => applyMemberEvent(dbMemberRepo(db), input, now()),
    subscriptions: async (orgId) => db.admetosSubscriptions.filter((r) => r.orgId === orgId),
    saveSubscription: async (row) => {
      db.admetosSubscriptions.push({ ...row, createdAt: now() });
    },
    forgetSubscription: async (orgId, subscriptionId) => {
      db.admetosSubscriptions = db.admetosSubscriptions.filter((r) => !(r.orgId === orgId && r.subscriptionId === subscriptionId));
    }
  };
}

/** Runs the whole callback against a fake token endpoint that returns the given tokens. */
const proof = { externalId: "auth0|old", sessionId: "existing-session" };
async function callback(db: DbShape, tokens: (nonce: string) => Promise<{ id_token?: string; access_token?: string }>, opts: { state?: string; flowCookie?: string | null; link?: typeof proof; current?: typeof proof | null } = {}) {
  const { url, flowCookie } = await startSignIn({ config, discovery, secret: SECRET, returnTo: "/dashboard", link: opts.link });
  const authorize = new URL(url);
  const nonce = authorize.searchParams.get("nonce")!;
  const sent: URLSearchParams[] = [];
  const fetchImpl = (async (_input: unknown, init?: RequestInit) => {
    sent.push(new URLSearchParams(String(init?.body)));
    return new Response(JSON.stringify(await tokens(nonce)), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const query = new URLSearchParams({ code: "code_1", state: opts.state ?? authorize.searchParams.get("state")! });
  const result = await completeSignIn({ config, discovery, jwks, store: memoryStore(db), confirmLegacy: async () => opts.current === undefined ? opts.link ?? null : opts.current, secret: SECRET, query, flowCookie: opts.flowCookie === null ? undefined : (opts.flowCookie ?? flowCookie), fetchImpl });
  return { result, sent, authorize };
}

const good = async (nonce: string) => ({ id_token: await idToken(nonce), access_token: await accessToken() });

describe("admetos config", () => {
  it("is off unless issuer, client id and client secret are all set", () => {
    expect(isAdmetosEnabled({})).toBe(false);
    expect(isAdmetosEnabled({ ...ENV, ADMETOS_CLIENT_SECRET: "" })).toBe(false);
    expect(isAdmetosEnabled({ ...ENV, ADMETOS_ISSUER: undefined })).toBe(false);
    expect(isAdmetosEnabled(ENV)).toBe(true);
    expect(config.audience).toBe(AUDIENCE);
    expect(config.redirectUri).toBe(`https://pipes.test${ADMETOS_CALLBACK_PATH}`);
  });

  it("fails closed without a session secret, and without the Convex secret in provider mode", () => {
    expect(admetosSessionDeps({}).status).toBe("off");
    expect(admetosSessionDeps({ ...ENV, ADMETOS_SESSION_SECRET: "short" })).toEqual({ status: "unavailable", reason: "session_secret_missing" });
    expect(admetosSessionDeps({ ...ENV, PIPES_USE_MOCKS: "false", CONVEX_URL: "https://convex.test" })).toEqual({ status: "unavailable", reason: "convex_secret_missing" });
    expect(admetosSessionDeps(ENV).status).toBe("ready");
  });
});

describe("authorization request", () => {
  it("uses code + PKCE S256 + state + nonce and names the app as the resource", async () => {
    const { url, flowCookie } = await startSignIn({ config, discovery, secret: SECRET, returnTo: "//evil.test" });
    const params = new URL(url).searchParams;
    expect(params.get("response_type")).toBe("code");
    expect(params.get("code_challenge_method")).toBe("S256");
    expect(params.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(params.get("state")).toBeTruthy();
    expect(params.get("nonce")).toBeTruthy();
    expect(params.get("resource")).toBe(AUDIENCE);
    expect(params.get("scope")).toBe("openid profile email org:read");
    const flow = await openFlow(flowCookie, SECRET);
    expect(flow?.returnTo).toBe("/dashboard");
    expect(flow?.verifier).not.toBe(params.get("code_challenge"));
  });

  it("only returns to same-origin paths", () => {
    expect(safeRelativePath("/settings", "/x")).toBe("/settings");
    for (const bad of ["https://evil.test", "//evil.test", "/\\evil.test", "", null]) expect(safeRelativePath(bad, "/x")).toBe("/x");
  });
});

describe("callback", () => {
  it("signs in, sending resource and the PKCE verifier on the token request", async () => {
    const db = emptyDb();
    const { result, sent } = await callback(db, good);
    expect(result.ok).toBe(true);
    expect(sent[0].get("resource")).toBe(AUDIENCE);
    expect(sent[0].get("code_verifier")).toBeTruthy();
    expect(sent[0].get("grant_type")).toBe("authorization_code");
    if (!result.ok) return;
    const session = await currentSession({ store: memoryStore(db), secret: SECRET, cookie: result.sessionCookie });
    expect(session?.externalId).toBe(admetosExternalId("sub_ada"));
    expect(session?.sid).toBe("sid_1");
    expect(db.users).toHaveLength(1);
  });

  const refusals: Array<[string, (nonce: string) => Promise<{ id_token?: string; access_token?: string }>]> = [
    ["wrong nonce", async () => ({ id_token: await idToken("other"), access_token: await accessToken() })],
    ["wrong issuer", async (n) => ({ id_token: await idToken(n, { iss: "https://evil.test" }), access_token: await accessToken() })],
    ["wrong audience", async (n) => ({ id_token: await idToken(n, { aud: "someone-else" }), access_token: await accessToken() })],
    ["azp of another client", async (n) => ({ id_token: await idToken(n, { aud: [CLIENT_ID, "x"], azp: "x" }), access_token: await accessToken() })],
    ["expired id token", async (n) => ({ id_token: await idToken(n, {}, { exp: Math.floor(Date.now() / 1000) - 3600 }), access_token: await accessToken() })],
    ["id token without exp", async (n) => ({ id_token: await idToken(n, {}, { exp: null }), access_token: await accessToken() })],
    ["unknown signing key", async (n) => ({ id_token: await idToken(n, {}, { key: otherKey }), access_token: await accessToken() })],
    ["HS256 id token", async (n) => ({ id_token: await new SignJWT({ iss: ISSUER, aud: CLIENT_ID, sub: "sub_ada", nonce: n, email: "ada@example.com" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(SECRET)), access_token: await accessToken() })],
    ["access token not at+jwt", async (n) => ({ id_token: await idToken(n), access_token: await accessToken({}, { typ: "JWT" }) })],
    ["access token for another app", async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ aud: "urn:admetos:app:other" }) })],
    ["access token without org", async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ org: undefined }) })],
    ["org as an array", async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ org: [ORG] }) })],
    ["machine org role", async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ org: { ...ORG, role: "app" } }) })],
    ["different subject", async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ sub: "sub_eve" }) })],
    ["no access token", async (n) => ({ id_token: await idToken(n) })]
  ];
  for (const [name, tokens] of refusals) {
    it(`refuses: ${name}`, async () => {
      const db = emptyDb();
      const { result } = await callback(db, tokens);
      expect(result.ok).toBe(false);
      expect(db.admetosSessions).toHaveLength(0);
    });
  }

  it("refuses a wrong state and a missing or foreign flow cookie", async () => {
    expect((await callback(emptyDb(), good, { state: "forged" })).result).toEqual({ ok: false, reason: "state_mismatch" });
    expect((await callback(emptyDb(), good, { flowCookie: null })).result).toEqual({ ok: false, reason: "flow_invalid" });
    const sessionShaped = await seal("session", { sessionId: "x" }, SECRET, 600);
    expect((await callback(emptyDb(), good, { flowCookie: sessionShaped })).result).toEqual({ ok: false, reason: "flow_invalid" });
  });
});

describe("account linking", () => {
  function seeded() {
    const db = emptyDb();
    db.users.push({ id: "usr_old", externalId: "auth0|old", email: "Ada@Example.com", name: "Ada", createdAt: "" });
    db.workspaces.push({ id: "wks_old", ownerId: "usr_old", name: "Old", slug: "old", plan: "Free", createdAt: "" });
    db.memberships.push({ id: "mem_old", workspaceId: "wks_old", userId: "usr_old", role: "Owner", createdAt: "" });
    db.agentTokens.push({ id: "tok_1", workspaceId: "wks_old", name: "ci", capabilities: [], tokenHash: "h", tokenPreview: "p", createdByUserId: "usr_old", createdAt: "" });
    db.admetosSessions.push({ id: "ses_old", issuer: ISSUER, subject: "sub_other", sid: "sid_x", externalId: "auth0|old", email: "ada@example.com", emailVerified: true, name: "Ada", workspaceId: "wks_old", expiresAt: Date.now() + 1e6, revokedAt: null, createdAt: 0 });
    return db;
  }

  it("requires a confirmed legacy session at both ends of a first-time link", async () => {
    for (const opts of [{}, { link: proof, current: null }, { link: proof, current: { ...proof, sessionId: "changed" } },
      { link: { ...proof, externalId: "auth0|other" } }]) {
      const db = seeded();
      const { result, authorize } = await callback(db, good, opts);
      expect(result).toEqual({ ok: false, reason: "link" in opts ? "account_link_mismatch" : "account_link_required" });
      expect(authorize.toString()).not.toContain("existing-session");
      expect(db.admetosIdentities).toHaveLength(0);
      expect(db.admetosSessions).toHaveLength(1);
      expect(db.agentTokens[0].revokedAt).toBeFalsy();
    }
  });

  it("links the proven account with a verified email and ends its earlier sessions and tokens", async () => {
    const db = seeded();
    const { result } = await callback(db, good, { link: proof });
    expect(result.ok && result.linked).toBe(true);
    expect(db.admetosIdentities).toEqual([expect.objectContaining({ subject: "sub_ada", externalId: "auth0|old" })]);
    expect(db.admetosSessions.find((s) => s.id === "ses_old")?.revokedAt).not.toBeNull();
    expect(db.agentTokens[0].revokedAt).toBeTruthy();
    expect(db.users).toHaveLength(1);
  });

  it("resolves later sign-ins by subject alone, never re-linking", async () => {
    const db = seeded();
    await callback(db, good, { link: proof });
    const second = await callback(db, async (n) => ({ id_token: await idToken(n, { email: "new@example.com" }), access_token: await accessToken() }));
    expect(second.result.ok && second.result.linked).toBe(false);
    expect(db.admetosSessions.at(-1)?.externalId).toBe("auth0|old");
  });

  it("does not link an unverified email", async () => {
    const db = seeded();
    const { result } = await callback(db, async (n) => ({ id_token: await idToken(n, { email_verified: "true" }), access_token: await accessToken() }));
    expect(result.ok && result.linked).toBe(false);
    expect(db.admetosSessions.at(-1)?.externalId).toBe(admetosExternalId("sub_ada"));
    expect(db.agentTokens[0].revokedAt).toBeUndefined();
  });

  it("does not link when more than one account matches", async () => {
    const db = seeded();
    db.users.push({ id: "usr_dup", externalId: "auth0|dup", email: "ada@example.com", name: "Ada 2", createdAt: "" });
    const { result } = await callback(db, good);
    expect(result.ok && result.linked).toBe(false);
    expect(db.admetosSessions.at(-1)?.externalId).toBe(admetosExternalId("sub_ada"));
  });

  it("refuses an account already linked to another subject", async () => {
    const db = seeded();
    db.admetosIdentities.push({ issuer: ISSUER, subject: "sub_first", externalId: "auth0|old", createdAt: 0 });
    const { result } = await callback(db, good);
    expect(result).toEqual({ ok: false, reason: ACCOUNT_LINKED_ELSEWHERE });
  });
});

describe("org claim", () => {
  it("mirrors the org as a workspace and keeps the role in sync", async () => {
    const db = emptyDb();
    await callback(db, good);
    const workspace = db.workspaces.find((w) => w.admetosOrgId === ORG.id)!;
    expect(workspace.name).toBe("Acme");
    const userId = db.users[0].id;
    expect(db.memberships.find((m) => m.workspaceId === workspace.id && m.userId === userId)?.role).toBe("Owner");
    await callback(db, async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ org: { ...ORG, role: "member" } }) }));
    expect(db.memberships.filter((m) => m.workspaceId === workspace.id)).toEqual([expect.objectContaining({ userId, role: "Editor" })]);
    expect(db.workspaces.filter((w) => w.admetosOrgId === ORG.id)).toHaveLength(1);
    expect(db.admetosSessions.at(-1)?.workspaceId).toBe(workspace.id);
  });
});

describe("mock store end to end", () => {
  it("lands the signed-in user in the org's workspace with the mapped role", async () => {
    const { mockAdmetosStore } = await import("@/lib/admetos/store");
    const { createMockRepositories } = await import("@/lib/repositories/mock");
    const subject = `sub_${Math.random().toString(36).slice(2)}`;
    const org = { id: `org_${subject}`, slug: "acme", name: "Acme", role: "admin" as const };
    const outcome = await mockAdmetosStore().signIn({ issuer: ISSUER, subject, email: `${subject}@example.com`, emailVerified: true, name: "Ada", sid: null, org, expiresAt: Date.now() + 60_000 });
    if (!outcome.ok) throw new Error(outcome.reason);
    const session = await mockAdmetosStore().session(outcome.sessionId);
    const ctx = await createMockRepositories().users.provision({ externalId: session!.externalId, email: session!.email, name: session!.name, workspaceId: session!.workspaceId });
    expect(ctx.workspaceId).toBe(outcome.workspaceId);
    expect(ctx.role).toBe("Admin");
  });
});

describe("sessions", () => {
  it("refuses a tampered cookie, a revoked session and an expired one", async () => {
    const db = emptyDb();
    const { result } = await callback(db, good);
    if (!result.ok) throw new Error("sign-in failed");
    const store = memoryStore(db);
    const flip = result.sessionCookie.at(-2) === "A" ? "B" : "A";
    const tampered = result.sessionCookie.slice(0, -2) + flip + result.sessionCookie.slice(-1);
    expect(tampered).not.toBe(result.sessionCookie);
    expect(await currentSession({ store, secret: SECRET, cookie: tampered })).toBeNull();
    expect(await currentSession({ store, secret: "y".repeat(40), cookie: result.sessionCookie })).toBeNull();
    expect(await openSessionCookie(await seal("session", { sessionId: "s" }, SECRET, 1, Date.now() - 5000), SECRET)).toBeNull();
    expect(await activeSession(dbRepo(db), result.sessionId, Date.now() + 8 * 24 * 3600 * 1000)).toBeNull();
    await store.endSession(result.sessionId);
    expect(await currentSession({ store, secret: SECRET, cookie: result.sessionCookie })).toBeNull();
  });
});

describe("delegated MCP memberships", () => {
  it("renders the hosted gateway or an explicit service address", () => {
    expect(gatewayBase({})).toEqual("https://admetos.si/mcp");
    expect(gatewayBase({ ADMETOS_MCP_BASE_URL: "https://mcp.admetos.org/" })).toEqual("https://mcp.admetos.org");
    for (const v of ["https://a:b@example.test", "http://test.local", "https://test.local/?q=1"]) {
      expect(() => gatewayBase({ ADMETOS_MCP_BASE_URL: v })).toThrow();
    }
  });

  it("needs a live known membership, honours role changes and rejects stale tokens", async () => {
    const db = emptyDb();
    const key = { issuer: ISSUER, orgId: ORG.id, subject: "sub_ada", version: 3 };
    const store = memoryStore(db);
    expect(await store.personWorkspace(key)).toBeNull();
    expect(db.users).toHaveLength(0);
    await callback(db, async (n) => ({ id_token: await idToken(n), access_token: await accessToken({ org: { ...ORG, membershipVersion: 3 } }) }));
    const userId = db.users[0].id;
    expect(db.admetosSessions[0].orgSlug).toBe("acme");
    expect(await store.personWorkspace(key)).toEqual({ userId, workspaceId: db.workspaces[0].id, canWrite: true });
    for (const change of [{ issuer: "other" }, { subject: "other" }, { orgId: "other" }, { version: 2 }, { version: undefined }]) {
      expect(await store.personWorkspace({ ...key, ...change })).toBeNull();
    }
    db.memberships[0].role = "Viewer";
    expect(await store.personWorkspace(key)).toMatchObject({ canWrite: false });
    db.workspaces[0].admetosEndedAt = 1;
    expect(await store.personWorkspace(key)).toBeNull();
    delete db.workspaces[0].admetosEndedAt;
    db.admetosIdentities[0].erasedAt = 1;
    expect(await store.personWorkspace(key)).toBeNull();
    delete db.admetosIdentities[0].erasedAt;
    db.memberships.length = 0;
    expect(await store.personWorkspace(key)).toBeNull();
  });
});

describe("back-channel logout", () => {
  async function signedIn(times = 1) {
    const db = emptyDb();
    for (let i = 0; i < times; i += 1) await callback(db, async (n) => ({ id_token: await idToken(n, { sid: `sid_${i + 1}` }), access_token: await accessToken({ sid: `sid_${i + 1}` }) }));
    return db;
  }
  const run = (db: DbShape, token: string | null) => backchannelLogout({ config, jwks, store: memoryStore(db), logoutToken: token });

  it("revokes by sid, and refuses the same jti twice", async () => {
    const db = await signedIn(2);
    const token = await logoutToken({ jti: "jti_once" });
    expect(await run(db, token)).toEqual({ status: 200, revoked: 1 });
    expect(db.admetosSessions.map((s) => s.revokedAt !== null)).toEqual([true, false]);
    expect(await run(db, token)).toEqual({ status: 400, reason: "replay" });
  });

  it("revokes every session of the subject when there is no sid", async () => {
    const db = await signedIn(2);
    expect(await run(db, await logoutToken({ sid: undefined }))).toEqual({ status: 200, revoked: 2 });
  });

  const refusals: Array<[string, () => Promise<string>]> = [
    ["a nonce", () => logoutToken({ nonce: "n" })],
    ["no events claim", () => logoutToken({ events: undefined })],
    ["the wrong event", () => logoutToken({ events: { "urn:other": {} } })],
    ["the wrong typ", () => logoutToken({}, { typ: "JWT" })],
    ["no typ", () => logoutToken({}, { typ: "" })],
    ["more than five minutes old", () => logoutToken({}, { iat: Math.floor(Date.now() / 1000) - 600 })],
    ["no jti", () => logoutToken({ jti: undefined })],
    ["neither sid nor sub", () => logoutToken({ sid: undefined, sub: undefined })],
    ["another audience", () => logoutToken({ aud: "someone-else" })],
    ["another issuer", () => logoutToken({ iss: "https://evil.test" })]
  ];
  for (const [name, make] of refusals) {
    it(`refuses a logout token with ${name}`, async () => {
      const db = await signedIn();
      const result = await run(db, await make());
      expect(result.status).toBe(400);
      expect(db.admetosSessions[0].revokedAt).toBeNull();
    });
  }

  it("refuses a missing token", async () => {
    expect(await run(emptyDb(), null)).toEqual({ status: 400, reason: "missing" });
  });
});

describe("one identity seam", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.resetModules();
  });

  it("uses Admetos as the only sign-in when configured, and refuses every Better Auth endpoint", async () => {
    Object.assign(process.env, ENV, { PIPES_USE_MOCKS: "true", AUTH0_DOMAIN: "tenant.auth0.test", AUTH0_CLIENT_ID: "a", AUTH0_CLIENT_SECRET: "b" });
    vi.resetModules();
    const { getAuthService, resolveAuthMode } = await import("@/lib/auth");
    expect(resolveAuthMode()).toBe("admetos");
    expect(getAuthService().getLogoutUrl()).toBe("/api/auth/admetos/logout");
    const { runtimeFlags } = await import("@/lib/env");
    expect(runtimeFlags.hasAuth0).toBe(false);
    const betterAuth = await import("@/app/api/auth/[...all]/route");
    for (const url of ["https://pipes.test/api/auth/sign-in/email", "https://pipes.test/api/auth/oauth2/callback/auth0?code=abc"]) {
      expect((await betterAuth.POST(new Request(url, { method: "POST" }))).status).toBe(404);
      expect((await betterAuth.GET(new Request(url))).status).toBe(404);
    }
    const login = await import("@/app/api/auth/login/route");
    const redirect = await login.GET(new Request("https://pipes.test/api/auth/login?returnTo=/onboarding"));
    expect(redirect.headers.get("location")).toBe("https://pipes.test/api/auth/admetos/login?returnTo=%2Fonboarding");
  });

  it("changes nothing when not configured", async () => {
    for (const key of Object.keys(ENV)) delete process.env[key];
    vi.resetModules();
    const { resolveAuthMode } = await import("@/lib/auth");
    expect(resolveAuthMode()).not.toBe("admetos");
    const route = await import("@/app/api/auth/admetos/backchannel-logout/route");
    expect((await route.POST(new Request(`https://pipes.test${ADMETOS_BACKCHANNEL_PATH}`, { method: "POST" }))).status).toBe(404);
  });
});

describe("manifest and deploy guard", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/admetos-app.json"), "utf8"));
  const contracts = process.env.ADMETOS_CONTRACTS_DIR ?? path.resolve(process.cwd(), "../Admetos/platform/packages/contracts");

  it.skipIf(!fs.existsSync(path.join(contracts, "src/manifest.ts")))("validates against the contracts AppManifest schema", async () => {
    // The contracts package imports its siblings as `./x.js`; bundle it so it loads as-is.
    const mod = await importBundled(path.join(contracts, "src/manifest.ts"), path.join(process.cwd(), "node_modules/.cache/admetos-contracts-manifest.mjs"));
    const parsed = mod.AppManifest.parse(manifest);
    expect(mod.manifestProblems(parsed)).toEqual([]);
  });

  it("is the pipes app, https only, and points at this app's routes", () => {
    expect(manifest.manifestVersion).toBe(1);
    expect(manifest.id).toBe("pipes");
    expect(manifest.auth.scopes).toEqual(["openid", "profile", "email", "org:read", "events:publish", "events:subscribe", "events:read", "connections:read", "context:read", "context:write"]);
    expect(manifest.auth.agents.scopes).toEqual(["context:read", "context:write"]);
    expect(new URL(manifest.homepage).host).toBe("fabric1.si");
    for (const o of manifest.objects) {
      expect(o.url.split("{id}")).toHaveLength(2);
      expect(new URL(o.url.replace("{id}", "x")).host).toBe("fabric1.si");
    }
    const urls = [manifest.homepage, manifest.publisher.url, ...manifest.objects.map((o: { url: string }) => o.url.replace("{id}", "x")), ...manifest.auth.redirectUris, ...manifest.auth.postLogoutRedirectUris, manifest.auth.backchannelLogoutUri];
    for (const u of urls) expect(new URL(u).protocol).toBe("https:");
    expect(new URL(manifest.auth.redirectUris[0]).pathname).toBe(ADMETOS_CALLBACK_PATH);
    expect(new URL(manifest.auth.backchannelLogoutUri).pathname).toBe(ADMETOS_BACKCHANNEL_PATH);
  });

  it("is public: no middleware or proxy can gate /.well-known", async () => {
    // The only proxy is the same-origin check on /api (src/proxy.ts); it never matches the manifest.
    for (const f of ["middleware.ts", "src/middleware.ts", "proxy.ts"]) expect(fs.existsSync(path.join(process.cwd(), f))).toBe(false);
    const { config } = await import("@/proxy");
    expect(config.matcher).toBe("/api/:path*");
  });

  it("never deploys claude/* branches", () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8"));
    expect(vercel.git.deploymentEnabled["claude/*"]).toBe(false);
  });
});
