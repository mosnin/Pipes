import type { AdmetosMemberRepo } from "./core";
import { membershipChangeApplies, type MembershipKey } from "./membership";

export type PersonExchange = MembershipKey & { version?: number };
export type PersonAccess = { userId: string; workspaceId: string; canWrite: boolean } | null;

/** Resolve an exchanged token without provisioning, changing roles or advancing the membership mark. */
export async function personAccess(
  repo: Pick<AdmetosMemberRepo, "findIdentity" | "userIdOf" | "membershipRole">,
  key: PersonExchange,
  workspaceId: string,
  mark: number | undefined
): Promise<PersonAccess> {
  if (!membershipChangeApplies(mark, key.version)) return null;
  const identity = await repo.findIdentity(key.issuer, key.subject);
  if (!identity || identity.erasedAt !== undefined) return null;
  const userId = await repo.userIdOf(identity.externalId);
  if (!userId) return null;
  const role = await repo.membershipRole(workspaceId, userId);
  if (!role || !["Viewer", "Commenter", "Editor", "Admin", "Owner"].includes(role)) return null;
  return { workspaceId, userId, canWrite: ["Editor", "Admin", "Owner"].includes(role) };
}
