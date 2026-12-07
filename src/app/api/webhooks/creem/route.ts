import { NextResponse } from "next/server";
import { createConvexRepositories } from "@/lib/repositories/convex";
import { createMockRepositories } from "@/lib/repositories/mock";
import { runtimeFlags } from "@/lib/env";
import { createBoundedServices } from "@/domain/services/bounded";
import { WebhookRefused } from "@/lib/billing/webhook";

export async function POST(request: Request) {
  const repositories = !runtimeFlags.useMocks && runtimeFlags.hasConvex ? createConvexRepositories() : createMockRepositories();
  const services = createBoundedServices(repositories);
  try {
    const outcome = await services.billing.handleWebhook(request);
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    if (error instanceof WebhookRefused) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error("billing webhook: apply failed", (error as Error).message);
    return NextResponse.json({ ok: false, error: "Billing event could not be applied." }, { status: 500 });
  }
}
