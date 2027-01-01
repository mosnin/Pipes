import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { requestMeta, type RequestMeta } from "@/domain/auth/security";
import { DEV_WORKSPACE_COOKIE, localWorkspaces } from "@/lib/auth/workspace";
import { authSecret } from "@/lib/auth/secret";

// Better Auth is loaded only when a real sign-in mode needs it, so demo mode never compiles or runs it.
const loadAuth = async () => (await import("@/lib/auth/server")).getAuth();

import { runtimeFlags } from "@/lib/env";
import { ADMETOS_LOGOUT_PATH, isAdmetosEnabled, requiresAdmetos } from "@/lib/admetos/config";
import { SESSION_COOKIE as ADMETOS_SESSION_COOKIE } from "@/lib/admetos/cookies";
import { currentSession as admetosSession } from "@/lib/admetos/flow";
import { admetosSessionDeps } from "@/lib/admetos/server";

/** Who is signed in, as the rest of Pipes sees them. */
export type AppUser = {
  externalId: string;
  email: string;
  /** True only when the identity provider vouches for `email` (an invite is accepted only by a verified address). */
  emailVerified: boolean;
  name: string;
  /** The workspace this sign-in is for (the Admetos org), when the provider names one. */
  workspaceId?: string;
  orgSlug?: string;
  /** The Better Auth session id. Absent only in demo mode. */
  sid?: string;
  /** Whether this session passed a second factor. */
  mfa?: boolean;
  /** When the session started and was last used, for the workspace's session rules. */
  sessionCreatedAt?: string;
  sessionUpdatedAt?: string;
  /** The session token, to end it on the server when a workspace rule says so. */
  sessionToken?: string;
};

export interface AuthService {
  getCurrentUser(): Promise<AppUser | null>;
  requireUser(): Promise<AppUser>;
  getLogoutUrl(): string;
}

export const MOCK_USER: AppUser = {
  externalId: "mock|usr_1",
  email: "owner@pipes.local",
  emailVerified: true,
  name: "Alex Rivera"
};

/**
 * How requests are authenticated (docs/security.md).
 * - mock: a local development owner. Shared production deployments require Admetos.
 * - password: Better Auth with email and password (and two-step sign-in).
 * - auth0: Better Auth signing in through Auth0 (OIDC).
 * - admetos: Sign in with Admetos (docs/admetos.md). When it is configured it is the only sign-in:
 *   Better Auth, Auth0 and the demo user are all refused, and unusable Admetos configuration
 *   signs everyone out rather than falling back.
 * - unconfigured: real mode was asked for without a secret. Fail closed: nobody is signed in.
 */
export type AuthMode = "mock" | "password" | "auth0" | "admetos" | "unconfigured";

export function resolveAuthMode(): AuthMode {
  if (isAdmetosEnabled()) return "admetos";
  if (requiresAdmetos()) return "unconfigured";
  if (runtimeFlags.useMocks) return "mock";
  if (!authSecret()) return "unconfigured";
  return runtimeFlags.hasAuth0 ? "auth0" : "password";
}

/** The caller's IP and user agent, for the auth journal. */
export async function currentRequestMeta(): Promise<RequestMeta> {
  return requestMeta(await headers());
}

/** One session lookup per request, however many components ask. */
const currentSession = cache(async (): Promise<AppUser | null> => {
  const auth = await loadAuth();
  const found = await auth.api.getSession({ headers: await headers() });
  if (!found) return null;
  const user = found.user as typeof found.user & { externalId?: string | null };
  const session = found.session as typeof found.session & { mfa?: boolean | null };
  return {
    externalId: user.externalId ?? `ba|${user.id}`,
    email: user.email,
    emailVerified: user.emailVerified === true,
    name: user.name || user.email,
    sid: session.id,
    mfa: Boolean(session.mfa),
    sessionCreatedAt: new Date(session.createdAt).toISOString(),
    sessionUpdatedAt: new Date(session.updatedAt).toISOString(),
    sessionToken: session.token
  };
});

class MockAuthService implements AuthService {
  async getCurrentUser() {
    if (process.env.NODE_ENV !== "development") return MOCK_USER;
    const chosen = (await cookies()).get(DEV_WORKSPACE_COOKIE)?.value;
    return chosen && localWorkspaces(MOCK_USER.externalId).some((w) => w.id === chosen)
      ? { ...MOCK_USER, workspaceId: chosen } : MOCK_USER;
  }

  async requireUser() {
    return this.getCurrentUser();
  }

  getLogoutUrl() {
    return "/";
  }
}

class BetterAuthService implements AuthService {
  async getCurrentUser() {
    return currentSession();
  }

  async requireUser() {
    const user = await this.getCurrentUser();
    if (!user) redirect("/login");
    return user;
  }

  getLogoutUrl() {
    return "/";
  }
}

/**
 * Sign in with Admetos. The session cookie names a server-side session row; anything that no
 * longer resolves to an active row (signed out, back-channel logout, linked away, expired) is
 * signed out.
 */
class AdmetosAuthService implements AuthService {
  async getCurrentUser(): Promise<AppUser | null> {
    const deps = admetosSessionDeps();
    if (deps.status !== "ready") return null;
    const session = await admetosSession({ ...deps.value, cookie: (await cookies()).get(ADMETOS_SESSION_COOKIE)?.value });
    if (!session) return null;
    return { externalId: session.externalId, email: session.email, emailVerified: session.emailVerified, name: session.name, workspaceId: session.workspaceId, orgSlug: session.orgSlug, sid: session.id, sessionCreatedAt: new Date(session.createdAt).toISOString() };
  }

  async requireUser() {
    const user = await this.getCurrentUser();
    if (!user) redirect("/login");
    return user;
  }

  getLogoutUrl() {
    return ADMETOS_LOGOUT_PATH;
  }
}

class UnconfiguredAuthService implements AuthService {
  async getCurrentUser() {
    return null;
  }

  async requireUser(): Promise<AppUser> {
    redirect("/login?error=auth_not_configured");
  }

  getLogoutUrl() {
    return "/";
  }
}

export function getAuthService(): AuthService {
  const mode = resolveAuthMode();
  if (mode === "admetos") return new AdmetosAuthService();
  if (mode === "mock") return new MockAuthService();
  if (mode === "password" || mode === "auth0") return new BetterAuthService();
  return new UnconfiguredAuthService();
}

/** End a session on the server, for workspace rules that sign people out. */
export async function revokeSessionToken(token: string): Promise<void> {
  const ctx = await (await loadAuth()).$context;
  await ctx.internalAdapter.deleteSession(token);
}
