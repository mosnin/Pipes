import { getEntitlements } from "@/domain/templates/plans";
import type { Plan } from "@/domain/pipes_schema_v1/schema";
import { env, runtimeFlags } from "@/lib/env";
import { creemProducts, type PaidPlan } from "@/lib/billing/webhook";

/** A hung provider fails the request instead of holding it open. */
const CREEM_TIMEOUT_MS = 15_000;

export type BillingStatus = "active" | "canceled" | "past_due" | "trialing";

export type BillingSummary = {
  plan: Plan;
  status: BillingStatus;
  entitlements: ReturnType<typeof getEntitlements>;
};

export type PlanStateEvent = {
  workspaceId: string;
  plan: Plan;
  status: BillingStatus;
  externalCustomerId?: string;
  externalSubscriptionId?: string;
};

export type CheckoutInput = { workspaceId: string; plan: PaidPlan; successUrl: string };

export interface BillingService {
  createCheckoutSession(input: CheckoutInput): Promise<{ checkoutUrl: string }>;
  /** `customerId` is the Creem customer recorded from the workspace's billing events. */
  createPortalSession(input: { workspaceId: string; customerId: string | null; returnUrl: string }): Promise<{ portalUrl: string }>;
}

class MockBillingService implements BillingService {
  async createCheckoutSession(input: CheckoutInput) {
    return { checkoutUrl: `${input.successUrl}?mockBilling=success&plan=${input.plan}&workspaceId=${input.workspaceId}` };
  }

  async createPortalSession(input: { returnUrl: string }) {
    return { portalUrl: `${input.returnUrl}?mockBilling=portal` };
  }
}

/**
 * Creem's test API when test mode is on (CREEM_TEST_MODE=1), else the live one. Chosen by an
 * explicit flag, as the official SDK's `testMode` / `serverIdx` does, never by the key's prefix.
 */
export function creemApiBase(testMode: boolean): string {
  return testMode ? "https://test-api.creem.io/v1" : "https://api.creem.io/v1";
}

export type CreemConnection = { apiKey: string; testMode: boolean };

export class CreemBillingService implements BillingService {
  constructor(
    private readonly connection: CreemConnection,
    private readonly source: Record<string, string | undefined> = process.env,
    private readonly doFetch: typeof fetch = fetch
  ) {}

  private async post(path: string, body: unknown): Promise<Record<string, unknown>> {
    const response = await this.doFetch(`${creemApiBase(this.connection.testMode)}${path}`, {
      method: "POST",
      signal: AbortSignal.timeout(CREEM_TIMEOUT_MS),
      headers: { "x-api-key": this.connection.apiKey, "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      console.error(`creem: POST ${path} -> ${response.status}`);
      throw new Error("Billing provider request failed.");
    }
    return json;
  }

  /**
   * The workspace and plan travel in the checkout's metadata, which Creem copies onto the
   * subscription and every webhook about it (src/lib/billing/webhook.ts reads it back).
   */
  async createCheckoutSession(input: CheckoutInput) {
    const productId = creemProducts(this.source)[input.plan];
    if (!productId) throw new Error(`The ${input.plan} plan is not for sale yet.`);
    const body = await this.post("/checkouts", {
      product_id: productId,
      request_id: `${input.workspaceId}:${input.plan}:${Date.now()}`,
      success_url: input.successUrl,
      metadata: { workspaceId: input.workspaceId, plan: input.plan }
    });
    if (typeof body.checkout_url !== "string") throw new Error("Billing provider returned no checkout link.");
    return { checkoutUrl: body.checkout_url };
  }

  async createPortalSession(input: { workspaceId: string; customerId: string | null; returnUrl: string }) {
    if (!input.customerId) throw new Error("No subscription to manage yet.");
    const body = await this.post("/customers/billing", { customer_id: input.customerId });
    if (typeof body.customer_portal_link !== "string") throw new Error("Billing provider returned no portal link.");
    return { portalUrl: body.customer_portal_link };
  }
}

export function getBillingService(): BillingService {
  if (runtimeFlags.useMocks || !runtimeFlags.hasCreem) return new MockBillingService();
  return new CreemBillingService({ apiKey: env.CREEM_API_KEY!, testMode: env.CREEM_TEST_MODE });
}
