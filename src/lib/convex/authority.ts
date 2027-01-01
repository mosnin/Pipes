/** Bind work to one active membership, including its lifetime and organization.
 * Removal and re-invitation create a different membership. */
export type Authority = {
  userId: string; member: string; organization: string; level: "Admin" | "Editor";
};
// Up to 256 mounted releases, the old root and the 16-level replaced chain.
export const MAX_REVIEWED_RELEASES = 273;
export type ReviewedVersion = { id: string; state: string; rev: number };
export type DocumentGuard = { kind: string; id: string; expectedRev: number; notAfter?: number; authority?: Authority;
  admissions?: AdmissionWindow; releases?: { kind: string; versions: ReviewedVersion[] } };

export function sameRelease(workspace: string, expected: ReviewedVersion, row?: { workspaceId: string; data: unknown } | null) {
  const version = row?.data as Partial<ReviewedVersion> | undefined;
  return row?.workspaceId === workspace && expected.id === version?.id &&
    expected.rev === version.rev && expected.state === version.state;
}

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

/** Read-set for a decision that depends on the latest admissions from one parent.
 * The caller only obtains this through a trusted, workspace-scoped review.
 * The transaction reads the same bounded index range and checks order and revisions.
 */
export const ADMISSION_LIMIT = 32;
export type AdmissionWindow = { kind: string; refId: string; keys: string[] };
export function admissionKey(row: { id: string; data: unknown; updatedAt: string }) {
  return JSON.stringify([row.id, (row.data as { rev?: number } | null)?.rev ?? 0, row.updatedAt]);
}

export function stillReviewed(keys: string[], rows: Parameters<typeof admissionKey>[0][]) {
  return rows.length <= ADMISSION_LIMIT && rows.length === keys.length &&
    rows.every((row, i) => admissionKey(row) === keys[i]);
}
