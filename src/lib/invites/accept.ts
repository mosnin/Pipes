/**
 * The one rule for whether a workspace invite may be accepted, shared by the service, the mock
 * store and the Convex mutation (convex/app.ts acceptInvite) so they cannot disagree. Pure and
 * import-free so Convex can bundle it.
 *
 * An invite is addressed to one email address. It is accepted only by a person whose identity
 * provider says that address is theirs and verified (Admetos and Auth0 `email_verified: true`),
 * compared trimmed and case-insensitively. Nothing the client sends takes part. There is no
 * open-link or domain invite: holding the link is not enough. An invite is single-use (only a
 * pending one is accepted, and accepting marks it accepted) and lapses INVITE_TTL_MS after it is
 * made. Every refusal is the same INVITE_INVALID error an unknown token gets, so a refusal does
 * not tell anyone that an invite exists or whom it is for. The one exception is a person whose
 * own address is not verified yet (a password sign-up before they open the link Pipes emails):
 * they get EMAIL_UNVERIFIED, decided before the invite is looked up, so it says something only
 * about them.
 */

/** Invites lapse seven days after they are made. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** The single error for an unknown, used, canceled, expired or misaddressed invite. */
export const INVITE_INVALID = "Invite invalid.";

/** The refusal for a person whose own email address is not verified yet. */
export const EMAIL_UNVERIFIED = "Confirm your email address first, then accept the invite.";

/** The accepting person as their identity provider describes them, never as a client does. */
export type InviteAcceptor = { email: string; emailVerified: boolean };

export type AcceptableInvite = { status: string; email: string; expiresAt: string };

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function inviteAcceptable<T extends AcceptableInvite>(invite: T | null | undefined, acceptor: InviteAcceptor | null | undefined, now: number): invite is T {
  if (!invite || invite.status !== "pending") return false;
  const expiresAt = Date.parse(invite.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return false;
  if (!acceptor || acceptor.emailVerified !== true) return false;
  const addressedTo = normalizeEmail(invite.email);
  return addressedTo.length > 0 && addressedTo === normalizeEmail(acceptor.email);
}
