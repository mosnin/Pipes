import { NextResponse } from "next/server";
import { env, runtimeFlags } from "@/lib/env";
import { setSessionCookie } from "@/lib/auth";
import { sessionSecretFrom } from "@/lib/auth/sessionCookie";

export async function GET(request: Request) {
  // Auth0 is refused end to end while Admetos is configured.
  if (runtimeFlags.hasAdmetos || !runtimeFlags.hasAuth0) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  // The session cookie is sealed; without its secret there is no session to give.
  if (!sessionSecretFrom(process.env)) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/login", request.url));

  const tokenRes = await fetch(`https://${env.AUTH0_DOMAIN}/oauth/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: env.AUTH0_CLIENT_ID,
      client_secret: env.AUTH0_CLIENT_SECRET,
      code,
      redirect_uri: `${env.NEXT_PUBLIC_APP_URL}/api/auth/callback`
    })
  });

  const token = await tokenRes.json();
  const profileRes = await fetch(`https://${env.AUTH0_DOMAIN}/userinfo`, {
    headers: { Authorization: `Bearer ${token.access_token}` }
  });

  const profile = await profileRes.json();
  await setSessionCookie({
    externalId: profile.sub,
    email: profile.email,
    emailVerified: profile.email_verified === true,
    name: profile.name ?? profile.nickname ?? "Pipes User"
  });

  return NextResponse.redirect(new URL("/dashboard", request.url));
}
