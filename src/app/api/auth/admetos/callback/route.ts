import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ADMETOS_ROUTE_BASE, appOrigin } from "@/lib/admetos/config";
import { FLOW_COOKIE, SESSION_COOKIE, SESSION_TTL_SECONDS, cookieOptions } from "@/lib/admetos/cookies";
import { activeLegacy } from "@/lib/admetos/legacy";
import { LINK_REQUIRED, LINK_MISMATCH } from "@/lib/admetos/core";
import { completeSignIn } from "@/lib/admetos/flow";
import { admetosRuntime, logAdmetos } from "@/lib/admetos/server";
import { ensureSubscriptionsAfterSignIn } from "@/lib/admetos/subscriptions";
import { childTraceparent, fetchInTrace, TRACEPARENT_HEADER, traceIdOf } from "@/lib/admetos/trace";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const runtime = await admetosRuntime();
  if (runtime.status === "off") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (runtime.status === "unavailable") {
    logAdmetos("callback", runtime.reason);
    return NextResponse.json({ error: "sign_in_unavailable" }, { status: 503 });
  }
  const cookieStore = await cookies();
  // The code exchange continues the caller's trace (traceparent), as a span of this request's.
  const trace = childTraceparent(request.headers.get(TRACEPARENT_HEADER));
  const result = await completeSignIn({
    ...runtime.value,
    query: new URL(request.url).searchParams,
    flowCookie: cookieStore.get(FLOW_COOKIE)?.value,
    confirmLegacy: () => activeLegacy(request.headers),
    fetchImpl: fetchInTrace(trace)
  });
  const origin = appOrigin();
  const failure = !result.ok && result.reason === LINK_REQUIRED ? "link" : !result.ok && result.reason === LINK_MISMATCH ? "legacy_session" : "admetos";
  const response = NextResponse.redirect(result.ok ? origin + result.returnTo : origin + "/login?error=" + failure);
  // The flow cookie is single-use whatever happened.
  response.cookies.set(FLOW_COOKIE, "", cookieOptions(0, ADMETOS_ROUTE_BASE));
  if (!result.ok) {
    logAdmetos("callback", `${result.reason} trace=${traceIdOf(trace)}`);
    return response;
  }
  response.cookies.set(SESSION_COOKIE, result.sessionCookie, cookieOptions(SESSION_TTL_SECONDS));
  // Subscribe the org to Accounts' member events if it is not yet (after the response).
  ensureSubscriptionsAfterSignIn(result.orgId, runtime.value.store);
  return response;
}
