/** Bind work to one active membership, including its lifetime and organization.
 * Removal and re-invitation create a different membership. */
export type Authority = {
  userId: string; member: string; organization: string; level: "Admin" | "Editor";
};
export type DocumentGuard = { kind: string; id: string; expectedRev: number; notAfter?: number; authority?: Authority };

export function authorityFor(
  workspace: { ownerId: string; admetosOrgId?: string; admetosEndedAt?: number } | null | undefined,
  member: { id: string; role: string; userId: string } | null | undefined,
  level: Authority["level"], userId?: string
): Authority | null {
  if (!workspace || workspace.admetosEndedAt != null || !member) return null;
  // Only pre-existing installations without a named approver use the workspace owner's grant.
  if (userId == null && (workspace.ownerId !== member.userId || member.role !== "Owner")) return null;
  if (userId != null && userId !== member.userId) return null;
  if (member.role !== "Owner" && member.role !== "Admin" && !(level === "Editor" && member.role === "Editor")) return null;
  return { userId: member.userId, member: member.id, organization: workspace.admetosOrgId ?? "", level };
}

export function matchesAuthority(actual: Authority | null, expected: Authority): boolean {
  return !!actual && actual.userId === expected.userId && actual.member === expected.member &&
    actual.organization === expected.organization && actual.level === expected.level;
}
