import crypto from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { runtimeFlags, env } from "@/lib/env";
import { ADMETOS_LOGIN_PATH, ADMETOS_LOGOUT_PATH, isAdmetosEnabled } from "@/lib/admetos/config";
import { cookieOptions, SESSION_COOKIE as ADMETOS_SESSION_COOKIE } from "@/lib/admetos/cookies";
import { currentSession } from "@/lib/admetos/flow";
import { admetosSessionDeps } from "@/lib/admetos/server";
import { LEGACY_SESSION_COOKIE, LEGACY_SESSION_TTL_SECONDS, openSessionUser, sealSessionUser, sessionSecretFrom } from "@/lib/auth/sessionCookie";

export type AppUser = {
  externalId: string;
  email: string;
  /** True only when the identity provider says `email` is verified (`email_verified: true`). */
  emailVerified: boolean;
  name: string;
  /** The workspace this sign-in is for (the Admetos org), when the provider names one. */
  workspaceId?: string;
};

export interface AuthService {
  getCurrentUser(): Promise<AppUser | null>;
  requireUser(): Promise<AppUser>;
  getLoginUrl(returnTo?: string): string;
  getLogoutUrl(): string;
}

const mockUser: AppUser = {
  externalId: "mock|usr_1",
  email: "owner@pipes.local",
  emailVerified: true,
  name: "Alex Rivera"
};

/** Sets the sealed Auth0 session cookie. Refuses (throws) without PIPES_SESSION_SECRET. */
export async function setSessionCookie(user: AppUser) {
  const secret = sessionSecretFrom(process.env);
  if (!secret) throw new Error("PIPES_SESSION_SECRET (32+ characters) is required for Auth0 sign-in.");
  const cookieStore = await cookies();
  cookieStore.set(LEGACY_SESSION_COOKIE, await sealSessionUser(user, secret), cookieOptions(LEGACY_SESSION_TTL_SECONDS));
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(LEGACY_SESSION_COOKIE);
}

class MockAuthService implements AuthService {
  async getCurrentUser() {
    return mockUser;
  }

  async requireUser() {
    return mockUser;
  }

  getLoginUrl(returnTo = "/dashboard") {
    return `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`;
  }

  getLogoutUrl() {
    return "/api/auth/logout";
  }
}

class Auth0Service implements AuthService {
  async getCurrentUser() {
    const cookieStore = await cookies();
    return openSessionUser(cookieStore.get(LEGACY_SESSION_COOKIE)?.value, sessionSecretFrom(process.env));
  }

  async requireUser() {
    const user = await this.getCurrentUser();
    if (!user) redirect("/login");
    return user;
  }

  getLoginUrl(returnTo = "/dashboard") {
    const state = crypto.randomBytes(12).toString("hex");
    const params = new URLSearchParams({
      response_type: "code",
      client_id: env.AUTH0_CLIENT_ID ?? "",
      redirect_uri: `${env.NEXT_PUBLIC_APP_URL}/api/auth/callback`,
      scope: "openid profile email",
      state,
      audience: env.AUTH0_AUDIENCE ?? "",
      prompt: "login"
    });
    return `https://${env.AUTH0_DOMAIN}/authorize?${params.toString()}&returnTo=${encodeURIComponent(returnTo)}`;
  }

  getLogoutUrl() {
    const params = new URLSearchParams({
      client_id: env.AUTH0_CLIENT_ID ?? "",
      returnTo: `${env.NEXT_PUBLIC_APP_URL}/`
    });
    return `https://${env.AUTH0_DOMAIN}/v2/logout?${params.toString()}`;
  }
}

/**
 * Sign in with Admetos. The session cookie names a server-side session row;
 * anything that no longer resolves to an active row (signed out, back-channel
 * logout, linked away, expired) is signed out. Unusable configuration is also
 * signed out: never a fallback to Auth0 or the mock user.
 */
class AdmetosAuthService implements AuthService {
  async getCurrentUser(): Promise<AppUser | null> {
    const deps = admetosSessionDeps();
    if (deps.status !== "ready") return null;
    const cookieStore = await cookies();
    const session = await currentSession({ ...deps.value, cookie: cookieStore.get(ADMETOS_SESSION_COOKIE)?.value });
    if (!session) return null;
    return { externalId: session.externalId, email: session.email, emailVerified: session.emailVerified, name: session.name, workspaceId: session.workspaceId };
  }

  async requireUser() {
    const user = await this.getCurrentUser();
    if (!user) redirect("/login");
    return user;
  }

  getLoginUrl(returnTo = "/dashboard") {
    return `${ADMETOS_LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}`;
  }

  getLogoutUrl() {
    return ADMETOS_LOGOUT_PATH;
  }
}

/** One seam: callers never know which provider is active. Admetos, when configured, is the only one. */
export function getAuthService(): AuthService {
  if (isAdmetosEnabled()) return new AdmetosAuthService();
  if (runtimeFlags.useMocks || !runtimeFlags.hasAuth0) return new MockAuthService();
  return new Auth0Service();
}
