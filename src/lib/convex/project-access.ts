import type { CommitAccess } from "../../domain/cloud/design-access";
import { grantStatus, issuerMatches, type GrantState, type ToolGrant } from "../../domain/permissions/grants";
import type { Principal } from "../../domain/cloud/transaction";
import { RunError } from "../../domain/runs/engine";
import { hasCapability } from "../protocol/capabilities";

type Author = {
  workspace?: { admetosOrgId?: string; admetosEndedAt?: number } | null;
  role?: string;
  issuer?: { id: string; createdAt: string };
  token?: GrantState & {
    createdAt: string; membershipId?: string;
    workspaceId: string; systemId?: string;
    createdByUserId: string; capabilities: string[]; mcp?: ToolGrant;
  } | null;
  blocked?: boolean;
  stop?: { workspaceId: string; data: unknown } | null;
};
export const denied = () => new RunError("not_allowed", "Workspace access changed. Reconnect before continuing.");

export function identity({ actorId, actorType }: Principal) {
  if (actorType === "user") return "user";
  if (actorId.startsWith("admetos:person:")) return "person";
  if (actorId.startsWith("admetos:")) return "agent";
  return "token";
}

/** Use the same live predicates on the local server and inside durable storage.
 * Callers select the membership by request workspace and acting user ID.
 */
export function requireAccess(request: Principal, { workspace, role, token, issuer, blocked, stop }: Author, {capability, tools}: CommitAccess) {
  const { workspaceId, userId, actorId } = request;
  if (!workspace || workspace.admetosEndedAt != null || !role || !["Editor", "Admin", "Owner"].includes(role)) throw denied();
  switch (identity(request)) {
    case "user":
      if (actorId !== userId) throw denied();
      break;
    case "person":
      if (!workspace.admetosOrgId || actorId !== "admetos:person:" + userId) throw denied();
      break;
    case "agent":
      if (!workspace.admetosOrgId || actorId === "admetos:" || role !== "Owner" || blocked !== false) throw denied();
      break;
    case "token":
      if (!token || !issuerMatches(token, issuer) || grantStatus(token, Date.now()) !== "active" || token.workspaceId !== workspaceId || token.systemId ||
        userId !== token.createdByUserId) throw denied();
      if (token.mcp && (token.capabilities.length || !request.mcpTool || !token.mcp.tools.includes(request.mcpTool) || !tools.includes(request.mcpTool)))
        throw denied();
      if (!hasCapability(token.mcp?.capabilities ?? token.capabilities, capability)) throw denied();
  }
  if (stop && (stop.workspaceId !== workspaceId || (stop.data as { mode?: string } | null)?.mode !== "off")) {
    throw new RunError("kill_switch", "Workspace dispatch is stopped.");
  }
}
