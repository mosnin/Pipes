import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { CreemBillingService, creemApiBase } from "@/lib/billing";
import { buildEnv } from "@/lib/env";
import { parseBillingEvent, readBillingWebhook, signatureMatches, webhookMode } from "@/lib/billing/webhook";
import { POST } from "@/app/api/webhooks/creem/route";

const SECRET = "whsec_test_only_not_a_real_secret";
const sign = (raw: string, secret = SECRET) => crypto.createHmac("sha256", secret).update(raw).digest("hex");

const PRO = "prod_pro_placeholder";
const BUILDER = "prod_builder_placeholder";
const PRODUCTS = { CREEM_PRODUCT_PRO: PRO, CREEM_PRODUCT_BUILDER: BUILDER };

// Shaped like Creem's webhook bodies: { id, eventType, created_at, object }, the workspace in the
// metadata set at checkout, the product and customer expanded on subscription events.
const product = (id = BUILDER) => ({ id, object: "product", name: "Plan", price: 2900, currency: "USD", billing_type: "recurring", billing_period: "every-month", status: "active", mode: "test" });
const customer = { id: "cust_1", object: "customer", email: "buyer@example.test", name: "Buyer", country: "US", mode: "test" };

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub_1",
    object: "subscription",
    mode: "test",
    product: product(),
    customer,
    items: [{ id: "sitem_1", object: "subscription_item", product_id: BUILDER, price_id: "pprice_1", units: 1, mode: "test" }],
    collection_method: "charge_automatically",
    status: "active",
    current_period_start_date: "2026-12-01T00:00:00.000Z",
    current_period_end_date: "2027-01-01T00:00:00.000Z",
    canceled_at: null,
    metadata: { workspaceId: "wks_1", plan: "Builder" },
    ...overrides
  };
}

function checkout(overrides: Record<string, unknown> = {}) {
  return {
    id: "ch_1",
    object: "checkout",
    mode: "test",
    request_id: "wks_1:Builder:1",
    status: "completed",
    product: product(),
    units: 1,
    order: { id: "ord_1", object: "order", product: BUILDER, amount: 2900, currency: "USD", status: "paid", type: "recurring", mode: "test" },
    subscription: subscription(),
    customer,
    metadata: { workspaceId: "wks_1", plan: "Builder" },
    ...overrides
  };
}

function creem(eventType: string, object: unknown, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({ id: `evt_${eventType}`, eventType, created_at: 1_765_000_000_000, object, ...overrides });
}

const event = (overrides: Record<string, unknown> = {}) => creem("subscription.active", subscription(), overrides);

function post(raw: string, headers: Record<string, string> = {}) {
  return POST(new Request("http://localhost/api/webhooks/creem", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: raw }));
}

async function signed(raw: string) {
  const res = await post(raw, { "creem-signature": sign(raw) });
  return { status: res.status, outcome: (await res.json()).outcome };
}

const planOf = async () => {
  const { plan, status } = await createMockRepositories().entitlements.getPlanState("wks_1");
  return { plan, status };
};

beforeEach(() => {
  vi.stubEnv("CREEM_PRODUCT_PRO", PRO);
  vi.stubEnv("CREEM_PRODUCT_BUILDER", BUILDER);
});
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
    expect((await post(event({ eventType: "subscription.paid" }), { "creem-signature": sign(event({ eventType: "subscription.expired" })) })).status).toBe(401);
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
    const first = event({ id: "evt_a" });
    expect((await signed(first)).outcome).toBe("applied");
    // The plan moves on; the old event delivered again must not move it back.
    const later = creem("subscription.canceled", subscription({ status: "canceled" }), { id: "evt_b", created_at: 1_765_000_100_000 });
    expect((await signed(later)).outcome).toBe("applied");
    const replay = await signed(first);
    expect(replay).toEqual({ status: 200, outcome: "duplicate" });
    expect(await planOf()).toEqual({ plan: "Free", status: "canceled" });
  });

  it("ignores an event older than the last one applied", async () => {
    const repos = createMockRepositories();
    const base = { workspaceId: "wks_1", status: "active" as const };
    expect(await repos.entitlements.applyBillingEvent({ ...base, eventId: "evt_new", occurredAt: 2_000, plan: "Builder" })).toBe("applied");
    expect(await repos.entitlements.applyBillingEvent({ ...base, eventId: "evt_old", occurredAt: 1_000, plan: "Free" })).toBe("stale");
    expect(await repos.entitlements.getPlanState("wks_1")).toMatchObject({ plan: "Builder", status: "active" });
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

  it("refuses a body that is not a Creem event", async () => {
    vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET);
    for (const raw of [event({ id: undefined }), event({ eventType: undefined }), event({ created_at: undefined }), event({ object: undefined }), event({ object: "sub_1" }), "not json", "[]"]) {
      expect((await post(raw, { "creem-signature": sign(raw) })).status).toBe(400);
    }
    expect(await planOf()).toEqual({ plan: "Pro", status: "active" });
    const parsed = parseBillingEvent(event({ created_at: 1_765_000_000 }), PRODUCTS);
    expect(parsed?.kind === "apply" && parsed.event.occurredAt).toBe(1_765_000_000_000);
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

describe("Creem webhook: event mapping", () => {
  beforeEach(() => vi.stubEnv("CREEM_WEBHOOK_SECRET", SECRET));
  let n = 0;
  // Each delivery a new event id, a little later than the last.
  const deliver = (eventType: string, object: unknown) => signed(creem(eventType, object, { id: `evt_map_${++n}`, created_at: 1_765_000_000_000 + n * 1000 }));
  const stateOf = async () => {
    const { plan, status } = await createMockRepositories().entitlements.getPlanState("wks_1");
    return { plan, status };
  };
  const customerOf = () => createMockRepositories().entitlements.getBillingCustomerId("wks_1");

  it("checkout.completed grants the purchased product's plan to the workspace in its metadata", async () => {
    expect(await deliver("checkout.completed", checkout())).toEqual({ status: 200, outcome: "applied" });
    expect(await stateOf()).toEqual({ plan: "Builder", status: "active" });
    expect(await customerOf()).toBe("cust_1");
  });

  it("subscription.active and subscription.paid (each renewal) grant the plan; ids may arrive unexpanded", async () => {
    expect((await deliver("subscription.active", subscription({ product: PRO, customer: "cust_1", items: undefined }))).outcome).toBe("applied");
    expect(await stateOf()).toEqual({ plan: "Pro", status: "active" });
    expect((await deliver("subscription.paid", subscription())).outcome).toBe("applied");
    expect(await stateOf()).toEqual({ plan: "Builder", status: "active" });
  });

  it("subscription.trialing grants the plan as trialing", async () => {
    await deliver("subscription.trialing", subscription({ status: "trialing" }));
    expect(await stateOf()).toEqual({ plan: "Builder", status: "trialing" });
  });

  it("subscription.past_due and subscription.unpaid keep the plan and mark it past due", async () => {
    await deliver("subscription.active", subscription());
    await deliver("subscription.past_due", subscription({ status: "active" }));
    expect(await stateOf()).toEqual({ plan: "Builder", status: "past_due" });
    await deliver("subscription.paid", subscription());
    await deliver("subscription.unpaid", subscription({ status: "unpaid" }));
    expect(await stateOf()).toEqual({ plan: "Builder", status: "past_due" });
  });

  it.each(["subscription.canceled", "subscription.expired", "subscription.paused"])("%s downgrades to Free", async (type) => {
    await deliver("subscription.active", subscription());
    expect((await deliver(type, subscription({ status: type.split(".")[1] }))).outcome).toBe("applied");
    expect(await stateOf()).toEqual({ plan: "Free", status: "canceled" });
    expect(await customerOf()).toBe("cust_1");
  });

  it("subscription.update follows the subscription's status and product", async () => {
    await deliver("subscription.active", subscription({ product: product(PRO), items: [] }));
    await deliver("subscription.update", subscription({ product: product(BUILDER) }));
    expect(await stateOf()).toEqual({ plan: "Builder", status: "active" });
    await deliver("subscription.update", subscription({ status: "canceled" }));
    expect(await stateOf()).toEqual({ plan: "Free", status: "canceled" });
  });

  it("acknowledges and ignores events Pipes does not act on, so Creem stops retrying them", async () => {
    const refund = { id: "ref_1", object: "refund", status: "succeeded", refund_amount: 2900, refund_currency: "USD", reason: "requested_by_customer", transaction: { id: "tran_1" }, subscription: subscription(), mode: "test" };
    for (const [type, object] of [
      ["subscription.scheduled_cancel", subscription({ canceled_at: "2026-12-05T00:00:00.000Z" })],
      ["refund.created", refund],
      ["dispute.created", { ...refund, id: "disp_1", object: "dispute" }],
      ["subscription.update", subscription({ status: "mystery" })],
      ["something.new", { id: "x_1", object: "thing" }],
      ["checkout.completed", checkout({ subscription: undefined })]
    ] as const) {
      expect(await deliver(type, object)).toEqual({ status: 200, outcome: "ignored" });
    }
    expect(await stateOf()).toEqual({ plan: "Pro", status: "active" });
  });

  it("ignores an event whose metadata names no workspace", async () => {
    expect(await deliver("subscription.active", subscription({ metadata: {} }))).toEqual({ status: 200, outcome: "ignored" });
    expect(await deliver("subscription.canceled", subscription({ metadata: undefined }))).toEqual({ status: 200, outcome: "ignored" });
    expect(await stateOf()).toEqual({ plan: "Pro", status: "active" });
  });

  it("refuses a paid event for a product Pipes does not sell, so it is retried once the product map is fixed", async () => {
    const raw = creem("subscription.paid", subscription({ product: product("prod_unknown"), items: [] }), { id: "evt_unknown_product" });
    expect((await post(raw, { "creem-signature": sign(raw) })).status).toBe(422);
    expect(await stateOf()).toEqual({ plan: "Pro", status: "active" });
    vi.stubEnv("CREEM_PRODUCT_PRO", "prod_unknown");
    expect((await signed(raw)).outcome).toBe("applied");
    expect(await stateOf()).toEqual({ plan: "Pro", status: "active" });
  });

  it("does not let the cancellation of a replaced subscription take the new plan away", async () => {
    await deliver("subscription.active", subscription({ id: "sub_old", product: product(PRO), items: [] }));
    await deliver("subscription.active", subscription({ id: "sub_new" }));
    expect((await deliver("subscription.canceled", subscription({ id: "sub_old", status: "canceled" }))).outcome).toBe("superseded");
    expect((await deliver("subscription.past_due", subscription({ id: "sub_old" }))).outcome).toBe("superseded");
    expect(await stateOf()).toEqual({ plan: "Builder", status: "active" });
    expect((await deliver("subscription.canceled", subscription({ id: "sub_new", status: "canceled" }))).outcome).toBe("applied");
    expect(await stateOf()).toEqual({ plan: "Free", status: "canceled" });
  });
});

describe("Creem checkout and portal", () => {
  const TEST = { apiKey: "creem_test_placeholder", testMode: true };
  function fakeCreem(answer: Record<string, unknown>, status = 200) {
    const calls: Array<{ url: string; headers: Headers; body: any }> = [];
    const doFetch = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      return Response.json(answer, { status });
    }) as typeof fetch;
    return { calls, doFetch };
  }

  it("creates the checkout for the plan's product, with the workspace in its metadata", async () => {
    const { calls, doFetch } = fakeCreem({ id: "ch_1", checkout_url: "https://checkout.creem.test/ch_1" });
    const creemApi = new CreemBillingService(TEST, PRODUCTS, doFetch);
    expect(await creemApi.createCheckoutSession({ workspaceId: "wks_1", plan: "Builder", successUrl: "https://app.test/settings/billing?status=success" })).toEqual({ checkoutUrl: "https://checkout.creem.test/ch_1" });
    expect(calls[0]!.url).toBe("https://test-api.creem.io/v1/checkouts");
    expect(calls[0]!.headers.get("x-api-key")).toBe("creem_test_placeholder");
    expect(calls[0]!.body).toMatchObject({ product_id: BUILDER, success_url: "https://app.test/settings/billing?status=success", metadata: { workspaceId: "wks_1", plan: "Builder" } });
  });

  it("picks Creem's server from the test-mode flag, never from the key's prefix", async () => {
    expect(creemApiBase(true)).toBe("https://test-api.creem.io/v1");
    expect(creemApiBase(false)).toBe("https://api.creem.io/v1");
    for (const apiKey of ["creem_test_placeholder", "creem_placeholder"]) {
      const live = fakeCreem({ checkout_url: "https://checkout.creem.test/live" });
      await new CreemBillingService({ apiKey, testMode: false }, PRODUCTS, live.doFetch).createCheckoutSession({ workspaceId: "wks_1", plan: "Pro", successUrl: "https://app.test/ok" });
      expect(live.calls[0]!.url, apiKey).toBe("https://api.creem.io/v1/checkouts");
      const test = fakeCreem({ customer_portal_link: "https://portal.creem.test/c" });
      await new CreemBillingService({ apiKey, testMode: true }, PRODUCTS, test.doFetch).createPortalSession({ workspaceId: "wks_1", customerId: "cust_1", returnUrl: "https://app.test" });
      expect(test.calls[0]!.url, apiKey).toBe("https://test-api.creem.io/v1/customers/billing");
    }
  });

  it("reads CREEM_TEST_MODE as an explicit 1 or 0, and refuses it in production", () => {
    expect(buildEnv({ NODE_ENV: "development" }).CREEM_TEST_MODE).toBe(false);
    expect(buildEnv({ NODE_ENV: "development", CREEM_TEST_MODE: "" }).CREEM_TEST_MODE).toBe(false);
    expect(buildEnv({ NODE_ENV: "development", CREEM_TEST_MODE: "0" }).CREEM_TEST_MODE).toBe(false);
    expect(buildEnv({ NODE_ENV: "development", CREEM_TEST_MODE: "1" }).CREEM_TEST_MODE).toBe(true);
    expect(buildEnv({ NODE_ENV: "test", CREEM_TEST_MODE: " 1 " }).CREEM_TEST_MODE).toBe(true);
    expect(() => buildEnv({ NODE_ENV: "development", CREEM_TEST_MODE: "yes" })).toThrow();
    expect(() => buildEnv({ NODE_ENV: "production", CREEM_TEST_MODE: "1" })).toThrow("CREEM_TEST_MODE must be unset in production.");
    expect(buildEnv({ NODE_ENV: "production", CREEM_TEST_MODE: "0" }).CREEM_TEST_MODE).toBe(false);
    expect(buildEnv({ NODE_ENV: "production" }).CREEM_TEST_MODE).toBe(false);
    expect(buildEnv({ NODE_ENV: "production", VERCEL_ENV: "preview", CREEM_TEST_MODE: "1" }).CREEM_TEST_MODE).toBe(true);
    expect(() => buildEnv({ NODE_ENV: "production", VERCEL_ENV: "production", CREEM_TEST_MODE: "1" })).toThrow("CREEM_TEST_MODE must be unset in production.");
  });

  it("the metadata the checkout sends is what the webhook reads back", async () => {
    const { calls, doFetch } = fakeCreem({ checkout_url: "https://checkout.creem.test/ch_2" });
    await new CreemBillingService(TEST, PRODUCTS, doFetch).createCheckoutSession({ workspaceId: "wks_1", plan: "Pro", successUrl: "https://app.test/ok" });
    const parsed = parseBillingEvent(creem("subscription.active", subscription({ product: calls[0]!.body.product_id, items: [], metadata: calls[0]!.body.metadata })), PRODUCTS);
    expect(parsed).toMatchObject({ kind: "apply", event: { workspaceId: "wks_1", plan: "Pro", status: "active" } });
  });

  it("refuses to sell a plan with no product, and surfaces a provider failure instead of pretending success", async () => {
    const { doFetch } = fakeCreem({ error: "nope" }, 400);
    await expect(new CreemBillingService(TEST, { CREEM_PRODUCT_PRO: PRO }, doFetch).createCheckoutSession({ workspaceId: "wks_1", plan: "Builder", successUrl: "https://app.test/ok" })).rejects.toThrow("not for sale");
    await expect(new CreemBillingService(TEST, PRODUCTS, doFetch).createCheckoutSession({ workspaceId: "wks_1", plan: "Pro", successUrl: "https://app.test/ok" })).rejects.toThrow("Billing provider request failed.");
  });

  it("opens the portal for the customer recorded from billing events", async () => {
    const { calls, doFetch } = fakeCreem({ customer_portal_link: "https://portal.creem.test/c" });
    const api = new CreemBillingService(TEST, PRODUCTS, doFetch);
    await expect(api.createPortalSession({ workspaceId: "wks_1", customerId: null, returnUrl: "https://app.test" })).rejects.toThrow("No subscription");
    expect(await api.createPortalSession({ workspaceId: "wks_1", customerId: "cust_1", returnUrl: "https://app.test" })).toEqual({ portalUrl: "https://portal.creem.test/c" });
    expect(calls[0]).toMatchObject({ url: "https://test-api.creem.io/v1/customers/billing", body: { customer_id: "cust_1" } });
  });

  it("only sells the paid plans", async () => {
    const repos = createMockRepositories();
    const owner = await repos.users.provision({ externalId: "mock|owner", email: "owner@pipes.local", name: "Owner" });
    await expect(createBoundedServices(repos).billing.startCheckout(owner, "Free" as never)).rejects.toThrow("Choose the Pro or Builder plan.");
  });
});
