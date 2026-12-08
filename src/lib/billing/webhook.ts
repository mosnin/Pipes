import crypto from "node:crypto";
import type { Plan } from "@/domain/pipes_schema_v1/schema";
import type { BillingStatus } from "@/lib/repositories/contracts";

/**
 * Creem webhooks. A plan change is accepted only from a request signed with
 * CREEM_WEBHOOK_SECRET (hex HMAC-SHA256 of the raw body in `creem-signature`). Without that
 * secret the route refuses every request, unless PIPES_ALLOW_MOCK_BILLING=true outside
 * production, which accepts unsigned events for local development and tests.
 *
 * A Creem body is `{ id, eventType, created_at, object }`. The object is the checkout or
 * subscription; Pipes reads the workspace from `object.metadata.workspaceId` (set at checkout,
 * src/lib/billing/index.ts), the plan from the product id through CREEM_PRODUCT_PRO and
 * CREEM_PRODUCT_BUILDER, and the status from the event type. An event type Pipes does not act
 * on is acknowledged and ignored, so Creem does not retry it forever.
 *
 * The plan change is applied in the same transaction that records the event id
 * (`entitlements.applyBillingEvent`), so a redelivery changes nothing, a retry after a failed
 * apply still applies, and an event older than the last one applied to that workspace is ignored.
 */

export type BillingEvent = {
  eventId: string;
  /** Provider timestamp, milliseconds since the epoch. */
  occurredAt: number;
  workspaceId: string;
  plan: Plan;
  status: BillingStatus;
  externalCustomerId?: string;
  externalSubscriptionId?: string;
  /** Set on cancellations and payment trouble: they apply only to the workspace's current subscription. */
  ifCurrentSubscription?: boolean;
};

/** What a verified body asks for: a plan change, or nothing Pipes acts on. */
export type ParsedWebhook = { kind: "apply"; event: BillingEvent } | { kind: "ignore"; eventType: string; reason: string };

export type WebhookMode = "signed" | "mock" | "unconfigured";

export class WebhookRefused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type EnvSource = {
  CREEM_WEBHOOK_SECRET?: string;
  PIPES_ALLOW_MOCK_BILLING?: string;
  NODE_ENV?: string;
  CREEM_PRODUCT_PRO?: string;
  CREEM_PRODUCT_BUILDER?: string;
};

export function webhookMode(source: EnvSource): WebhookMode {
  if (source.CREEM_WEBHOOK_SECRET?.trim()) return "signed";
  if (source.PIPES_ALLOW_MOCK_BILLING === "true" && source.NODE_ENV !== "production") return "mock";
  return "unconfigured";
}

/** Constant-time check of the hex HMAC-SHA256 of `raw`. */
export function signatureMatches(raw: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(raw).digest("hex"), "utf8");
  const given = Buffer.from(signature.trim().toLowerCase(), "utf8");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export type PaidPlan = Exclude<Plan, "Free">;

/** The Creem product sold as each paid plan. Unset products are simply not sold. */
export function creemProducts(source: EnvSource): Partial<Record<PaidPlan, string>> {
  const pro = source.CREEM_PRODUCT_PRO?.trim();
  const builder = source.CREEM_PRODUCT_BUILDER?.trim();
  return { ...(pro ? { Pro: pro } : {}), ...(builder ? { Builder: builder } : {}) };
}

export function planForProduct(productId: string | undefined, source: EnvSource): PaidPlan | null {
  if (!productId) return null;
  const products = creemProducts(source);
  return (Object.keys(products) as PaidPlan[]).find((plan) => products[plan] === productId) ?? null;
}

type Effect = { kind: "grant"; status: BillingStatus } | { kind: "keep"; status: BillingStatus } | { kind: "downgrade" } | { kind: "ignore" };

/**
 * What each Creem event means for the workspace's plan.
 * - grant: the product's plan, with this status.
 * - keep: payment trouble; the product's plan stays until Creem cancels or expires it.
 * - downgrade: back to Free.
 * `subscription.scheduled_cancel` is ignored: the plan stays paid until the period ends, when
 * `subscription.canceled` or `subscription.expired` arrives.
 */
const EFFECTS: Record<string, Effect> = {
  "checkout.completed": { kind: "grant", status: "active" },
  "subscription.active": { kind: "grant", status: "active" },
  "subscription.paid": { kind: "grant", status: "active" },
  "subscription.trialing": { kind: "grant", status: "trialing" },
  "subscription.past_due": { kind: "keep", status: "past_due" },
  "subscription.unpaid": { kind: "keep", status: "past_due" },
  "subscription.canceled": { kind: "downgrade" },
  "subscription.expired": { kind: "downgrade" },
  "subscription.paused": { kind: "downgrade" }
};

/** `subscription.update` says what changed through the subscription's own status. */
const UPDATE_EFFECTS: Record<string, Effect> = {
  active: { kind: "grant", status: "active" },
  trialing: { kind: "grant", status: "trialing" },
  past_due: { kind: "keep", status: "past_due" },
  unpaid: { kind: "keep", status: "past_due" },
  canceled: { kind: "downgrade" },
  expired: { kind: "downgrade" },
  paused: { kind: "downgrade" }
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);
/** An expanded object's id, or the id itself when Creem sends only that. */
const idOf = (value: unknown): string | undefined => text(value) ?? (isObject(value) ? text(value.id) : undefined);

function timestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** The workspace the checkout was started for. A checkout's subscription carries the same metadata. */
function workspaceOf(object: Json): string | undefined {
  const own = isObject(object.metadata) ? text(object.metadata.workspaceId) : undefined;
  if (own) return own;
  const subscription = object.subscription;
  return isObject(subscription) && isObject(subscription.metadata) ? text(subscription.metadata.workspaceId) : undefined;
}

function productOf(object: Json): string | undefined {
  const product = idOf(object.product);
  if (product) return product;
  if (isObject(object.subscription)) return idOf(object.subscription.product);
  const item = Array.isArray(object.items) ? object.items.find(isObject) : undefined;
  return item ? text(item.product_id) : undefined;
}

/**
 * The verified body read as a Creem event. Null for a body that is not a Creem event at all
 * (refused with 400). Throws WebhookRefused(422) for a paid event naming a product Pipes does not
 * sell, so Creem retries it once the product map is fixed instead of the payment being lost.
 */
export function parseBillingEvent(raw: string, source: EnvSource = {}): ParsedWebhook | null {
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObject(payload)) return null;
  const eventId = text(payload.id);
  const eventType = text(payload.eventType);
  const occurredAt = timestamp(payload.created_at);
  const object = payload.object;
  if (!eventId || !eventType || occurredAt === null || !isObject(object)) return null;

  let effect = EFFECTS[eventType] ?? { kind: "ignore" as const };
  if (eventType === "subscription.update") effect = UPDATE_EFFECTS[text(object.status) ?? ""] ?? { kind: "ignore" };
  if (effect.kind === "ignore") return { kind: "ignore", eventType, reason: "event type not acted on" };
  // A one-time purchase completes a checkout with no subscription: not a plan.
  if (eventType === "checkout.completed" && !object.subscription) return { kind: "ignore", eventType, reason: "checkout without a subscription" };

  const workspaceId = workspaceOf(object);
  if (!workspaceId) return { kind: "ignore", eventType, reason: "no workspaceId in metadata" };

  const subscriptionId = object.object === "subscription" ? text(object.id) : idOf(object.subscription);
  const base = { eventId, occurredAt, workspaceId, externalCustomerId: idOf(object.customer), externalSubscriptionId: subscriptionId };
  if (effect.kind === "downgrade") return { kind: "apply", event: { ...base, plan: "Free", status: "canceled", ifCurrentSubscription: true } };

  const productId = productOf(object);
  const plan = planForProduct(productId, source);
  if (!plan) throw new WebhookRefused(422, `Unknown Creem product${productId ? ` ${productId}` : ""}.`);
  return { kind: "apply", event: { ...base, plan, status: effect.status, ...(effect.kind === "keep" ? { ifCurrentSubscription: true } : {}) } };
}

/** Verifies and parses a webhook request, or throws WebhookRefused. */
export async function readBillingWebhook(request: Request, source: EnvSource): Promise<ParsedWebhook> {
  const mode = webhookMode(source);
  if (mode === "unconfigured") throw new WebhookRefused(503, "Billing webhooks are not configured.");
  const raw = await request.text();
  if (mode === "signed" && !signatureMatches(raw, request.headers.get("creem-signature"), source.CREEM_WEBHOOK_SECRET!.trim())) {
    throw new WebhookRefused(401, "Invalid webhook signature.");
  }
  const parsed = parseBillingEvent(raw, source);
  if (!parsed) throw new WebhookRefused(400, "Unrecognized billing event.");
  return parsed;
}
