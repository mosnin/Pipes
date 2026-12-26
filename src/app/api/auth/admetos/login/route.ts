import { NextResponse } from "next/server";
import { ADMETOS_ROUTE_BASE } from "@/lib/admetos/config";
import { FLOW_COOKIE, FLOW_TTL_SECONDS, cookieOptions } from "@/lib/admetos/cookies";
import { startSignIn } from "@/lib/admetos/flow";
import { admetosRuntime, logAdmetos } from "@/lib/admetos/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const runtime = await admetosRuntime();
  if (runtime.status === "off") return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (runtime.status === "unavailable") {
    logAdmetos("login", runtime.reason);
    return NextResponse.json({ error: "sign_in_unavailable" }, { status: 503 });
  }
  const { config, discovery, secret } = runtime.value;
  const search = new URL(request.url).searchParams;
  const { url, flowCookie } = await startSignIn({
    config, discovery, secret, returnTo: search.get("returnTo"), selectWorkspace: search.get("switch") === "workspace"
  });
  const response = NextResponse.redirect(url);
  response.cookies.set(FLOW_COOKIE, flowCookie, cookieOptions(FLOW_TTL_SECONDS, ADMETOS_ROUTE_BASE));
  return response;
}
