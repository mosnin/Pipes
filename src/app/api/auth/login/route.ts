import { NextResponse } from "next/server";
import { resolveAuthMode } from "@/lib/auth";
import { safeReturnTo } from "@/lib/auth/session";
import { ADMETOS_LOGIN_PATH } from "@/lib/admetos/config";

/**
 * Old sign-in links keep working. Demo mode goes straight in; Sign in with Admetos, when
 * configured, is the only way in; otherwise the login page talks to Better Auth
 * (docs/security.md).
 */
export function GET(request: Request) {
  const returnTo = safeReturnTo(new URL(request.url).searchParams.get("returnTo"));
  const mode = resolveAuthMode();
  if (mode === "admetos") return NextResponse.redirect(new URL(`${ADMETOS_LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`, request.url));
  if (mode === "mock") return NextResponse.redirect(new URL(returnTo, request.url));
  return NextResponse.redirect(new URL(`/login?returnTo=${encodeURIComponent(returnTo)}`, request.url));
}
