import type { JWTVerifyGetKey } from "jose";

import { safeReturnTo } from "@/lib/auth/session";

import { ADMETOS_SIGN_IN_SCOPES, type AdmetosConfig } from "./config";
import { FLOW_TTL_SECONDS, SESSION_TTL_SECONDS, openFlow, openSessionCookie, seal } from "./cookies";
import { LINK_MISMATCH, type SessionRow } from "./core";
import type { LegacyProof } from "./cookies";
import {
  AdmetosError,
  authorizationUrl,
  constantTimeEqual,
  exchangeCode,
  pkceChallenge,
  randomToken,
  verifyAccessToken,
  verifyIdToken,
  verifyLogoutToken,
  type Discovery
} from "./oidc";
import type { AdmetosStore } from "./store";

/**
 * The relying-party flow, free of Next.js: start, complete, the current
 * session, and back-channel logout. Route handlers are thin wrappers that read
 * the request and write cookies, so every refusal is testable offline.
 */

/** A same-origin path, or the fallback. Refuses `//host`, `/\host` and absolute URLs. */
export function safeRelativePath(value: string | null | undefined, fallback: string): string {
  return safeReturnTo(value, fallback);
}

export async function startSignIn(opts: {
  config: AdmetosConfig;
  discovery: Discovery;
  secret: string;
  returnTo: string | null;
  selectWorkspace?: boolean;
  link?: LegacyProof;
}): Promise<{ url: string; flowCookie: string }> {
  const flow = {
    ...(opts.link ? { link: opts.link } : {}),
    state: randomToken(),
    nonce: randomToken(),
    verifier: randomToken(),
    // Never carry a private object link across organizations.
    returnTo: opts.selectWorkspace ? "/dashboard" : safeRelativePath(opts.returnTo, "/dashboard")
  };
  const flowCookie = await seal("flow", flow, opts.secret, FLOW_TTL_SECONDS);
  const url = authorizationUrl({
    endpoint: opts.discovery.authorization_endpoint,
    clientId: opts.config.clientId,
    redirectUri: opts.config.redirectUri,
    scopes: ADMETOS_SIGN_IN_SCOPES,
    state: flow.state,
    nonce: flow.nonce,
    codeChallenge: await pkceChallenge(flow.verifier),
    selectWorkspace: opts.selectWorkspace,
    resource: opts.config.audience
  });
  return { url, flowCookie };
}

export type CompleteResult =
  | { ok: true; returnTo: string; sessionCookie: string; sessionId: string; linked: boolean; orgId: string }
  | { ok: false; reason: string };

export async function completeSignIn(opts: {
  config: AdmetosConfig;
  discovery: Discovery;
  jwks: JWTVerifyGetKey;
  store: AdmetosStore;
  secret: string;
  query: URLSearchParams;
  flowCookie: string | undefined;
  confirmLegacy?: () => Promise<LegacyProof | null>;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<CompleteResult> {
  const now = opts.now ?? Date.now;
  try {
    const flow = await openFlow(opts.flowCookie, opts.secret, now());
    if (!flow) throw new AdmetosError("flow_invalid");
    const state = opts.query.get("state");
    if (!state || !constantTimeEqual(state, flow.state)) throw new AdmetosError("state_mismatch");
    if (opts.query.get("error")) throw new AdmetosError("provider_error");
    const code = opts.query.get("code");
    if (!code) throw new AdmetosError("code_missing");

    const tokens = await exchangeCode({
      tokenEndpoint: opts.discovery.token_endpoint,
      clientId: opts.config.clientId,
      clientSecret: opts.config.clientSecret,
      code,
      redirectUri: opts.config.redirectUri,
      codeVerifier: flow.verifier,
      resource: opts.config.audience,
      fetchImpl: opts.fetchImpl
    });
    const identity = await verifyIdToken(tokens.id_token, {
      jwks: opts.jwks,
      issuer: opts.config.issuer,
      clientId: opts.config.clientId,
      nonce: flow.nonce
    });
    // The access token is authoritative for the org (ADR 0002), and it must be
    // this app's (audience, at+jwt) and this person's (subject).
    const access = await verifyAccessToken(tokens.access_token, {
      jwks: opts.jwks,
      issuer: opts.config.issuer,
      audience: opts.config.audience
    });
    if (access.subject !== identity.subject) throw new AdmetosError("subject_mismatch");

    if (flow.link) {
      const current = await opts.confirmLegacy?.();
      if (!current || current.externalId !== flow.link.externalId || current.sessionId !== flow.link.sessionId) {
        throw new AdmetosError(LINK_MISMATCH);
      }
    }
    const expiresAt = now() + SESSION_TTL_SECONDS * 1000;
    const outcome = await opts.store.signIn({
      ...(flow.link ? { linkExternalId: flow.link.externalId } : {}),
      issuer: opts.config.issuer,
      subject: identity.subject,
      email: identity.email,
      emailVerified: identity.emailVerified,
      name: identity.name,
      sid: identity.sid ?? access.sid,
      org: access.org,
      expiresAt
    });
    if (!outcome.ok) throw new AdmetosError(outcome.reason);

    const sessionCookie = await seal("session", { sessionId: outcome.sessionId }, opts.secret, SESSION_TTL_SECONDS, now());
    return { ok: true, returnTo: flow.returnTo, sessionCookie, sessionId: outcome.sessionId, linked: outcome.linked, orgId: access.org.id };
  } catch (e) {
    if (e instanceof AdmetosError) return { ok: false, reason: e.reason };
    throw e;
  }
}

/** The signed-in session behind a cookie, or null when there is none or it has ended. */
export async function currentSession(opts: { store: AdmetosStore; secret: string; cookie: string | undefined }): Promise<SessionRow | null> {
  const claims = await openSessionCookie(opts.cookie, opts.secret);
  if (!claims) return null;
  return opts.store.session(claims.sessionId);
}

export type BackchannelResult = { status: 200; revoked: number } | { status: 400; reason: string };

/**
 * OIDC Back-Channel Logout 1.0: verify the logout token (signature, iss, aud,
 * typ, events claim, no nonce, at most five minutes old), refuse a replayed
 * `jti`, then end every matching session: by `sid`, else all of `sub`.
 */
export async function backchannelLogout(opts: {
  config: AdmetosConfig;
  jwks: JWTVerifyGetKey;
  store: AdmetosStore;
  logoutToken: string | null;
}): Promise<BackchannelResult> {
  if (!opts.logoutToken) return { status: 400, reason: "missing" };
  try {
    const target = await verifyLogoutToken(opts.logoutToken, {
      jwks: opts.jwks,
      issuer: opts.config.issuer,
      clientId: opts.config.clientId
    });
    const fresh = await opts.store.consumeLogoutToken({ issuer: opts.config.issuer, jti: target.jti, expiresAt: target.acceptableUntil });
    if (!fresh) return { status: 400, reason: "replay" };
    const revoked = await opts.store.revoke({ issuer: opts.config.issuer, sid: target.sid, sub: target.sub });
    return { status: 200, revoked };
  } catch (e) {
    if (e instanceof AdmetosError) return { status: 400, reason: e.reason };
    throw e;
  }
}

/** Where sign-out continues: the issuer's end-session endpoint, else null. */
export function endSessionUrl(config: AdmetosConfig, discovery: Discovery | null): string | null {
  if (!discovery?.end_session_endpoint) return null;
  const url = new URL(discovery.end_session_endpoint);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("post_logout_redirect_uri", config.postLogoutRedirectUri);
  return url.toString();
}
