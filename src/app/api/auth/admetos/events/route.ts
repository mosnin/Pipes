import { NextResponse } from "next/server";
import { MAX_BODY_BYTES, WEBHOOK_SIGNATURE_HEADER, admetosConsumerConfig, receiveDelivery } from "@/lib/admetos/inbound";
import { forgetSigningKey } from "@/lib/admetos/oidc";
import { admetosStore, logAdmetos } from "@/lib/admetos/server";
import { childTraceparent, TRACEPARENT_HEADER, traceIdOf } from "@/lib/admetos/trace";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/**
 * The Admetos event bus delivering Accounts' member events (docs/admetos.md,
 * "Leaving an org") and retired signing keys. 404 while consuming is off; every signature refusal is 401
 * with no detail; a store failure is 5xx so the bus retries.
 */
export async function POST(request: Request) {
  const cfg = admetosConsumerConfig();
  if (!cfg) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  // The bus's trace (traceparent), continued as this delivery's span; log lines name it.
  const trace = traceIdOf(childTraceparent(request.headers.get(TRACEPARENT_HEADER)));
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "too_large" }, { status: 413, headers: NO_STORE });
  const store = admetosStore();
  try {
    const result = await receiveDelivery(cfg, { sealedSecrets: (orgId) => store.subscriptions(orgId), apply: (input) => store.applyMemberEvent(input), forgetSigningKey }, raw, request.headers.get(WEBHOOK_SIGNATURE_HEADER));
    if (result.status === 401) {
      logAdmetos("event refused", `signature trace=${trace}`);
      return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: NO_STORE });
    }
    if (result.status === 404) return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
    return new NextResponse(null, { status: 204, headers: NO_STORE });
  } catch {
    logAdmetos("event", `store_failed trace=${trace}`);
    return NextResponse.json({ error: "unavailable" }, { status: 503, headers: NO_STORE });
  }
}
