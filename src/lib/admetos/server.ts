import type { JWTVerifyGetKey } from "jose";

import { serverSecretFrom } from "@/lib/convex/serverSecret";

import { admetosConfig, appOrigin, secureServiceUrl, type AdmetosConfig } from "./config";
import { MIN_SECRET_LENGTH } from "./cookies";
import { AdmetosError, discover, remoteJwks, type Discovery } from "./oidc";
import { convexAdmetosStore, mockAdmetosStore, type AdmetosStore } from "./store";

/**
 * Production wiring. "off" when Admetos is not configured; "unavailable" when
 * it is configured but cannot work (missing secret, issuer unreachable), so
 * every route fails closed instead of falling back to Auth0 or mock sign-in.
 */

type EnvSource = Record<string, string | undefined>;

export type SessionDeps = { config: AdmetosConfig; secret: string; store: AdmetosStore };
export type AdmetosRuntime = SessionDeps & { discovery: Discovery; jwks: JWTVerifyGetKey };

export type Result<T> = { status: "off" } | { status: "unavailable"; reason: string } | { status: "ready"; value: T };

/** Provider mode keeps sign-ins in Convex; mock mode in the local mock database. */
function usesConvex(source: EnvSource): boolean {
  return source.PIPES_USE_MOCKS === "false" && Boolean(source.CONVEX_URL?.trim());
}

/** Where Admetos records live, whatever else is configured: Convex in provider mode, else the mock database. */
export function admetosStore(source: EnvSource = process.env): AdmetosStore {
  return usesConvex(source) ? convexAdmetosStore() : mockAdmetosStore();
}

/** What reading a session needs: no network beyond the store. */
export function admetosSessionDeps(source: EnvSource = process.env): Result<SessionDeps> {
  const config = admetosConfig(source);
  if (!config) return { status: "off" };
  if (source.NODE_ENV === "production" || source.VERCEL_ENV === "production") {
    if (!usesConvex(source)) return { status: "unavailable", reason: "durable_store_required" };
    if (!secureServiceUrl(config.issuer) || !secureServiceUrl(appOrigin(source), true) || !secureServiceUrl(source.CONVEX_URL)) {
      return { status: "unavailable", reason: "secure_origin_required" };
    }
  }
  const secret = source.ADMETOS_SESSION_SECRET?.trim() ?? "";
  if (secret.length < MIN_SECRET_LENGTH) return { status: "unavailable", reason: "session_secret_missing" };
  if (usesConvex(source)) {
    if (!serverSecretFrom(source)) return { status: "unavailable", reason: "convex_secret_missing" };
    return { status: "ready", value: { config, secret, store: convexAdmetosStore() } };
  }
  return { status: "ready", value: { config, secret, store: mockAdmetosStore() } };
}

/** Everything the sign-in and back-channel routes need, including the issuer's keys. */
export async function admetosRuntime(source: EnvSource = process.env): Promise<Result<AdmetosRuntime>> {
  const deps = admetosSessionDeps(source);
  if (deps.status !== "ready") return deps;
  try {
    const discovery = await discover(deps.value.config.issuer);
    return { status: "ready", value: { ...deps.value, discovery, jwks: remoteJwks(discovery.jwks_uri) } };
  } catch (e) {
    return { status: "unavailable", reason: e instanceof AdmetosError ? e.reason : "discovery_failed" };
  }
}

/** Refusals are logged with a reason code, never with token contents. */
export function logAdmetos(event: string, reason: string): void {
  console.warn(`[admetos] ${event}: ${reason}`);
}
