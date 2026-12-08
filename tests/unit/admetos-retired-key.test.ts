// @vitest-environment node
import { exportJWK, generateKeyPair, jwtVerify, SignJWT, type CryptoKey, type JWK } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSUMED_EVENT_TYPES, SIGNING_KEY_RETIRED, admetosConsumerConfig, parseEnvelope, receiveDelivery, retiredSigningKey, sealSecret, secretAad, signWebhook, type AdmetosConsumerConfig, type InboundStore } from "@/lib/admetos/inbound";
import { forgetSigningKey, remoteJwks, resetKeyCaches } from "@/lib/admetos/oidc";

/**
 * ADR 0028: when Accounts retires a signing key it leaves the JWKS at once.
 * Without the event Pipes stops accepting it within two minutes (the cached
 * set's age, not jose's ten); with com.admetos.accounts.signing_key.retired
 * delivered, at once. The current key keeps verifying. A fake issuer and a
 * fake clock; nothing leaves the process.
 */

const ISSUER = "https://accounts.admetos.test";
const JWKS_URI = `${ISSUER}/.well-known/jwks.json`;
const START = Date.parse("2026-12-08T12:00:00Z");
const ORG = "org_1";
const SECRET = "whsec_placeholder_keys";
const cfg = admetosConsumerConfig({
  ADMETOS_EVENTS_URL: "https://events.admetos.test",
  ADMETOS_ISSUER: ISSUER,
  ADMETOS_CLIENT_ID: "pipes",
  ADMETOS_CLIENT_SECRET: "placeholder-client-secret",
  ADMETOS_WEBHOOK_SECRET_KEY: Buffer.alloc(32, 7).toString("base64")
}) as AdmetosConsumerConfig;

type Key = { kid: string; priv: CryptoKey; jwk: JWK };
let current: Key;
let retired: Key;
let published: Key[];

async function key(kid: string): Promise<Key> {
  const { privateKey, publicKey } = await generateKeyPair("ES256", { extractable: true });
  return { kid, priv: privateKey, jwk: { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" } };
}

async function accepted(k: Key): Promise<boolean> {
  const token = await new SignJWT({ org: { id: ORG, role: "agent" } })
    .setProtectedHeader({ alg: "ES256", typ: "at+jwt", kid: k.kid })
    .setIssuer(ISSUER)
    .setAudience("urn:admetos:app:pipes")
    .setSubject("agent:agt_builder0001")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(k.priv);
  return jwtVerify(token, remoteJwks(JWKS_URI), { issuer: ISSUER, audience: "urn:admetos:app:pipes" }).then(
    () => true,
    () => false
  );
}

function store(forgotten: string[], applied: string[] = []): InboundStore {
  return {
    sealedSecrets: async (orgId) => (orgId === ORG ? [{ subscriptionId: "sub_keys", sealedSecret: await sealSecret(cfg.secretKey, SECRET, secretAad(ORG, "sub_keys")) }] : []),
    apply: async (input) => {
      applied.push(input.type);
      return { outcome: "ignored" };
    },
    forgetSigningKey: (kid) => forgotten.push(kid)
  };
}

function retiredEvent(data: Record<string, unknown>, over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    specversion: "1.0",
    id: `evt_${crypto.randomUUID()}`,
    source: "adm://accounts",
    type: SIGNING_KEY_RETIRED,
    time: new Date(START).toISOString(),
    subject: `urn:admetos:accounts:signing_key:${retired.kid}`,
    datacontenttype: "application/json",
    orgid: ORG,
    actortype: "system",
    actorid: "accounts",
    data,
    ...over
  });
}

beforeAll(async () => {
  current = await key("key-current");
  retired = await key("key-retired");
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  published = [current, retired];
  resetKeyCaches();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    return url === JWKS_URI ? Response.json({ keys: published.map((k) => k.jwk) }) : new Response("not found", { status: 404 });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a signing key Accounts retired", () => {
  it("stops verifying once the cached key set is two minutes old, without the event", async () => {
    expect(await accepted(retired)).toBe(true);
    published = [current];
    vi.setSystemTime(START + 119_000);
    expect(await accepted(retired)).toBe(true);
    vi.setSystemTime(START + 121_000);
    expect(await accepted(retired)).toBe(false);
    expect(await accepted(current)).toBe(true);
  });

  it("stops verifying at once when signing_key.retired arrives with {kid} alone, signed for the org", async () => {
    expect(await accepted(retired)).toBe(true);
    const raw = retiredEvent({ kid: retired.kid });
    const applied: string[] = [];
    expect(await receiveDelivery(cfg, { ...store([], applied), forgetSigningKey }, raw, await signWebhook(SECRET, raw))).toEqual({ status: 204, outcome: "ignored" });
    expect(applied).toEqual([SIGNING_KEY_RETIRED]);
    expect(await accepted(retired)).toBe(false);
    expect(await accepted(current)).toBe(true);
  });

  it("changes nothing when the delivery is unsigned, forged, or for an org Pipes holds no subscription for", async () => {
    const forgotten: string[] = [];
    const raw = retiredEvent({ kid: retired.kid });
    expect(await receiveDelivery(cfg, store(forgotten), raw, null)).toEqual({ status: 401 });
    expect(await receiveDelivery(cfg, store(forgotten), raw, await signWebhook("whsec_forged", raw))).toEqual({ status: 401 });
    const elsewhere = retiredEvent({ kid: retired.kid }, { orgid: "org_2" });
    expect(await receiveDelivery(cfg, store(forgotten), elsewhere, await signWebhook(SECRET, elsewhere))).toEqual({ status: 401 });
    expect(forgotten).toEqual([]);
  });

  it("is read from the kid alone, not from a subject naming another key or another publisher", () => {
    expect(retiredSigningKey(parseEnvelope(retiredEvent({ kid: retired.kid }))!)).toBe(retired.kid);
    expect(retiredSigningKey(parseEnvelope(retiredEvent({ kid: retired.kid }, { subject: undefined }))!)).toBe(retired.kid);
    expect(retiredSigningKey(parseEnvelope(retiredEvent({}))!)).toBeNull();
    expect(retiredSigningKey(parseEnvelope(retiredEvent({ kid: retired.kid }, { subject: "urn:admetos:accounts:signing_key:other" }))!)).toBeNull();
    expect(retiredSigningKey(parseEnvelope(retiredEvent({ kid: retired.kid }, { source: "adm://podium" }))!)).toBeNull();
  });

  it("is an event Pipes subscribes to", () => {
    expect(CONSUMED_EVENT_TYPES).toContain(SIGNING_KEY_RETIRED);
  });
});
