import { NextResponse } from "next/server";
import { createOAuthService, OAuthError } from "@/domain/oauth/service";
import { getRepositories } from "@/lib/composition/server";
import { clientAddress, OAUTH_BODY_CAP, rateLimited } from "@/lib/rate-limit";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Expose-Headers": "Retry-After" };

/** RFC 7591 dynamic client registration (public clients, PKCE). */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > OAUTH_BODY_CAP) {
    return NextResponse.json({ error: "invalid_client_metadata", error_description: "Request body is too large." }, { status: 413, headers: CORS });
  }
  try {
    const repositories = getRepositories();
    const limited = await repositories.rateLimits.consume({ bucket: `oauth-register:${clientAddress(request)}`, windowSeconds: 3600, limit: 30, now: new Date().toISOString() });
    if (!limited.allowed) return rateLimited(limited.retryAfterSeconds, { headers: CORS });
    const body = await request.json();
    const client = await createOAuthService(repositories).register(body);
    return NextResponse.json(
      { client_id: client.clientId, client_name: client.clientName, redirect_uris: client.redirectUris, token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"], client_id_issued_at: Math.floor(Date.parse(client.createdAt) / 1000) },
      { status: 201, headers: CORS }
    );
  } catch (error) {
    const code = error instanceof OAuthError ? error.code : "invalid_client_metadata";
    return NextResponse.json({ error: code, error_description: (error as Error).message }, { status: 400, headers: CORS });
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
