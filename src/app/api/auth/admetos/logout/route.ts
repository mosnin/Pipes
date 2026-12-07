import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { appOrigin } from "@/lib/admetos/config";
import { SESSION_COOKIE, cookieOptions, openSessionCookie } from "@/lib/admetos/cookies";
import { endSessionUrl } from "@/lib/admetos/flow";
import { admetosRuntime, admetosSessionDeps, logAdmetos } from "@/lib/admetos/server";

export const dynamic = "force-dynamic";

/** Ends the Pipes session, then continues to the issuer's end-session endpoint when it has one. */
export async function GET() {
  const deps = admetosSessionDeps();
  if (deps.status === "off") return NextResponse.json({ error: "not_found" }, { status: 404 });
  let next = `${appOrigin()}/`;
  if (deps.status === "ready") {
    const cookieStore = await cookies();
    const claims = await openSessionCookie(cookieStore.get(SESSION_COOKIE)?.value, deps.value.secret);
    if (claims) {
      try {
        await deps.value.store.endSession(claims.sessionId);
      } catch {
        logAdmetos("logout", "end_session_failed");
      }
    }
    const runtime = await admetosRuntime();
    if (runtime.status === "ready") next = endSessionUrl(runtime.value.config, runtime.value.discovery) ?? next;
  }
  const response = NextResponse.redirect(next);
  response.cookies.set(SESSION_COOKIE, "", cookieOptions(0));
  return response;
}
