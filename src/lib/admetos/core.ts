/**
 * Sign in with Admetos: what happens to Pipes' own records once the tokens are
 * verified. Pure: no Next.js, no Node built-ins, no network. The same functions
 * run over the local mock store (`./store.ts`) and inside one Convex mutation
 * (`convex/admetos.ts`), so linking and revocation are decided in one place.
 *
 * Linking: on a subject's FIRST sign-in, and only then, it is linked to an
 * existing Pipes account whose email matches the verified email, and only when
 * exactly one account matches. Linking ends that account's earlier sessions and
 * revokes the agent tokens it created, so nothing issued before Admetos vouched
 * for the address outlives the link. Every later sign-in resolves by subject
 * alone; an email change at Admetos neither moves nor breaks the link.
 */

export type AdmetosRole = "owner" | "admin" | "member";
export type PipesRole = "Owner" | "Admin" | "Editor";

export type OrgClaim = { id: string; slug: string; name: string; role: AdmetosRole };

/** Admetos roles map one to one onto Pipes roles and are never widened. */
export const ROLE_FROM_ADMETOS: Record<AdmetosRole, PipesRole> = {
  owner: "Owner",
  admin: "Admin",
  member: "Editor"
};

export const ACCOUNT_LINKED_ELSEWHERE = "account_linked_elsewhere";

export type SessionRow = {
  id: string;
  issuer: string;
  subject: string;
  sid: string | null;
  externalId: string;
  email: string;
  name: string;
  workspaceId: string;
  expiresAt: number;
  revokedAt: number | null;
  createdAt: number;
};

export interface AdmetosRepo {
  findIdentity(issuer: string, subject: string): Promise<{ externalId: string } | null>;
  /** True when any Admetos identity already points at this account. */
  isLinked(externalId: string): Promise<boolean>;
  /** Existing Pipes accounts with this email, compared case-insensitively. */
  usersByEmail(email: string): Promise<Array<{ externalId: string }>>;
  insertIdentity(row: { issuer: string; subject: string; externalId: string; createdAt: number }): Promise<void>;
  /** The Pipes user id for this account, creating a bare user when there is none. */
  ensureUser(user: { externalId: string; email: string; name: string }, now: number): Promise<string>;
  /** The workspace mirroring the org, with the user's membership at the token's role. */
  syncOrg(userId: string, org: OrgClaim, now: number): Promise<string>;
  /** Ends every session of the account and revokes the agent tokens it created. */
  endAccountAccess(externalId: string, now: number): Promise<void>;
  insertSession(row: Omit<SessionRow, "id">): Promise<string>;
  getSession(id: string): Promise<SessionRow | null>;
  revokeSession(id: string, now: number): Promise<void>;
  /**
   * Revokes active sessions of the issuer: those with this `sid` when one is
   * given (and this subject, when that is given too), else every session of the subject.
   */
  revokeSessions(match: { issuer: string; sid: string | null; subject: string | null }, now: number): Promise<number>;
  /** Records a logout token id; false when it was already recorded. */
  consumeJti(row: { issuer: string; jti: string; expiresAt: number }, now: number): Promise<boolean>;
}

export type SignInInput = {
  issuer: string;
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  sid: string | null;
  org: OrgClaim;
  expiresAt: number;
};

export type SignInOutcome =
  | { ok: true; sessionId: string; externalId: string; workspaceId: string; linked: boolean }
  | { ok: false; reason: string };

/** Accounts created through Admetos get this external id. */
export function admetosExternalId(subject: string): string {
  return `admetos|${subject}`;
}

export async function signIn(repo: AdmetosRepo, input: SignInInput, now: number): Promise<SignInOutcome> {
  let externalId: string;
  let linked = false;
  const known = await repo.findIdentity(input.issuer, input.subject);
  if (known) {
    externalId = known.externalId;
  } else {
    const matches = input.emailVerified ? await repo.usersByEmail(input.email) : [];
    if (matches.length === 1) {
      externalId = matches[0].externalId;
      if (await repo.isLinked(externalId)) return { ok: false, reason: ACCOUNT_LINKED_ELSEWHERE };
      await repo.endAccountAccess(externalId, now);
      linked = true;
    } else {
      externalId = admetosExternalId(input.subject);
    }
    await repo.insertIdentity({ issuer: input.issuer, subject: input.subject, externalId, createdAt: now });
  }

  const name = input.name ?? input.email.split("@")[0];
  const userId = await repo.ensureUser({ externalId, email: input.email, name }, now);
  const workspaceId = await repo.syncOrg(userId, input.org, now);
  const sessionId = await repo.insertSession({
    issuer: input.issuer,
    subject: input.subject,
    sid: input.sid,
    externalId,
    email: input.email,
    name,
    workspaceId,
    expiresAt: input.expiresAt,
    revokedAt: null,
    createdAt: now
  });
  return { ok: true, sessionId, externalId, workspaceId, linked };
}

/** The session when it is active; null when revoked, expired or unknown. */
export async function activeSession(repo: AdmetosRepo, sessionId: string, now: number): Promise<SessionRow | null> {
  const row = await repo.getSession(sessionId);
  if (!row || row.revokedAt !== null || row.expiresAt <= now) return null;
  return row;
}

export async function endSession(repo: AdmetosRepo, sessionId: string, now: number): Promise<void> {
  await repo.revokeSession(sessionId, now);
}

/** Back-channel logout: by `sid` when the token has one, else every session of `sub`. */
export async function revoke(
  repo: AdmetosRepo,
  input: { issuer: string; sid: string | null; sub: string | null },
  now: number
): Promise<number> {
  if (!input.sid && !input.sub) return 0;
  return repo.revokeSessions({ issuer: input.issuer, sid: input.sid, subject: input.sub }, now);
}

export async function consumeLogoutToken(
  repo: AdmetosRepo,
  input: { issuer: string; jti: string; expiresAt: number },
  now: number
): Promise<boolean> {
  return repo.consumeJti(input, now);
}
