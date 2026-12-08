import { createBoundedServices } from "@/domain/services/bounded";
import type { AppContext, RepositorySet } from "@/lib/repositories/contracts";
import { runtimeFlags } from "@/lib/env";
import { createConvexRepositories } from "@/lib/repositories/convex";
import { createMockRepositories } from "@/lib/repositories/mock";
import { hashAgentToken, hasCapability, type AgentCapability } from "@/lib/protocol/tokens";
import { getServerApp } from "@/lib/composition/server";
import { ProtocolError } from "@/lib/protocol/errors";
import { AgentTokenError, looksLikeJwt, verifyAgentToken, type VerifiedAgent } from "@/lib/admetos/agent-token";
import { admetosRuntime, logAdmetos } from "@/lib/admetos/server";

function createRepositories() {
  return !runtimeFlags.useMocks && runtimeFlags.hasConvex
    ? createConvexRepositories()
    : createMockRepositories();
}

function readBearer(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  return header.slice(7).trim();
}

export async function getProtocolContext(request: Request): Promise<{ ctx: AppContext; services: ReturnType<typeof createBoundedServices> }> {
  const bearer = readBearer(request);
  if (!bearer) {
    return getServerApp();
  }
  const repositories = createRepositories();
  if (looksLikeJwt(bearer)) return { ctx: await admetosAgentContext(bearer, repositories), services: createBoundedServices(repositories) };
  const token = await repositories.agentTokens.findByHash(hashAgentToken(bearer));
  if (!token || token.revokedAt) throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
  // A token acts as the person who made it, so it works only while they are still a member.
  const members = await repositories.memberships.list(token.workspaceId);
  if (!members.some((m) => m.userId === token.createdByUserId)) throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
  await repositories.agentTokens.touchLastUsed(token.id);
  const plan = await repositories.entitlements.getPlan(token.workspaceId);
  const ctx: AppContext = {
    userId: token.createdByUserId,
    workspaceId: token.workspaceId,
    role: "Editor",
    plan,
    actorType: "agent",
    actorId: token.id,
    capabilities: token.capabilities,
    systemScope: token.systemId
  };
  return { ctx, services: createBoundedServices(repositories) };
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
async function admetosAgentContext(bearer: string, repositories: ReturnType<typeof createRepositories>): Promise<AppContext> {
  const runtime = await admetosRuntime();
  if (runtime.status !== "ready") throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
  let verified;
  try {
    verified = await verifyAgentToken(bearer, { jwks: runtime.value.jwks, issuer: runtime.value.config.issuer });
  } catch (error) {
    logAdmetos("agent token refused", error instanceof AgentTokenError ? error.reason : "error");
    throw new ProtocolError("AUTH_INVALID", "Invalid protocol token.", 401);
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
