import type { AgentRun, AgentSession, ApprovalRequest } from "@/domain/agent_builder/model";
import type { GraphActionProposal } from "@/domain/agent_builder/actions";
import { ProtocolError } from "@/lib/protocol/errors";
import type { AppContext, RepositorySet, SystemRecord } from "@/lib/repositories/contracts";

/**
 * Object-level access. A role says what a member may do; these say which objects they may do it
 * to: only those in their own workspace (`ctx.workspaceId`). Every service method that takes a
 * system, node, pipe, run, session, proposal or approval id calls one of these before it reads or
 * writes. A missing object and one in another workspace both answer "not found", so an id from
 * elsewhere reveals nothing about whether it exists.
 */

type Ctx = Pick<AppContext, "workspaceId" | "systemScope">;

export function notFound(kind: string): never {
  throw new ProtocolError("NOT_FOUND", `${kind} not found.`, 404);
}

/** A malformed id makes some stores throw; it answers the same as a missing one. */
async function lookup<T>(load: () => Promise<T | null>): Promise<T | null> {
  try {
    return await load();
  } catch {
    return null;
  }
}

function present(id: unknown): id is string {
  return typeof id === "string" && id.length > 0;
}

export async function requireSystemInWorkspace(repos: Pick<RepositorySet, "systems">, ctx: Ctx, systemId: unknown): Promise<SystemRecord> {
  const system = present(systemId) ? await lookup(() => repos.systems.get(systemId)) : null;
  if (!system || system.workspaceId !== ctx.workspaceId) notFound("System");
  // A protocol token made for one system reaches no other, even in its own workspace.
  if (ctx.systemScope && ctx.systemScope !== system.id) throw new ProtocolError("SCOPE_VIOLATION", "Token is scoped to another system.", 403);
  return system;
}

/** The node and the system it belongs to; `systemId` also requires it to be in that system. */
export async function requireNodeInWorkspace(repos: Pick<RepositorySet, "systems" | "graph">, ctx: Ctx, nodeId: unknown, systemId?: string) {
  const node = present(nodeId) ? await lookup(() => repos.graph.getNode(nodeId)) : null;
  if (!node || (systemId !== undefined && node.systemId !== systemId)) notFound("Node");
  try {
    return { node, system: await requireSystemInWorkspace(repos, ctx, node.systemId) };
  } catch (error) {
    if (error instanceof ProtocolError && error.code === "NOT_FOUND") notFound("Node");
    throw error;
  }
}

export async function requirePipeInWorkspace(repos: Pick<RepositorySet, "systems" | "graph">, ctx: Ctx, pipeId: unknown) {
  const pipe = present(pipeId) ? await lookup(() => repos.graph.getPipe(pipeId)) : null;
  if (!pipe) notFound("Pipe");
  try {
    return { pipe, system: await requireSystemInWorkspace(repos, ctx, pipe.systemId) };
  } catch (error) {
    if (error instanceof ProtocolError && error.code === "NOT_FOUND") notFound("Pipe");
    throw error;
  }
}

export async function requireRunInWorkspace(repos: Pick<RepositorySet, "agentBuilder">, ctx: Ctx, runId: unknown): Promise<AgentRun> {
  const run = present(runId) ? await lookup(() => repos.agentBuilder.getRun(runId)) : null;
  if (!run || run.workspaceId !== ctx.workspaceId) notFound("Run");
  return run;
}

export async function requireSessionInWorkspace(repos: Pick<RepositorySet, "agentBuilder">, ctx: Ctx, sessionId: unknown): Promise<AgentSession> {
  const sessions = present(sessionId) ? await repos.agentBuilder.listSessions({ workspaceId: ctx.workspaceId }) : [];
  const session = sessions.find((s) => s.id === sessionId && s.workspaceId === ctx.workspaceId);
  if (!session) notFound("Session");
  return session;
}

export async function requireProposalInWorkspace(repos: Pick<RepositorySet, "agentBuilder">, ctx: Ctx, proposalId: unknown): Promise<GraphActionProposal> {
  const proposal = present(proposalId) ? await lookup(() => repos.agentBuilder.getProposal(proposalId)) : null;
  if (!proposal || proposal.workspaceId !== ctx.workspaceId) notFound("Proposal");
  return proposal;
}

export async function requireApprovalInWorkspace(repos: Pick<RepositorySet, "agentBuilder">, ctx: Ctx, requestId: unknown): Promise<ApprovalRequest> {
  const request = present(requestId) ? await lookup(() => repos.agentBuilder.getApprovalRequest(requestId)) : null;
  if (!request || request.workspaceId !== ctx.workspaceId) notFound("Approval");
  return request;
}
