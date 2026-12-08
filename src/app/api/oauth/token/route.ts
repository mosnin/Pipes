import { NextResponse } from "next/server";
import { createOAuthService, OAuthError } from "@/domain/oauth/service";
import { getRepositories } from "@/lib/composition/server";
import { CREDENTIAL_FAILURES, OAUTH_BODY_CAP, rateLimited } from "@/lib/rate-limit";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type, authorization", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Expose-Headers": "Retry-After" };

async function readParams(request: Request): Promise<URLSearchParams> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) return new URLSearchParams(Object.entries(await request.json()).map(([k, v]) => [k, String(v)]));
  return new URLSearchParams(await request.text());
}

// Failing grants count per client (ADR 0062), never per address, and only failures are ever refused: a
// valid code is always exchanged. Past the limit a failing grant is answered with the wait.
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > OAUTH_BODY_CAP) {
    return NextResponse.json({ error: "invalid_request", error_description: "Request body is too large." }, { status: 413, headers: { ...CORS, "Cache-Control": "no-store" } });
  }
  let clientId = "";
  try {
    const params = await readParams(request);
    clientId = (params.get("client_id") ?? "").slice(0, 128);
    if (params.get("grant_type") !== "authorization_code") throw new OAuthError("unsupported_grant_type", "Only authorization_code is supported.");
    const token = await createOAuthService(getRepositories()).exchangeCode({
      code: params.get("code") ?? "",
      clientId: params.get("client_id") ?? "",
      redirectUri: params.get("redirect_uri") ?? "",
      codeVerifier: params.get("code_verifier") ?? ""
    });
    return NextResponse.json(token, { headers: { ...CORS, "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof OAuthError ? error.code : "invalid_request";
    const failures = await getRepositories()
      .rateLimits.consume({ bucket: `oauth-token-failure:${clientId || "none"}`, windowSeconds: CREDENTIAL_FAILURES.windowSeconds, limit: CREDENTIAL_FAILURES.limit, now: new Date().toISOString() })
      .catch(() => null);
    if (failures && !failures.allowed) return rateLimited(failures.retryAfterSeconds, { headers: CORS });
    return NextResponse.json({ error: code, error_description: (error as Error).message }, { status: 400, headers: CORS });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
