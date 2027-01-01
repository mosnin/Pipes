/**
 * Sign in with Admetos: configuration.
 *
 * On only when ADMETOS_ISSUER, ADMETOS_CLIENT_ID and ADMETOS_CLIENT_SECRET are
 * all set. Production requires the complete issuer and a durable store.
 * Local password and mock modes are available only without an Admetos client.
 *
 * Pure: reads an env source (process.env by default), so routes and tests share
 * one answer.
 */

/** This app's id in its manifest (`public/.well-known/admetos-app.json`). */
export const ADMETOS_APP_ID = "pipes";

/** `email` puts `email` + `email_verified` in the ID token; `org:read` the org. */
export const ADMETOS_SIGN_IN_SCOPES = ["openid", "profile", "email", "org:read"];

export const ADMETOS_ROUTE_BASE = "/api/auth/admetos";
export const ADMETOS_LOGIN_PATH = `${ADMETOS_ROUTE_BASE}/login`;
export const ADMETOS_SWITCH_PATH = `${ADMETOS_LOGIN_PATH}?switch=workspace`;
export const ADMETOS_CALLBACK_PATH = `${ADMETOS_ROUTE_BASE}/callback`;
export const ADMETOS_LOGOUT_PATH = `${ADMETOS_ROUTE_BASE}/logout`;
export const ADMETOS_BACKCHANNEL_PATH = `${ADMETOS_ROUTE_BASE}/backchannel-logout`;
/** Where the bus delivers the events Pipes consumes (src/lib/admetos/inbound.ts). */
export const ADMETOS_EVENTS_PATH = `${ADMETOS_ROUTE_BASE}/events`;

export type AdmetosConfig = {
  /** No trailing slash; must equal the discovery document's `issuer`. */
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** RFC 8707 resource: the audience of this app's access tokens. */
  audience: string;
  redirectUri: string;
  postLogoutRedirectUri: string;
};

type EnvSource = Record<string, string | undefined>;

export function appAudience(appId: string): string {
  return `urn:admetos:app:${appId}`;
}

/** Credentials, query strings and fragments never belong in a service base.
 * The public URL supplies the callback and must be an origin, without a path. */
export function secureServiceUrl(raw: string | undefined, originOnly = false): boolean {
  if (!raw || !raw.startsWith("https://") || /[\\\s?#]/.test(raw)) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password &&
      (!originOnly || raw.replace(/\/+$/, "") === url.origin);
  } catch { return false; }
}

export function appOrigin(source: EnvSource = process.env): string {
  return (source.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

export function admetosConfig(source: EnvSource = process.env): AdmetosConfig | null {
  const issuer = source.ADMETOS_ISSUER?.trim().replace(/\/+$/, "");
  const clientId = source.ADMETOS_CLIENT_ID?.trim();
  const clientSecret = source.ADMETOS_CLIENT_SECRET?.trim();
  if (!issuer || !clientId || !clientSecret) return null;
  const origin = appOrigin(source);
  return {
    issuer,
    clientId,
    clientSecret,
    audience: appAudience(ADMETOS_APP_ID),
    redirectUri: `${origin}${ADMETOS_CALLBACK_PATH}`,
    postLogoutRedirectUri: `${origin}/`
  };
}

/** An incomplete rollout must never silently select a different identity provider. */
export function requiresAdmetos(source: EnvSource = process.env): boolean {
  return source.NODE_ENV === "production" || source.VERCEL_ENV === "production" ||
    [source.ADMETOS_ISSUER, source.ADMETOS_CLIENT_ID, source.ADMETOS_CLIENT_SECRET].some((v) => Boolean(v?.trim()));
}

export function isAdmetosEnabled(source: EnvSource = process.env): boolean {
  return admetosConfig(source) !== null;
}

/** Public client endpoint. Accounts and standalone gateway deployments can have different origins. */
export function gatewayBase(source: EnvSource = process.env): string {
  const explicit = source.ADMETOS_MCP_BASE_URL?.trim();
  if (!explicit) return "https://admetos.si/mcp";
  const url = new URL(explicit);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("ADMETOS_MCP_BASE_URL must be an HTTPS endpoint without credentials, query or fragment.");
  }
  return url.href.replace(/\/+$/, "");
}
