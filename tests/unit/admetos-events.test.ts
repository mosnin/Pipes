// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { importBundled } from "./stubs/bundle-contracts";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JWTPayload } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { AgentTokenError, capabilitiesFor, looksLikeJwt, verifyAgentToken, verifyGatewayToken } from "@/lib/admetos/agent-token";
import { admetosBusConfig, BusTokenCache } from "@/lib/admetos/bus";
import { ADMETOS_OBJECTS, ADMETOS_PUBLISHES, envelopeId, LINK_RELATIONS, objectUrn, UNIVERSAL_KINDS } from "@/lib/admetos/events-contract";
import { drainSoon, systemEnvelope } from "@/lib/admetos/events";
import { drainOutbox, rowsOutboxStore, systemOutboxRow, type OutboxRow } from "@/lib/admetos/outbox";
import { AGENT_CAPABILITIES } from "@/lib/protocol/tokens";
import { fetchInTrace, parseTraceparent } from "@/lib/admetos/trace";

const ISSUER = "https://accounts.test";
const AUDIENCE = "urn:admetos:app:pipes";
const KID = "agent-key";
const ORG = { id: "org_abcdefgh12", slug: "acme", name: "Acme", role: "agent" };
const AGENT = { id: "agt_abcdefgh12", name: "Planner" };

let privateKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;

beforeAll(async () => {
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  const pub = (await exportJWK(pair.publicKey)) as JWK;
  jwks = createLocalJWKSet({ keys: [{ ...pub, kid: KID, alg: "ES256", use: "sig" }] });
});

function agentToken(claims: JWTPayload = {}, opts: { typ?: string; ttl?: number } = {}) {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: ISSUER, aud: AUDIENCE, sub: `agent:${AGENT.id}`, jti: "jti_12345678", org: ORG, agent: AGENT, scope: "context:read", ...claims })
    .setProtectedHeader({ alg: "ES256", kid: KID, typ: opts.typ ?? "at+jwt" })
    .setIssuedAt(iat)
    .setExpirationTime(iat + (opts.ttl ?? 300))
    .sign(privateKey);
}

describe("Accounts to gateway exchange", () => {
  const org = { ...ORG, role: "member", membershipVersion: 8 };
  const claims = { org, agent: undefined, sub: "usr_ada00001", client_id: "gateway" };
  const options = () => ({ jwks, issuer: ISSUER });
  it("accepts the exact person form only on the delegated path", async () => {
    const token = await agentToken(claims);
    await expect(verifyGatewayToken(token, options())).resolves.toMatchObject({ orgId: ORG.id, subject: claims.sub, canWrite: false, membershipVersion: 8 });
    await expect(verifyAgentToken(token, options())).rejects.toThrow("not_agent_token");
  });
  it.each([{ sub: "agent:agt_abcdef123" }, { app: "another" }, { client_id: "" }, { sid: "state" },
    { org: { ...org, role: "root" } }, { org: { ...org, membershipVersion: -1 } }, { aud: ISSUER }, { agent: AGENT }
  ])("rejects a mixed or invalid identity %#", async (change) => {
    await expect(verifyGatewayToken(await agentToken({ ...claims, ...change }), options())).rejects.toBeInstanceOf(AgentTokenError);
  });
});

describe("Admetos agent tokens", () => {
  it("tells an agent token from a Pipes protocol token", async () => {
    expect(looksLikeJwt(await agentToken())).toBe(true);
    expect(looksLikeJwt("ptk_abcdef0123456789")).toBe(false);
  });

  it("maps scopes to capabilities: read only reads, write excludes explicit personal and secret grants", () => {
    expect(capabilitiesFor(["context:read"])).toEqual(["systems:read", "schema:read", "templates:read", "versions:read", "validation:read"].filter((c) => (AGENT_CAPABILITIES as readonly string[]).includes(c)));
    expect(capabilitiesFor(["context:read"]).some((c) => c.endsWith(":write"))).toBe(false);
    expect(capabilitiesFor(["context:write"])).toEqual(AGENT_CAPABILITIES.filter((c) => c !== "memory:private" && c !== "connections:secrets"));
    expect(capabilitiesFor(["openid", "events:publish"])).toEqual([]);
  });

  it("accepts a well-formed agent token", async () => {
    const read = await verifyAgentToken(await agentToken(), { jwks, issuer: ISSUER });
    expect(read).toMatchObject({ orgId: ORG.id, agent: AGENT, canWrite: false });
    const write = await verifyAgentToken(await agentToken({ scope: "context:read context:write" }), { jwks, issuer: ISSUER });
    expect(write.canWrite).toBe(true);
  });

  const refusals: [string, () => Promise<string>, string][] = [
    ["another audience", () => agentToken({ aud: "urn:admetos:app:overkill" }), "invalid_token"],
    ["two audiences", () => agentToken({ aud: [AUDIENCE, "urn:admetos:app:overkill"] }), "audience"],
    ["another issuer", () => agentToken({ iss: "https://evil.test" }), "invalid_token"],
    ["an ID token", () => agentToken({}, { typ: "JWT" }), "not_access_token"],
    ["a long lifetime", () => agentToken({}, { ttl: 3600 }), "lifetime"],
    ["a delegated token", () => agentToken({ act: { sub: "x" } }), "not_agent_token"],
    ["a person's session", () => agentToken({ sid: "sid_1" }), "not_agent_token"],
    ["no agent claim", () => agentToken({ agent: undefined }), "agent_claim"],
    ["a subject that is not the agent", () => agentToken({ sub: "agent:agt_zzzzzzzz99" }), "subject"],
    ["a person's org role", () => agentToken({ org: { ...ORG, role: "owner" } }), "org_claim"],
    ["a short jti", () => agentToken({ jti: "x" }), "jti"],
    ["no usable scope", () => agentToken({ scope: "openid" }), "no_scope"]
  ];
  it.each(refusals)("refuses %s", async (_name, make, reason) => {
    const error = await verifyAgentToken(await make(), { jwks, issuer: ISSUER }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AgentTokenError);
    expect((error as AgentTokenError).reason).toBe(reason);
  });
});

const BUS_ENV = { ADMETOS_EVENTS_URL: "https://events.test", ADMETOS_ISSUER: ISSUER, ADMETOS_CLIENT_ID: "pipes-web", ADMETOS_CLIENT_SECRET: "client-secret-placeholder" };
const SYSTEM = { id: "sys_123", workspaceId: "wks_1", name: "Support triage" };
const orgOf = async (ws: string) => (ws === "wks_1" ? ORG.id : null);

describe("Admetos events", () => {
  it("is off unless every bus variable is set", () => {
    expect(admetosBusConfig({})).toBeNull();
    expect(admetosBusConfig({ ...BUS_ENV, ADMETOS_EVENTS_URL: undefined })).toBeNull();
    expect(admetosBusConfig({ ...BUS_ENV, ADMETOS_EVENTS_URL: "http://events.test" })).toBeNull();
    expect(admetosBusConfig(BUS_ENV)?.eventsUrl).toBe("https://events.test");
  });

  it("announces nothing when the bus is not configured", () => {
    const spy = vi.spyOn(globalThis, "fetch");
    for (const key of Object.keys(BUS_ENV)) vi.stubEnv(key, "");
    expect(drainSoon()).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    spy.mockRestore();
  });

  it("names a system by URN and carries only its name", async () => {
    const env = await systemEnvelope("system.created", SYSTEM, { orgOf, now: 1_700_000_000_000 });
    expect(env).toMatchObject({
      type: "com.admetos.pipes.system.created",
      source: "adm://pipes",
      subject: "urn:admetos:pipes:system:sys_123",
      orgid: ORG.id,
      actortype: "system",
      data: { object: { is: "document", title: "Support triage" }, workspaceId: "wks_1" }
    });
    expect(Object.keys(env!.data.object!)).toEqual(["is", "title"]);
  });

  it("publishes nothing for a workspace that mirrors no org", async () => {
    expect(await systemEnvelope("system.created", { ...SYSTEM, workspaceId: "wks_2" }, { orgOf })).toBeNull();
  });

  it("gives a retry the same id and a different change another", async () => {
    const a = await systemEnvelope("system.created", SYSTEM, { orgOf, now: 1_700_000_000_000 });
    const b = await systemEnvelope("system.created", SYSTEM, { orgOf, now: 1_700_000_000_000 });
    const c = await systemEnvelope("system.archived", SYSTEM, { orgOf, now: 1_700_000_000_000 });
    expect(a!.id).toBe(b!.id);
    expect(a!.id).not.toBe(c!.id);
    expect(await envelopeId(1, "k")).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it("publishes with a machine token, retrying an outage and dead-lettering a refusal", async () => {
    const cfg = admetosBusConfig(BUS_ENV)!;
    const row = await systemOutboxRow({ change: "system.created", system: SYSTEM, orgId: ORG.id, at: 1_700_000_000_000 });
    let rows: OutboxRow[] = [row];
    const outbox = rowsOutboxStore(() => rows, (next) => { rows = next; });
    const calls: string[] = [];
    let busAnswers = [503, 202];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(String(url));
      if (String(url).endsWith("/oauth2/token")) {
        expect(String(init?.body)).toContain("scope=events%3Apublish");
        return Response.json({ access_token: "machine", expires_in: 300 });
      }
      expect(JSON.parse(String(init?.body)).events[0].subject).toBe(row.envelope.subject);
      return new Response(null, { status: busAnswers.shift() ?? 202 });
    }) as typeof fetch;
    let now = 1_700_000_000_000;
    const deps = { fetch: fake, now: () => now, cache: new BusTokenCache() };
    expect(await drainOutbox(outbox, cfg, deps)).toMatchObject({ claimed: 1, retrying: 1 });
    now = rows[0]!.nextAttemptAt;
    expect(await drainOutbox(outbox, cfg, deps)).toMatchObject({ claimed: 1, sent: 1 });
    expect(calls.filter((u) => u.endsWith("/v1/events"))).toHaveLength(2);

    busAnswers = [400];
    rows = [await systemOutboxRow({ change: "system.archived", system: SYSTEM, orgId: ORG.id, at: now })];
    expect(await drainOutbox(outbox, cfg, deps)).toMatchObject({ dead: 1 });
    expect(rows[0]!.status).toBe("dead");
  });
});

describe("trace context on Admetos calls", () => {
  it("sends an event's token mint and every publish attempt in one trace, each call a new span", async () => {
    const cfg = admetosBusConfig(BUS_ENV)!;
    let rows: OutboxRow[] = [await systemOutboxRow({ change: "system.created", system: SYSTEM, orgId: ORG.id, at: 1_700_000_000_000 })];
    const outbox = rowsOutboxStore(() => rows, (next) => { rows = next; });
    const sent: (string | null)[] = [];
    let busAnswers = [503, 202];
    const fake = (async (url: string, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get("traceparent"));
      if (String(url).endsWith("/oauth2/token")) return Response.json({ access_token: "machine", expires_in: 300 });
      return new Response(null, { status: busAnswers.shift() ?? 202 });
    }) as typeof fetch;
    let now = 1_700_000_000_000;
    const deps = { fetch: fake, now: () => now, cache: new BusTokenCache() };
    await drainOutbox(outbox, cfg, deps);
    now = rows[0]!.nextAttemptAt;
    expect(await drainOutbox(outbox, cfg, deps)).toMatchObject({ sent: 1 });
    const parts = sent.map((tp) => parseTraceparent(tp));
    expect(parts).toHaveLength(3);
    for (const p of parts) expect(p).not.toBeNull();
    expect(new Set(parts.map((p) => p!.traceId)).size).toBe(1);
    expect(new Set(parts.map((p) => p!.spanId)).size).toBe(3);
    busAnswers = [];
  });

  it("continues an inbound request's traceparent on calls made for it, each a new span", async () => {
    const seen: (string | null)[] = [];
    const fake = (async (_url: string, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("traceparent"));
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    const inbound = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    const traced = fetchInTrace(inbound, fake);
    await traced("https://accounts.admetos.test/oauth2/token", { method: "POST" });
    await traced("https://accounts.admetos.test/oauth2/token", { method: "POST" });
    const parts = seen.map((tp) => parseTraceparent(tp)!);
    expect(parts.map((p) => p.traceId)).toEqual(["4bf92f3577b34da6a3ce929d0e0e4736", "4bf92f3577b34da6a3ce929d0e0e4736"]);
    expect(parts.map((p) => p.spanId)).not.toContain("00f067aa0ba902b7");
    expect(parts[0]!.spanId).not.toBe(parts[1]!.spanId);
    expect(fetchInTrace("garbage", fake)).toBe(fake);
  });
});

describe("Admetos contract", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/admetos-app.json"), "utf8"));
  const contracts = process.env.ADMETOS_CONTRACTS_DIR ?? path.resolve(process.cwd(), "../Admetos/platform/packages/contracts");

  it("declares in the manifest exactly the objects and events it publishes", () => {
    expect(manifest.objects.map((o: { kind: string; is: string }) => [o.kind, o.is])).toEqual(ADMETOS_OBJECTS.map((o) => [o.kind, o.is]));
    expect(manifest.events.publishes.map((e: { type: string }) => e.type)).toEqual(ADMETOS_PUBLISHES.map((e) => `com.admetos.pipes.${e.type}`));
    for (const o of ADMETOS_OBJECTS) expect(manifest.objects.find((m: { kind: string }) => m.kind === o.kind).url).toBe(`https://fabric1.si${o.path}`);
  });

  it.skipIf(!fs.existsSync(path.join(contracts, "src/index.ts")))("matches the platform contract", async () => {
    const mod = await importBundled(path.join(contracts, "src/index.ts"), path.join(process.cwd(), "node_modules/.cache/admetos-contracts-index.mjs"));
    expect([...UNIVERSAL_KINDS]).toEqual([...mod.UNIVERSAL_KINDS]);
    expect([...LINK_RELATIONS]).toEqual([...mod.LINK_RELATIONS]);
    expect(mod.ObjectUrn.safeParse(objectUrn("system", "sys_123")).success).toBe(true);
    const env = (await systemEnvelope("system.archived", SYSTEM, { orgOf }))!;
    expect(mod.EventEnvelope.safeParse(env).success).toBe(true);
    expect(mod.EventObjectData.safeParse(env.data).success).toBe(true);
    expect(mod.manifestProblems(mod.AppManifest.parse(manifest))).toEqual([]);
  });
});
