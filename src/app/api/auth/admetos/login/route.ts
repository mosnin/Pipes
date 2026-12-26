import { NextResponse } from "next/server";
import { activeLegacy } from "@/lib/admetos/legacy";
import type { LegacyProof } from "@/lib/admetos/cookies";
import { ADMETOS_ROUTE_BASE, appOrigin } from "@/lib/admetos/config";
import { FLOW_COOKIE, FLOW_TTL_SECONDS, cookieOptions } from "@/lib/admetos/cookies";
import { startSignIn } from "@/lib/admetos/flow";
import { admetosRuntime, logAdmetos } from "@/lib/admetos/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) { return begin(request); }

export async function POST(request: Request) {
  const origin = appOrigin();
  if (request.headers.get("origin") !== new URL(origin).origin || new URL(request.url).searchParams.get("intent") !== "link") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const proof = await activeLegacy(request.headers);
  if (!proof) return NextResponse.redirect(origin + "/login?error=legacy_session", 303);
  return begin(request, proof);
}

async function begin(request: Request, link?: LegacyProof) {
  const runtime = await admetosRuntime();
  if (runtime.status === "off") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (runtime.status === "unavailable") {
    logAdmetos("login", runtime.reason);
    return NextResponse.json({ error: "sign_in_unavailable" }, { status: 503 });
  }
  const { config, discovery, secret } = runtime.value;
  const search = new URL(request.url).searchParams;
  const { url, flowCookie } = await startSignIn({
    config, discovery, secret, returnTo: search.get("returnTo"), selectWorkspace: !link && search.get("switch") === "workspace", link
  });
  const response = NextResponse.redirect(url, 303);
  response.cookies.set(FLOW_COOKIE, flowCookie, cookieOptions(FLOW_TTL_SECONDS, ADMETOS_ROUTE_BASE));
  return response;
}
