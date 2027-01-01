/**
 * Sign in with Admetos: what happens to Pipes' own records once the tokens are
 * verified. Pure: no Next.js, no Node built-ins, no network. The same functions
 * run over the local mock store (`./store.ts`) and inside one Convex mutation
 * (`convex/admetos.ts`), so linking and revocation are decided in one place.
 *
 * A first sign-in can only link a verified unique email after the same active
 * legacy session confirmed the link before and after OIDC. Earlier access ends
 * as the link is written. This ends prior Fabric1 sessions and
 * revokes the agent tokens it created, so nothing issued before Admetos vouched
 * for the address outlives the link. Every later sign-in resolves by subject
 * alone; an email change at Admetos neither moves nor breaks the link.
 */

import type { MembershipKey } from "./membership";

export type AdmetosRole = "owner" | "admin" | "member";
export type PipesRole = "Owner" | "Admin" | "Editor";

export type OrgClaim = {
  id: string;
  slug: string;
  name: string;
  role: AdmetosRole;
  /** Accounts' membership version (./membership.ts), when stamped. */
  membershipVersion?: number;
};

/** Admetos roles map one to one onto Pipes roles and are never widened. */
export const ROLE_FROM_ADMETOS: Record<AdmetosRole, PipesRole> = {
  owner: "Owner",
  admin: "Admin",
  member: "Editor"
};

export const LINK_REQUIRED = "account_link_required";
export const LINK_MISMATCH = "account_link_mismatch";
export const ACCOUNT_LINKED_ELSEWHERE = "account_linked_elsewhere";
/** The subject deleted their Admetos account (person.erased): never signed in again. */
export const ACCOUNT_ERASED = "account_erased";
/**
 * The token was minted before a membership change Pipes already applied, or
 * carries no version after a stamped one: its role could undo that change.
 */
export const MEMBERSHIP_STALE = "membership_stale";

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
  /** Verified Accounts slug for displaying the organization gateway. Never an authorization key. */
  orgSlug?: string;
  expiresAt: number;
  revokedAt: number | null;
  createdAt: number;
};

export interface AdmetosRepo {
  /** `erasedAt` is set once person.erased named the subject. */
  findIdentity(issuer: string, subject: string): Promise<{ externalId: string; erasedAt?: number } | null>;
  /** True when any Admetos identity already points at this account. */
  isLinked(externalId: string): Promise<boolean>;
  /** Existing Pipes accounts with this email, compared case-insensitively. */
  usersByEmail(email: string): Promise<Array<{ externalId: string }>>;
  insertIdentity(row: { issuer: string; subject: string; externalId: string; createdAt: number }): Promise<void>;
  /** The Pipes user id for this account, creating a bare user when there is none. */
  ensureUser(user: { externalId: string; email: string; name: string }, now: number): Promise<string>;
  /**
   * The workspace mirroring the org, with the user's membership at the token's
   * role. A sign-in naming the org is Accounts saying Pipes is in use there
   * again, so it lifts the end an uninstall left.
   */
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
  /**
   * Whether a change at this membership version applies for this person in
   * this org, moving the mark to it when it does (./membership.ts). Writes
   * nothing when it does not.
   */
  admitMembership(key: MembershipKey, version: number | undefined, now: number): Promise<boolean>;
}

export type SignInInput = {
  /** Server-derived from a verified, active prior session. Never accepted from an HTTP body. */
  linkExternalId?: string;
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
  // First, so a token minted before a removal Pipes applied writes nothing.
  const key = { issuer: input.issuer, orgId: input.org.id, subject: input.subject };
  if (!(await repo.admitMembership(key, input.org.membershipVersion, now))) return { ok: false, reason: MEMBERSHIP_STALE };
  let externalId: string;
  let linked = false;
  const known = await repo.findIdentity(input.issuer, input.subject);
  // Refused before anything is written: no membership comes back, and no
  // session row holds their name or email again.
  if (known?.erasedAt !== undefined) return { ok: false, reason: ACCOUNT_ERASED };
  if (known) {
    if (input.linkExternalId && known.externalId !== input.linkExternalId) return { ok: false, reason: LINK_MISMATCH };
    externalId = known.externalId;
  } else {
    const matches = input.emailVerified ? await repo.usersByEmail(input.email) : [];
    if (input.linkExternalId && (matches.length !== 1 || matches[0].externalId !== input.linkExternalId)) {
      return { ok: false, reason: LINK_MISMATCH };
    }
    if (matches.length === 1) {
      externalId = matches[0].externalId;
      if (await repo.isLinked(externalId)) return { ok: false, reason: ACCOUNT_LINKED_ELSEWHERE };
      if (!input.linkExternalId) return { ok: false, reason: LINK_REQUIRED };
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
    orgSlug: input.org.slug,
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

export type AgentBlockReason = "revoked" | "govern_deleted" | "govern_status";

/** What one consumed event asks (`lifecycleChange` in ./inbound.ts), or null to acknowledge and ignore. */
export type MemberEventChange =
  | { kind: "removed"; subject: string; role: AdmetosRole; reason: "removed" | "left"; membershipVersion?: number }
  | { kind: "role_changed"; subject: string; role: AdmetosRole; membershipVersion?: number }
  | { kind: "erased"; subject: string; membershipVersion?: number }
  | { kind: "org_ended"; reason: "installation_removed" | "organization_deleted" }
  | { kind: "agent_stopped"; agentId: string; block: AgentBlockReason; at: number | null }
  | { kind: "agent_active"; agentId: string; at: number | null };

export type AgentBlockRow = { orgId: string; agentId: string; reason: AgentBlockReason; at: number };

/** Why an Admetos agent token is refused before it acts (see `agentWorkspace` in ./store.ts). */
export type AgentWorkspace =
  | { ok: true; workspace: { id: string; ownerId: string } }
  | { ok: false; reason: "no_workspace" | "ended" | "agent_blocked" };

export type MemberEventInput = { issuer: string; orgId: string; eventId: string; type: string; change: MemberEventChange | null };
export type MemberEventResult = { outcome: "applied" | "duplicate" | "no_member" | "ignored"; sessions?: number; tokens?: number; erased?: boolean };

/** The name an erased person's work shows. */
export const FORMER_MEMBER = "Former member";

export interface AdmetosMemberRepo {
  /** Records (org, event id); false when it was already recorded. Same transaction as the change. */
  recordInboundEvent(row: { orgId: string; eventId: string; type: string }, now: number): Promise<boolean>;
  findIdentity(issuer: string, subject: string): Promise<{ externalId: string; erasedAt?: number } | null>;
  /** Marks the identity erased; false when it already was, or there is none. */
  markErased(issuer: string, subject: string, now: number): Promise<boolean>;
  /** Revokes every active Admetos session of the subject, in every workspace. */
  revokeSubjectSessions(match: { issuer: string; subject: string }, now: number): Promise<number>;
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
  audit(row: { workspaceId: string; action: string; targetType?: string; targetId: string; metadata: string }, now: number): Promise<void>;
  /** Marks the workspace ended (Pipes uninstalled, or the org deleted); false when it already was. */
  endWorkspace(workspaceId: string, now: number): Promise<boolean>;
  /** Revokes every active Admetos session opened in the workspace. */
  revokeAllWorkspaceSessions(workspaceId: string, now: number): Promise<number>;
  /** The users holding a membership of the workspace. */
  memberIds(workspaceId: string): Promise<string[]>;
  agentBlock(orgId: string, agentId: string): Promise<AgentBlockRow | null>;
  putAgentBlock(row: AgentBlockRow): Promise<void>;
  liftAgentBlock(orgId: string, agentId: string): Promise<void>;
  /**
   * person.erased, in this workspace: the email on their feedback is dropped,
   * pending invites to their address are canceled and their presence on its
   * systems goes. Returns rows changed.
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
  /**
   * Whether a change at this membership version applies for this person in
   * this org, moving the mark to it when it does (./membership.ts). Writes
   * nothing when it does not.
   */
  admitMembership(key: MembershipKey, version: number | undefined, now: number): Promise<boolean>;
}

/** The actor recorded for a change Admetos Accounts made. */
export const ACCOUNTS_ACTOR_ID = "admetos:accounts";

/**
 * Applies one consumed event, or nothing when (org, event id) was seen
 * before. The org's end and agent events are `endOrg` and `applyAgentChange`
 * below; the rest are about one member. Only the workspace mirroring the event's org is touched, and only the
 * person the event names, found by their Admetos identity (issuer and subject).
 *
 * Order: a removal or role change older than the newest membership version
 * applied for the person in the org (./membership.ts), or unstamped after a
 * stamped one, is ignored, and the mark it leaves refuses a sign-in with an
 * older token (MEMBERSHIP_STALE). An erasure applies whatever its version.
 *
 * removed: their membership there ends, with every Admetos session they opened
 * in that workspace and every agent token they created there. Their identity
 * and account stay, so signing in through another org still works.
 * role_changed: an existing membership there gets the role signing in would
 * give (ROLE_FROM_ADMETOS). It never creates a membership.
 * erased (they deleted their Admetos account): the first such event, from any
 * org, marks their identity so `signIn` refuses them and ends every Admetos
 * session of theirs; then the removal above, whichever of
 * the two arrives first, then their personal data in that workspace goes, and
 * once they hold no membership in an org's workspace or anyone else's, the
 * account is erased. Work they authored keeps its author id and shows
 * FORMER_MEMBER; their own personal workspace stays.
 */
export async function applyMemberEvent(repo: AdmetosMemberRepo, input: MemberEventInput, now: number): Promise<MemberEventResult> {
  if (!(await repo.recordInboundEvent({ orgId: input.orgId, eventId: input.eventId, type: input.type.slice(0, 200) }, now))) return { outcome: "duplicate" };
  const change = input.change;
  if (!change) return { outcome: "ignored" };
  if (change.kind === "org_ended") return endOrg(repo, input, change.reason, now);
  if (change.kind === "agent_stopped" || change.kind === "agent_active") return applyAgentChange(repo, input, change, now);
  // Before any lookup, so the mark moves even with no workspace or person here
  // yet. A change older than one already applied (or unstamped after a stamped
  // one) is ignored; an erasure applies whatever its version.
  const admitted = await repo.admitMembership({ issuer: input.issuer, orgId: input.orgId, subject: change.subject }, change.membershipVersion, now);
  if (!admitted && change.kind !== "erased") return { outcome: "ignored" };
  // An erasure is marked first, whatever else this event finds: from here on
  // the subject is refused at sign-in, and every session of theirs ends.
  const marked = change.kind === "erased" && (await repo.markErased(input.issuer, change.subject, now));
  const endedEverywhere = marked ? await repo.revokeSubjectSessions({ issuer: input.issuer, subject: change.subject }, now) : 0;
  const identity = await repo.findIdentity(input.issuer, change.subject);
  const workspace = await repo.workspaceForOrg(input.orgId);
  const userId = identity ? await repo.userIdOf(identity.externalId) : null;
  if (!workspace || !userId) return { outcome: marked ? "applied" : "no_member" };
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
  if (!removed && changed === 0 && !erased && !marked) return { outcome: "no_member" };
  if (erased) await repo.eraseAccount(identity!.externalId, userId, now);
  await repo.audit({ workspaceId: workspace.id, action: "person.erased", targetId: userId, metadata: JSON.stringify({ via: "admetos_accounts", account: erased, rows: changed, sessionsEnded: endedEverywhere, eventId: input.eventId }) }, now);
  return { outcome: "applied", sessions, tokens, erased };
}

/**
 * Pipes removed from the org, or the org deleted. Every Admetos session opened
 * in the workspace ends and the workspace is marked, so an agent token for the
 * org is refused until a sign-in names the org again. A deleted org also loses
 * every membership, each with the agent tokens its member made there, as
 * member.removed ends one. Pipes protocol tokens of members who stay are
 * Pipes' own and stay. The workspace's records stay.
 */
async function endOrg(repo: AdmetosMemberRepo, input: MemberEventInput, reason: "installation_removed" | "organization_deleted", now: number): Promise<MemberEventResult> {
  const workspace = await repo.workspaceForOrg(input.orgId);
  if (!workspace) return { outcome: "no_member" };
  const ended = await repo.endWorkspace(workspace.id, now);
  const sessions = await repo.revokeAllWorkspaceSessions(workspace.id, now);
  let tokens = 0;
  let members = 0;
  if (reason === "organization_deleted") {
    for (const userId of await repo.memberIds(workspace.id)) {
      await repo.removeMembership(workspace.id, userId);
      tokens += await repo.revokeCreatedTokens(workspace.id, userId, now);
      members += 1;
    }
  }
  if (!ended && sessions === 0 && members === 0) return { outcome: "no_member" };
  const action = reason === "organization_deleted" ? "organization.deleted" : "installation.removed";
  await repo.audit({ workspaceId: workspace.id, action, targetType: "workspace", targetId: workspace.id, metadata: JSON.stringify({ via: "admetos_accounts", sessions, members, tokens, eventId: input.eventId }) }, now);
  return { outcome: "applied", sessions, tokens };
}

const PERMANENT: readonly AgentBlockReason[] = ["revoked", "govern_deleted"];

/**
 * An agent's tokens for the org are refused from now on (`agentWorkspace`).
 * Revoked or deleted is for good and is never softened. A Govern status other
 * than active holds until Govern says active again; an older status never
 * overrides a newer one, so a reordered pair cannot leave the wrong state.
 * Pipes never stops an agent for reasons of its own, so Govern's active lifts
 * the one block Govern's status put on, and nothing else.
 */
async function applyAgentChange(
  repo: AdmetosMemberRepo,
  input: MemberEventInput,
  change: Extract<MemberEventChange, { kind: "agent_stopped" | "agent_active" }>,
  now: number
): Promise<MemberEventResult> {
  const at = change.at ?? now;
  const block = await repo.agentBlock(input.orgId, change.agentId);
  let action: string;
  if (change.kind === "agent_active") {
    if (!block || block.reason !== "govern_status" || block.at > at) return { outcome: "no_member" };
    await repo.liftAgentBlock(input.orgId, change.agentId);
    action = "agent.unblocked";
  } else {
    if (block && PERMANENT.includes(block.reason)) return { outcome: "no_member" };
    if (block && change.block === "govern_status" && block.at > at) return { outcome: "no_member" };
    await repo.putAgentBlock({ orgId: input.orgId, agentId: change.agentId, reason: change.block, at });
    action = "agent.blocked";
  }
  const workspace = await repo.workspaceForOrg(input.orgId);
  if (workspace) {
    await repo.audit({ workspaceId: workspace.id, action, targetType: "agent", targetId: change.agentId, metadata: JSON.stringify({ via: input.type.startsWith("com.admetos.govern.") ? "admetos_govern" : "admetos_accounts", reason: change.kind === "agent_active" ? "active" : change.block, eventId: input.eventId }) }, now);
  }
  return { outcome: "applied" };
}
