import { NextResponse } from "next/server";
import { createBoundedServices } from "@/domain/services/bounded";
import { WebhookRefused } from "@/lib/billing/webhook";
import { getRepositories } from "@/lib/composition/server";

/** Creem subscription events. Real mode requires a valid signature; anything else is rejected. */
export async function POST(request: Request) {
  const services = createBoundedServices(getRepositories());
  try {
    const outcome = await services.billing.handleWebhook(request);
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    if (error instanceof WebhookRefused) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("billing webhook: apply failed", (error as Error).message);
    return NextResponse.json({ ok: false, error: "Billing event could not be applied." }, { status: 500 });
  }
}
