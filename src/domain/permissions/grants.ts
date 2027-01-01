/** Shared by REST, MCP, the Convex authorization boundary, and workspace settings.
 * A paused grant may be resumed. A revoked or expired grant can never be restored.
 * Review dates are reminders, independent of a hard expiration.
 */
export type GrantState = {
  issuerDetached?: boolean;
  expiresAt?: string;
  pausedAt?: string;
  revokedAt?: string;
  revision?: number;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewDueAt?: string;
};

/** A tool-limited grant stores no ordinary capabilities. A client or
 * server that cannot read its MCP restrictions gets no permissions. */
export type ToolGrant = { tools: string[]; capabilities: string[] };

export type TokenSummary = GrantState & {
  mcp?: ToolGrant;
  membershipId?: string;
  id: string; name: string; capabilities: string[]; systemId?: string;
  createdByUserId: string; createdAt: string; lastUsedAt?: string; tokenPreview: string;
};

export type GrantChange =
  | { action: "pause" | "resume"; revision: number }
  | { action: "review"; revision: number; days: 7 | 30 | 90 }
  | { action: "revoke" };
export type GrantRequest = { workspaceId: string; userId: string; tokenId: string; change: GrantChange };
export type GrantResult = "changed" | "unchanged" | "unavailable" | "conflict";
export const durations = [1, 7, 30, 90, 365] as const;
export const afterDays = (nowMs: number, days: number) => new Date(nowMs + days * 86_400_000).toISOString();

/** Membership row ids change on re-invitation. Historical tokens predate that
 * binding, so reject any token issued before the current membership began. */
export function issuerMatches(
  token: { membershipId?: string; createdAt: string },
  member: { id: string; createdAt: string } | undefined | null
) {
  if (!member) return false;
  return token.membershipId != null ? token.membershipId === member.id :
    Date.parse(token.createdAt) >= Date.parse(member.createdAt);
}

export function grantStatus(token: GrantState, nowMs: number) {
  if (token.revokedAt != null) return "revoked";
  if (token.issuerDetached) return "inactive";
  if (token.expiresAt != null && !(Date.parse(token.expiresAt) > nowMs)) return "expired";
  if (token.pausedAt != null) return "paused";
  return "active";
}

export function reviewDue(token: GrantState, nowMs: number) {
  return !token.reviewDueAt || !(Date.parse(token.reviewDueAt) > nowMs);
}

export function grantChange(
  token: GrantState & { workspaceId: string; capabilities: string[]; systemId?: string },
  request: GrantRequest, role: string | undefined, nowMs: number
): { result: Exclude<GrantResult, "changed"> } | { result: "changed"; patch: GrantState; metadata: string } {
  if (token.workspaceId !== request.workspaceId || (role !== "Admin" && role !== "Owner"))
    return { result: "unavailable" };
  const { change } = request;
  const at = new Date(nowMs).toISOString();
  const before = grantStatus(token, nowMs);
  const patch: GrantState = { revision: (token.revision ?? 0) + 1 };
  if (change.action === "revoke") {
    if (before === "revoked") return { result: "unchanged" };
    patch.revokedAt = at;
  } else {
    if (change.revision !== (token.revision ?? 0) || before === "expired" || before === "revoked" || before === "inactive")
      return { result: "conflict" };
    switch (change.action) {
      case "pause":
        if (before !== "active") return { result: "conflict" };
        patch.pausedAt = at;
        break;
      case "resume":
        if (before !== "paused") return { result: "conflict" };
        patch.pausedAt = undefined;
        break;
      case "review":
        if (![7, 30, 90].includes(change.days)) return { result: "conflict" };
        patch.reviewedAt = at;
        patch.reviewedBy = request.userId;
        patch.reviewDueAt = afterDays(nowMs, change.days);
        break;
      default:
        return { result: "unavailable" };
    }
  }
  return { result: "changed", patch, metadata: JSON.stringify({
    revision: patch.revision, before, after: grantStatus({ ...token, ...patch }, nowMs),
    capabilities: token.capabilities, systemId: token.systemId,
    expiresAt: token.expiresAt, reviewDueAt: patch.reviewDueAt
  }) };
}
