import { NextResponse } from "next/server";
import { backchannelLogout } from "@/lib/admetos/flow";
import { admetosRuntime, logAdmetos } from "@/lib/admetos/server";
import { childTraceparent, TRACEPARENT_HEADER, traceIdOf } from "@/lib/admetos/trace";

export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

/** OIDC Back-Channel Logout 1.0: the issuer POSTs a logout token when a session ends anywhere. */
export async function POST(request: Request) {
  // The issuer's trace (traceparent), continued as this request's span; log lines name it.
  const trace = traceIdOf(childTraceparent(request.headers.get(TRACEPARENT_HEADER)));
  const runtime = await admetosRuntime();
  if (runtime.status === "off") return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  if (runtime.status === "unavailable") {
    logAdmetos("backchannel", `${runtime.reason} trace=${trace}`);
    // The spec allows 501 when a valid logout could not be carried out.
    return NextResponse.json({ error: "logout_unavailable" }, { status: 501, headers: NO_STORE });
  }
  let logoutToken: string | null = null;
  try {
    const value = (await request.formData()).get("logout_token");
    logoutToken = typeof value === "string" ? value : null;
  } catch {
    logoutToken = null;
  }
  try {
    const result = await backchannelLogout({ ...runtime.value, logoutToken });
    if (result.status === 400) {
      logAdmetos("backchannel", `${result.reason} trace=${trace}`);
      return NextResponse.json({ error: "invalid_request" }, { status: 400, headers: NO_STORE });
    }
    return new NextResponse(null, { status: 200, headers: NO_STORE });
  } catch {
    logAdmetos("backchannel", `store_failed trace=${trace}`);
    return NextResponse.json({ error: "logout_failed" }, { status: 501, headers: NO_STORE });
  }
}
