import { createBoundedServices } from "@/domain/services/bounded";
import type { AppContext } from "@/lib/repositories/contracts";
import { runtimeFlags } from "@/lib/env";
import { createConvexRepositories } from "@/lib/repositories/convex";
import { createMockRepositories } from "@/lib/repositories/mock";
import { hashAgentToken, hasCapability, type AgentCapability } from "@/lib/protocol/tokens";
import { getServerApp } from "@/lib/composition/server";
import { ProtocolError } from "@/lib/protocol/errors";
import { AgentTokenError, looksLikeJwt, verifyAgentToken } from "@/lib/admetos/agent-token";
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

/**
 * An agent Govern verified, acting with an Admetos agent token (docs/admetos.md "Agent tokens"). It
 * acts in the workspace that mirrors its org, with the capabilities its scopes grant, and is recorded
 * as `admetos:<agent id>`. Without Admetos configured, or for an org no workspace mirrors, it is refused.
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
  const workspace = await runtime.value.store.workspaceForOrg(verified.orgId);
  if (!workspace) throw new ProtocolError("PERMISSION_DENIED", "No workspace mirrors this organization.", 403);
  return {
    userId: workspace.ownerId,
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
