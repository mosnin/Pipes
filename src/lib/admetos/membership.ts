/**
 * Accounts' membership version (contracts `MembershipVersion`,
 * `membershipChangeApplies`). Pure.
 *
 * Accounts stamps `membershipVersion` on member.removed, member.role_changed
 * and person.erased, and on the `org` claim of every token. It grows with every
 * change to one person's membership in one org and is never reset. Events
 * arrive in any order and more than once, and a person can sign in with a token
 * minted before a change Pipes already applied. Pipes keeps the newest version
 * it applied per (issuer, org, person), keyed by the Admetos names rather than
 * a membership, so it outlives the membership and the workspace, and applies
 * nothing older (`admitMembership` on the repos in ./core.ts).
 */

/** The person a version orders: their Admetos subject in one org of one issuer. */
export type MembershipKey = { issuer: string; orgId: string; subject: string };

export type MembershipMarkRow = MembershipKey & { version: number; updatedAt: number };

/** A version as Accounts stamps it: a whole number from 1. Anything else reads as unstamped. */
export function readMembershipVersion(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

/** Not older than the newest change applied; unstamped only while nothing stamped has been applied. */
export function membershipChangeApplies(mark: number | undefined, version: number | undefined): boolean {
  if (version === undefined) return mark === undefined;
  return mark === undefined || version >= mark;
}

/**
 * `admitMembership` over a list of marks (the mock database): whether the
 * change applies, moving the mark forward when it does and is stamped.
 */
export function admitInMarks(marks: MembershipMarkRow[], key: MembershipKey, version: number | undefined, now: number): boolean {
  const row = marks.find((m) => m.issuer === key.issuer && m.orgId === key.orgId && m.subject === key.subject);
  if (!membershipChangeApplies(row?.version, version)) return false;
  if (version === undefined) return true;
  if (!row) marks.push({ ...key, version, updatedAt: now });
  else if (version > row.version) Object.assign(row, { version, updatedAt: now });
  return true;
}
