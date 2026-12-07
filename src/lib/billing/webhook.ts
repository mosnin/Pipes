import crypto from "node:crypto";
import type { Plan } from "@/domain/pipes_schema_v1/schema";
import type { BillingStatus } from "@/lib/repositories/contracts";

/**
 * Creem webhooks. A plan change is accepted only from a request signed with
 * CREEM_WEBHOOK_SECRET (hex HMAC-SHA256 of the raw body in `creem-signature`). Without that
 * secret the route refuses every request, unless PIPES_ALLOW_MOCK_BILLING=true outside
 * production, which accepts unsigned events for local development and tests.
 *
 * Every event carries the provider's event id and timestamp. The plan change is applied in the
 * same transaction that records the id (`entitlements.applyBillingEvent`), so a redelivery
 * changes nothing, a retry after a failed apply still applies, and an event older than the last
 * one applied to that workspace is ignored.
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
};

export type WebhookMode = "signed" | "mock" | "unconfigured";

export class WebhookRefused extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type EnvSource = { CREEM_WEBHOOK_SECRET?: string; PIPES_ALLOW_MOCK_BILLING?: string; NODE_ENV?: string };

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

const PLANS: readonly Plan[] = ["Free", "Pro", "Builder"];
const STATUSES: readonly BillingStatus[] = ["active", "canceled", "past_due", "trialing"];

function timestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** The event in a body, or null for a body that is not a plan change this app understands. */
export function parseBillingEvent(raw: string): BillingEvent | null {
  let payload: any;
  try {
    payload = JSON.parse(raw);
  } catch {
    return null;
  }
  const eventId = payload?.id ?? payload?.eventId;
  const occurredAt = timestamp(payload?.created_at ?? payload?.createdAt);
  const status = payload?.status ?? "active";
  if (typeof eventId !== "string" || !eventId || occurredAt === null) return null;
  if (typeof payload.workspaceId !== "string" || !payload.workspaceId) return null;
  if (!PLANS.includes(payload.plan) || !STATUSES.includes(status)) return null;
  return {
    eventId,
    occurredAt,
    workspaceId: payload.workspaceId,
    plan: payload.plan,
    status,
    externalCustomerId: typeof payload.customerId === "string" ? payload.customerId : undefined,
    externalSubscriptionId: typeof payload.subscriptionId === "string" ? payload.subscriptionId : undefined
  };
}

/** Verifies and parses a webhook request, or throws WebhookRefused. */
export async function readBillingWebhook(request: Request, source: EnvSource): Promise<BillingEvent> {
  const mode = webhookMode(source);
  if (mode === "unconfigured") throw new WebhookRefused(503, "Billing webhooks are not configured.");
  const raw = await request.text();
  if (mode === "signed" && !signatureMatches(raw, request.headers.get("creem-signature"), source.CREEM_WEBHOOK_SECRET!.trim())) {
    throw new WebhookRefused(401, "Invalid webhook signature.");
  }
  const event = parseBillingEvent(raw);
  if (!event) throw new WebhookRefused(400, "Unrecognized billing event.");
  return event;
}
