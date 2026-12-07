import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { parseBillingEvent, readBillingWebhook, signatureMatches, webhookMode } from "@/lib/billing/webhook";
import { POST } from "@/app/api/webhooks/creem/route";

const SECRET = "whsec_test_only_not_a_real_secret";
const sign = (raw: string, secret = SECRET) => crypto.createHmac("sha256", secret).update(raw).digest("hex");

function event(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ id: "evt_1", created_at: 1_765_000_000_000, workspaceId: "wks_1", plan: "Builder", status: "active", ...overrides });
}

function post(raw: string, headers: Record<string, string> = {}) {
  return POST(new Request("http://localhost/api/webhooks/creem", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw }));
}

const planOf = async () => createMockRepositories().entitlements.getPlanState("wks_1");

afterEach(() => vi.unstubAllEnvs());

describe("Creem webhook: signatures", () => {
  it("refuses a request with no signature when the secret is set, and changes nothing", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    const res = await post(event());
    expect(res.status).toBe(401);
    expect(await planOf()).toEqual({ plan: "Pro", status: "active" });
  });

  it("refuses a bad signature, a signature made with another secret, and a body changed after signing", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    expect((await post(event(), { "creem-signature": "deadbeef" })).status).toBe(401);
    expect((await post(event(), { "creem-signature": sign(event(), "another-secret") })).status).toBe(401);
    expect((await post(event({ plan: "Builder" }), { "creem-signature": sign(event({ plan: "Free" })) })).status).toBe(401);
    expect(await planOf()).toEqual({ plan: "Pro", status: "active" });
  });

  it("applies a correctly signed event", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    const raw = event();
    const res = await post(raw, { "creem-signature": sign(raw) });
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe("applied");
    expect(await planOf()).toEqual({ plan: "Builder", status: "active" });
  });

  it("compares in constant time and only equal-length values", () => {
    expect(signatureMatches("x", sign("x"), SECRET)).toBe(true);
    expect(signatureMatches("x", sign("x").toUpperCase(), SECRET)).toBe(true);
    expect(signatureMatches("x", sign("x").slice(1), SECRET)).toBe(false);
    expect(signatureMatches("x", null, SECRET)).toBe(false);
  });
});

describe("Creem webhook: replay and ordering", () => {
  it("applies a replayed event once", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    const first = event({ id: "evt_a", plan: "Builder" });
    expect((await (await post(first, { "creem-signature": sign(first) })).json()).outcome).toBe("applied");
    // The plan moves on; the old event delivered again must not move it back.
    const later = event({ id: "evt_b", created_at: 1_765_000_100_000, plan: "Free", status: "canceled" });
    expect((await (await post(later, { "creem-signature": sign(later) })).json()).outcome).toBe("applied");
    const replay = await post(first, { "creem-signature": sign(first) });
    expect(replay.status).toBe(200);
    expect((await replay.json()).outcome).toBe("duplicate");
    expect(await planOf()).toEqual({ plan: "Free", status: "canceled" });
  });

  it("ignores an event older than the last one applied", async () => {
    const repos = createMockRepositories();
    const base = { workspaceId: "wks_1", status: "active" as const };
    expect(await repos.entitlements.applyBillingEvent({ ...base, eventId: "evt_new", occurredAt: 2_000, plan: "Builder" })).toBe("applied");
    expect(await repos.entitlements.applyBillingEvent({ ...base, eventId: "evt_old", occurredAt: 1_000, plan: "Free" })).toBe("stale");
    expect(await repos.entitlements.getPlanState("wks_1")).toEqual({ plan: "Builder", status: "active" });
    expect(await repos.entitlements.applyBillingEvent({ ...base, eventId: "evt_old", occurredAt: 1_000, plan: "Free" })).toBe("duplicate");
    expect(await repos.entitlements.applyBillingEvent({ ...base, eventId: "evt_newer", occurredAt: 3_000, plan: "Pro" })).toBe("applied");
    expect((await repos.entitlements.getPlanState("wks_1")).plan).toBe("Pro");
  });

  it("does not record an event whose apply failed, so the provider's retry still applies", async () => {
    const repos = createMockRepositories();
    const input = { eventId: "evt_retry", occurredAt: 5_000, workspaceId: "wks_missing", plan: "Builder" as const, status: "active" as const };
    expect(await repos.entitlements.applyBillingEvent(input)).toBe("unknown_workspace");
    expect(await repos.entitlements.applyBillingEvent({ ...input, workspaceId: "wks_1" })).toBe("applied");
  });

  it("refuses an event without an id or timestamp, or with an unknown plan", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    for (const raw of [event({ id: undefined }), event({ created_at: undefined }), event({ plan: "Enterprise" }), event({ status: "free_forever" }), "not json"]) {
      expect((await post(raw, { "creem-signature": sign(raw) })).status).toBe(400);
    }
    expect(parseBillingEvent(event({ created_at: 1_765_000_000 }))?.occurredAt).toBe(1_765_000_000_000);
  });
});

describe("Creem webhook: unsigned (mock) events", () => {
  it("refuses everything when no secret is set and the mock flag is off, even with no Creem key", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", "");
    vi.stubEnv("CREEM_API_KEY", "");
    vi.stubEnv("PIPES_ALLOW_MOCK_BILLING", "");
    const res = await post(event());
    expect(res.status).toBe(503);
    expect(await planOf()).toEqual({ plan: "Pro", status: "active" });
  });

  it("accepts unsigned events only with the explicit flag, outside production", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", "");
    vi.stubEnv("PIPES_ALLOW_MOCK_BILLING", "true");
    const res = await post(event());
    expect((await res.json()).outcome).toBe("applied");
    expect(await planOf()).toEqual({ plan: "Builder", status: "active" });
  });

  it("never runs unsigned in production, whatever the flag says", async () => {
    expect(webhookMode({ PIPES_ALLOW_MOCK_BILLING: "true", NODE_ENV: "production" })).toBe("unconfigured");
    expect(webhookMode({ PIPES_ALLOW_MOCK_BILLING: "true", NODE_ENV: "development" })).toBe("mock");
    expect(webhookMode({ PIPES_ALLOW_MOCK_BILLING: "yes", NODE_ENV: "development" })).toBe("unconfigured");
    expect(webhookMode({ CREEM_WEBHOOK_SECRET: SECRET, PIPES_ALLOW_MOCK_BILLING: "true" })).toBe("signed");
    await expect(readBillingWebhook(new Request("http://localhost", { method: "POST", body: event() }), { PIPES_ALLOW_MOCK_BILLING: "true", NODE_ENV: "production" })).rejects.toMatchObject({ status: 503 });
  });

  it("requires a signature once the secret is set, even with the mock flag on", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("PIPES_ALLOW_MOCK_BILLING", "true");
    expect((await post(event())).status).toBe(401);
  });
});
