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
  /** The ID token's `email_verified: true`; rows stored before it was recorded read as false. */
  emailVerified: boolean;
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
    emailVerified: input.emailVerified === true,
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

// ── Leaving an org (Accounts' member events; docs/admetos.md) ────────────

/** What one Accounts member event asks (`memberChange` in ./inbound.ts), or null to acknowledge and ignore. */
export type MemberEventChange =
  | { kind: "removed"; subject: string; role: AdmetosRole; reason: "removed" | "left" }
  | { kind: "role_changed"; subject: string; role: AdmetosRole }
  | { kind: "erased"; subject: string };

export type MemberEventInput = { issuer: string; orgId: string; eventId: string; type: string; change: MemberEventChange | null };
export type MemberEventResult = { outcome: "applied" | "duplicate" | "no_member" | "ignored"; sessions?: number; tokens?: number; erased?: boolean };

/** The name an erased person's work shows. */
export const FORMER_MEMBER = "Former member";

export interface AdmetosMemberRepo {
  /** Records (org, event id); false when it was already recorded. Same transaction as the change. */
  recordInboundEvent(row: { orgId: string; eventId: string; type: string }, now: number): Promise<boolean>;
  findIdentity(issuer: string, subject: string): Promise<{ externalId: string } | null>;
  userIdOf(externalId: string): Promise<string | null>;
  /** The workspace that mirrors the org. */
  workspaceForOrg(orgId: string): Promise<{ id: string } | null>;
  membershipRole(workspaceId: string, userId: string): Promise<PipesRole | null>;
  setMembershipRole(workspaceId: string, userId: string, role: PipesRole, now: number): Promise<void>;
  removeMembership(workspaceId: string, userId: string): Promise<void>;
  /** Revokes the subject's active Admetos sessions opened in this workspace. */
  revokeWorkspaceSessions(match: { issuer: string; subject: string; workspaceId: string }, now: number): Promise<number>;
  /** Revokes the agent tokens this user created in this workspace. */
  revokeCreatedTokens(workspaceId: string, userId: string, now: number): Promise<number>;
  audit(row: { workspaceId: string; action: string; targetId: string; metadata: string }, now: number): Promise<void>;
  /**
   * person.erased, in this workspace: the email on their feedback is dropped
   * and pending invites to their address are canceled. Returns rows changed.
   */
  eraseInWorkspace(workspaceId: string, userId: string, now: number): Promise<number>;
  /** Memberships they still hold in an org's workspace or in someone else's (their own personal workspace does not count). */
  sharedMemberships(userId: string): Promise<number>;
  /**
   * person.erased, once no shared membership is left: the account is named
   * FORMER_MEMBER with no email, every Admetos session ends and is scrubbed of
   * their name and email, and every agent token they created is revoked.
   */
  eraseAccount(externalId: string, userId: string, now: number): Promise<void>;
}

/** The actor recorded for a change Admetos Accounts made. */
export const ACCOUNTS_ACTOR_ID = "admetos:accounts";

/**
 * Applies one Accounts member event, or nothing when (org, event id) was seen
 * before. Only the workspace mirroring the event's org is touched, and only the
 * person the event names, found by their Admetos identity (issuer and subject).
 *
 * removed: their membership there ends, with every Admetos session they opened
 * in that workspace and every agent token they created there. Their identity
 * and account stay, so signing in through another org still works.
 * role_changed: an existing membership there gets the role signing in would
 * give (ROLE_FROM_ADMETOS). It never creates a membership.
 * erased (they deleted their Admetos account): the removal above, whichever of
 * the two arrives first, then their personal data in that workspace goes, and
 * once they hold no membership in an org's workspace or anyone else's, the
 * account is erased. Work they authored keeps its author id and shows
 * FORMER_MEMBER; their own personal workspace stays.
 */
export async function applyMemberEvent(repo: AdmetosMemberRepo, input: MemberEventInput, now: number): Promise<MemberEventResult> {
  if (!(await repo.recordInboundEvent({ orgId: input.orgId, eventId: input.eventId, type: input.type.slice(0, 200) }, now))) return { outcome: "duplicate" };
  const change = input.change;
  if (!change) return { outcome: "ignored" };
  const identity = await repo.findIdentity(input.issuer, change.subject);
  const workspace = await repo.workspaceForOrg(input.orgId);
  const userId = identity ? await repo.userIdOf(identity.externalId) : null;
  if (!workspace || !userId) return { outcome: "no_member" };
  const current = await repo.membershipRole(workspace.id, userId);

  if (change.kind === "role_changed") {
    const role = ROLE_FROM_ADMETOS[change.role];
    if (!current || current === role) return { outcome: "no_member" };
    await repo.setMembershipRole(workspace.id, userId, role, now);
    await repo.audit({ workspaceId: workspace.id, action: "member.role_changed", targetId: userId, metadata: JSON.stringify({ via: "admetos_accounts", from: current, to: role, eventId: input.eventId }) }, now);
    return { outcome: "applied" };
  }

  if (current) await repo.removeMembership(workspace.id, userId);
  const sessions = await repo.revokeWorkspaceSessions({ issuer: input.issuer, subject: change.subject, workspaceId: workspace.id }, now);
  const tokens = await repo.revokeCreatedTokens(workspace.id, userId, now);
  const reason = change.kind === "erased" ? "erased" : change.reason;
  const removed = Boolean(current) || sessions > 0 || tokens > 0;
  if (removed) await repo.audit({ workspaceId: workspace.id, action: "member.removed", targetId: userId, metadata: JSON.stringify({ via: "admetos_accounts", reason, role: current, sessions, tokens, eventId: input.eventId }) }, now);
  if (change.kind !== "erased") return removed ? { outcome: "applied", sessions, tokens } : { outcome: "no_member" };

  const changed = await repo.eraseInWorkspace(workspace.id, userId, now);
  const erased = (await repo.sharedMemberships(userId)) === 0;
  if (!removed && changed === 0 && !erased) return { outcome: "no_member" };
  if (erased) await repo.eraseAccount(identity!.externalId, userId, now);
  await repo.audit({ workspaceId: workspace.id, action: "person.erased", targetId: userId, metadata: JSON.stringify({ via: "admetos_accounts", account: erased, rows: changed, eventId: input.eventId }) }, now);
  return { outcome: "applied", sessions, tokens, erased };
}
