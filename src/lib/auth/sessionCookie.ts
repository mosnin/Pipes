import { MIN_SECRET_LENGTH, openSealed, seal } from "@/lib/admetos/cookies";

/**
 * The Auth0 session cookie (`pipes_session`), sealed with AES-256-GCM under
 * PIPES_SESSION_SECRET (the same sealing as the Admetos cookies, kind "user").
 * It used to be unsigned base64 JSON, which anyone could forge; those values,
 * and anything tampered, expired or sealed under another secret, open to null.
 */

export const LEGACY_SESSION_COOKIE = "pipes_session";
export const LEGACY_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

/** `emailVerified` is Auth0's `email_verified`; cookies sealed before it was recorded read as false. */
export type SessionUser = { externalId: string; email: string; emailVerified: boolean; name: string };

type EnvSource = Record<string, string | undefined>;

/** The cookie secret, or null when unset or too short: then no session is read or written. */
export function sessionSecretFrom(source: EnvSource): string | null {
  const value = source.PIPES_SESSION_SECRET?.trim() ?? "";
  return value.length >= MIN_SECRET_LENGTH ? value : null;
}

export function sealSessionUser(user: SessionUser, secret: string, now = Date.now()): Promise<string> {
  return seal("user", { externalId: user.externalId, email: user.email, emailVerified: user.emailVerified === true, name: user.name }, secret, LEGACY_SESSION_TTL_SECONDS, now);
}

export async function openSessionUser(value: string | undefined, secret: string | null, now = Date.now()): Promise<SessionUser | null> {
  if (!secret) return null;
  const v = await openSealed("user", value, secret, now);
  if (!v) return null;
  const { externalId, email, emailVerified, name } = v;
  if (typeof externalId !== "string" || !externalId || typeof email !== "string" || typeof name !== "string") return null;
  return { externalId, email, emailVerified: emailVerified === true, name };
}
