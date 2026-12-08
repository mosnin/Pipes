/**
 * Who a person is when they grade an agent's work (Admetos ADR 0061): one human is one grader in
 * every product, so Admetos can join their corrections.
 *
 * - Linked to Admetos (signed in with Admetos, or linked to an existing account at their first
 *   Admetos sign-in): their Admetos subject, read from `admetos_identities`, never from a request.
 * - Not linked: Pipes' own URN for them, `urn:admetos:pipes:member:<user id>`, which says plainly
 *   that only Pipes can resolve it.
 *
 * Mirrors `personGrader` in @admetos/contracts.
 */

/** An Admetos person subject (contract `UserId`). */
const ADMETOS_SUBJECT = /^usr_[A-Za-z0-9]{8,64}$/;
const LOCAL_ID = /^[A-Za-z0-9._~-]{1,128}$/;

/** The grader id for a person: the linked Admetos subject, else Pipes' member URN; null when neither can be formed. */
export function personGrader(userId: string, subject: string | null | undefined): string | null {
  if (subject && ADMETOS_SUBJECT.test(subject)) return subject;
  return LOCAL_ID.test(userId) ? `urn:admetos:pipes:member:${userId}` : null;
}

/** The subject a user's stored identity links name for this issuer: none when unlinked or erased. */
export function linkedSubject(rows: ReadonlyArray<{ issuer: string; subject: string; erasedAt?: number | null }>, issuer: string): string | null {
  const row = rows.find((r) => r.issuer === issuer && (r.erasedAt === undefined || r.erasedAt === null));
  return row && ADMETOS_SUBJECT.test(row.subject) ? row.subject : null;
}
