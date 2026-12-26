import { createBoundedServices } from "@/domain/services/bounded";
import type { AppContext } from "@/lib/repositories/contracts";
import type { RepositorySet } from "@/lib/repositories/contracts";
import { createUsageService } from "@/domain/usage/service";
import { getEntitlements } from "@/domain/templates/plans";
import { hashAgentToken, hasCapability, type AgentCapability } from "@/lib/protocol/tokens";
import { getRepositories, getServerApp } from "@/lib/composition/server";
import { ProtocolError } from "@/lib/protocol/errors";
import { AgentTokenError, looksLikeJwt, verifyGatewayToken, capabilitiesFor, type VerifiedAgent } from "@/lib/admetos/agent-token";
import { admetosRuntime, logAdmetos } from "@/lib/admetos/server";

const createRepositories = getRepositories;
const ROLE_RANK: Record<string, number> = { Viewer: 0, Commenter: 1, Editor: 2, Admin: 3, Owner: 4 };

function readBearer(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim();
}

export async function getProtocolContext(request: Request): Promise<{ ctx: AppContext; services: ReturnType<typeof createBoundedServices>; repositories: RepositorySet }> {
  const bearer = readBearer(request);
  if (!bearer) {
    return getServerApp();
  }
  const repositories = createRepositories();
  if (looksLikeJwt(bearer)) return { ctx: await admetosBearerContext(bearer, repositories), services: createBoundedServices(repositories), repositories };
  const token = await repositories.agentTokens.findByHash(hashAgentToken(bearer));
  if (!token || token.revokedAt) throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
  // A token acts for the person who issued it: it stops working when they leave
  // the workspace, and never acts above their role (capped at Editor).
  const creator = (await repositories.memberships.list(token.workspaceId)).find((m) => m.userId === token.createdByUserId);
  if (!creator) throw new ProtocolError("AUTH_INVALID", "This token's creator is no longer in the workspace.", 401);
  const role = (ROLE_RANK[creator.role] ?? 0) < ROLE_RANK.Editor ? creator.role : "Editor";
  await repositories.agentTokens.touchLastUsed(token.id);
  // Meter token-authenticated calls (the MCP endpoint meters its own tool calls separately).
  if (!new URL(request.url).pathname.startsWith("/api/mcp")) {
    await createUsageService(repositories).record(token.workspaceId, "api_call", { actorType: "agent" }).catch(() => undefined);
  }
  const plan = await repositories.entitlements.getPlan(token.workspaceId);
  if (!getEntitlements(plan).apiMcpAccess) throw new ProtocolError("PLAN_REQUIRED", "API and MCP access start on the Pro plan.", 403);
  const ctx: AppContext = {
    userId: token.createdByUserId,
    workspaceId: token.workspaceId,
    role,
    plan,
    actorType: "agent",
    actorId: token.id,
    capabilities: token.capabilities,
    systemScope: token.systemId
  };
  return { ctx, services: createBoundedServices(repositories), repositories };
}

const AGENT_REFUSALS = {
  no_workspace: "No workspace mirrors this organization.",
  ended: "Pipes is not installed in this organization.",
  agent_blocked: "This agent was stopped in Admetos."
} as const;

/**
 * An agent Govern verified, acting with an Admetos agent token (docs/admetos.md "Agent tokens"). It
 * acts in the workspace that mirrors its org, with the capabilities its scopes grant, and is recorded
 * as `admetos:<agent id>`. Without Admetos configured, for an org no workspace mirrors, once Pipes was
 * removed from the org or the org deleted, or for an agent Admetos revoked or stopped, it is refused.
 */
async function admetosBearerContext(bearer: string, repositories: ReturnType<typeof createRepositories>): Promise<AppContext> {
  const runtime = await admetosRuntime();
  if (runtime.status !== "ready") throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
  let verified;
  try {
    verified = await verifyGatewayToken(bearer, { jwks: runtime.value.jwks, issuer: runtime.value.config.issuer });
  } catch (error) {
    logAdmetos("agent token refused", error instanceof AgentTokenError ? error.reason : "error");
    throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
  }
  if ("subject" in verified) {
    const member = await runtime.value.store.personWorkspace({
      issuer: runtime.value.config.issuer,
      orgId: verified.orgId,
      subject: verified.subject,
      ...(verified.membershipVersion ? { version: verified.membershipVersion } : {})
    });
    if (!member) throw new ProtocolError("PERMISSION_DENIED", "Sign in to Fabric1 with an active organization membership.", 403);
    const plan = await repositories.entitlements.getPlan(member.workspaceId);
    if (!getEntitlements(plan).apiMcpAccess) throw new ProtocolError("PLAN_REQUIRED", "API and MCP access start on the Pro plan.", 403);
    const canWrite = member.canWrite && verified.canWrite;
    const capabilities = canWrite ? verified.capabilities : capabilitiesFor(verified.scopes.filter((s) => s === "context:read"));
    if (!capabilities.length) throw new ProtocolError("PERMISSION_DENIED", "No available scope for this role.", 403);
    // A person delegated this call to an MCP client. It is never an interactive human approval.
    return { workspaceId: member.workspaceId, userId: member.userId, plan, role: canWrite ? "Editor" : "Viewer",
      actorType: "agent", actorId: `admetos:person:${member.userId}`, capabilities };
  }
  const found = await runtime.value.store.agentWorkspace(verified.orgId, verified.agent.id);
  if (!found.ok) {
    logAdmetos("agent token refused", found.reason);
    throw new ProtocolError("PERMISSION_DENIED", AGENT_REFUSALS[found.reason], 403);
  }
  return admetosAgentWorkspaceContext(repositories, found.workspace, verified);
}

/**
 * The person an Admetos agent token acts as: an Owner with a live membership of the workspace.
 * That is the recorded owner while they still hold the Owner role there, otherwise the first
 * other Owner. A workspace with no live Owner (its owner left or was removed, and nobody has been
 * made Owner since) has nobody to act for, so agent tokens are refused (docs/admetos.md
 * "Ownerless workspaces").
 */
export function actingOwner(ownerId: string, members: Array<{ userId: string; role: string }>): string | null {
  const owners = members.filter((m) => m.role === "Owner");
  if (owners.some((m) => m.userId === ownerId)) return ownerId;
  return owners[0]?.userId ?? null;
}

export async function admetosAgentWorkspaceContext(
  repositories: Pick<RepositorySet, "memberships" | "entitlements">,
  workspace: { id: string; ownerId: string },
  verified: Pick<VerifiedAgent, "agent" | "canWrite" | "capabilities">
): Promise<AppContext> {
  const userId = actingOwner(workspace.ownerId, await repositories.memberships.list(workspace.id));
  if (!userId) throw new ProtocolError("PERMISSION_DENIED", "This workspace has no owner for an agent to act for.", 403);
  return {
    userId,
    workspaceId: workspace.id,
    role: verified.canWrite ? "Editor" : "Viewer",
    plan: await repositories.entitlements.getPlan(workspace.id),
    actorType: "agent",
    actorId: `admetos:${verified.agent.id}`,
    capabilities: verified.capabilities
  };
}

export function requireCapability(ctx: AppContext, capability: AgentCapability, systemId?: string) {
  if (ctx.actorType !== "agent") return;
  if (!hasCapability(ctx.capabilities, capability)) throw new ProtocolError("PERMISSION_DENIED", `Token missing capability: ${capability}`, 403);
  if (ctx.systemScope && systemId && ctx.systemScope !== systemId) throw new ProtocolError("SCOPE_VIOLATION", "Token is scoped to another system.", 403);
}
