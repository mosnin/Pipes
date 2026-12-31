import { combineDispatch } from "@/domain/cloud/dispatch";
import { agentRecords } from "./agent-records";
import { api } from "../../../convex/_generated/api";
import { secondsToWindowEnd } from "@/lib/rate-window";
import { getConvexHttpClient } from "@/lib/convex/httpClient";
import { admetosBusConfig } from "@/lib/admetos/bus";
import {
  convexAddCollaborator,
  convexAddComment,
  convexAddNode,
  convexAddPipe,
  convexAddVersion,
  convexArchiveSystem,
  convexCreateSystem,
  convexDeleteNode,
  convexDeletePipe,
  convexListSystems,
  convexSystemBundle,
  convexUpdateNode,
  convexUpsertPresence
} from "@/lib/convex/modeApi";
import { AUDIT_PAGE_SIZE, type AppContext, type AuditFilter, type AuditRecord, type RepositorySet } from "@/lib/repositories/contracts";

/** An ISO timestamp in the stored format, so Convex can compare `createdAt` as text; undefined when unset, null when unreadable. */
function isoOrNull(value: string | undefined): string | undefined | null {
  if (!value) return undefined;
  const at = new Date(value).getTime();
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/**
 * One page of audit events. Filters run inside the Convex query; transport is
 * in the metadata JSON, so it is applied here and can leave a page short.
 */
async function pageAudits(workspaceId: string, filter?: AuditFilter & { cursor?: string | null }): Promise<{ items: AuditRecord[]; nextCursor: string | null }> {
  const since = isoOrNull(filter?.since);
  const until = isoOrNull(filter?.until);
  if (since === null || until === null) return { items: [], nextCursor: null };
  const client = getConvexHttpClient();
  const result = await client.query(api.app.listAuditEvents, {
    workspaceId: workspaceId as never,
    actorType: filter?.actorType,
    actorId: filter?.actorId,
    actionPrefix: filter?.actionPrefix,
    systemId: filter?.systemId,
    outcome: filter?.outcome,
    since,
    until,
    numItems: filter?.limit ?? AUDIT_PAGE_SIZE,
    cursor: filter?.cursor ?? null
  });
  const items = (result.page as any[])
    .filter((row) => {
      if (!filter?.transport) return true;
      try {
        return JSON.parse(row.metadata ?? "{}").transport === filter.transport;
      } catch {
        return false;
      }
    })
    .map((row) => ({
      id: String(row._id),
      actorType: row.actorType,
      actorId: row.actorId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      outcome: row.outcome,
      createdAt: row.createdAt,
      systemId: row.systemId ? String(row.systemId) : undefined,
      metadata: row.metadata
    }));
  return { items, nextCursor: result.continueCursor ?? null };
}
import type { Role } from "@/domain/pipes_schema_v1/schema";

const applyProject = combineDispatch(async (items) =>
  await getConvexHttpClient().mutation(api.documents.applyProject, { items } as never) as never);

export function createConvexRepositories(): RepositorySet {
  return {
    documents: {
      atomicRunLimit: true,
      async monthlyUsage(workspaceId, month) {
        return getConvexHttpClient().query(api.documents.monthlyUsage, { workspaceId, month });
      },
      async screenStatus(input) {
        return await getConvexHttpClient().query(api.documents.screenStatus, input as never) as never;
      },
      async eventsReady() { return getConvexHttpClient().query(api.documents.eventsReady, {}); },
      async metrics(input) {
        return getConvexHttpClient().mutation(api.documents.metrics, input as never);
      },
      async get(kind, id) {
        return (await getConvexHttpClient().query(api.documents.get, { kind, id })) as any;
      },
      async put(input) {
        return (await getConvexHttpClient().mutation(api.documents.put, input as never)) as any;
      },
      async list(kind, filter) {
        return (await getConvexHttpClient().query(api.documents.list, { kind, ...filter })) as any;
      },
      async compareDecision(workspaceId, version) {
        return await getConvexHttpClient().query(api.documents.compareDecision, { workspaceId, version }) as never;
      },
      async findWork(input) {
        return await getConvexHttpClient().query(api.documents.findWork, input) as never;
      },
      async releaseHeaders(workspaceId, ids) {
        return await getConvexHttpClient().query(api.documents.releaseHeaders, { workspaceId, ids }) as never;
      },
      async byCreation(kind, workspaceId, refId, limit, order) {
        return await getConvexHttpClient().query(api.documents.byCreation, { kind, workspaceId, refId, limit, order }) as never;
      },
      async recent(kind, workspaceId, limit, refId, oldest) {
        return await getConvexHttpClient().query(api.documents.recent, { kind, workspaceId, limit, refId, oldest }) as never;
      },
      async remove(kind, id) {
        await getConvexHttpClient().mutation(api.documents.remove, { kind, id });
      },
      applyProject,
      async commit(input) {
        return (await getConvexHttpClient().mutation(api.documents.commit, input as never)) as any;
      }
    },
    users: {
      async provision(identity): Promise<AppContext> {
        const convex = getConvexHttpClient();
        const { externalId, email, name, workspaceId } = identity;
        const result = await convex.mutation(api.app.provisionUser, { externalId, email, name, ...(workspaceId ? { workspaceId } : {}) } as never);
        if (!result.user || !result.membership) throw new Error("No workspace membership for this account.");
        return {
          userId: String(result.user._id),
          workspaceId: String(result.membership.workspaceId),
          workspaceName: result.workspaceName,
          role: result.membership.role as never,
          plan: "Free",
          actorType: "user",
          actorId: String(result.user._id)
        };
      },
      async findByEmail() {
        return null;
      },
      async rename(externalId, name) {
        await getConvexHttpClient().mutation(api.app.updateUserName, { externalId, name });
      },
      async admetosSubject(userId) {
        const bus = admetosBusConfig();
        if (!bus) return null;
        return ((await getConvexHttpClient().query(api.admetos.admetosSubjectOfUser, { userId, issuer: bus.issuer } as never)) as string | null) ?? null;
      }
    },
    workspaces: {
      async getPlan(workspaceId) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getPlanState, { workspaceId: workspaceId as never });
        return row?.plan ?? "Free";
      }
    },
    memberships: {
      async authority(workspaceId, level, userId) {
        return getConvexHttpClient().query(api.documents.automationAuthority, { workspaceId, level, ...(userId ? { userId } : {}) } as never);
      },
      async add(workspaceId, userId, role) {
        await convexAddCollaborator(workspaceId, userId, "", role);
      },
      async list(workspaceId) {
        const client = getConvexHttpClient();
        const rows = await client.query(api.app.listWorkspaceMembers, { workspaceId: workspaceId as never });
        return rows.map((r: any) => ({ userId: String(r.userId), role: r.role, name: r.name ?? undefined, email: r.email ?? undefined }));
      },
      async updateRole(workspaceId, userId, role) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.updateMemberRole, { workspaceId: workspaceId as never, userId: userId as never, role });
      },
      async remove(workspaceId, userId) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.removeMember, { workspaceId: workspaceId as never, userId: userId as never });
      },
      async transferOwnership(workspaceId, fromUserId, toUserId) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.transferOwnership, { workspaceId: workspaceId as never, fromUserId: fromUserId as never, toUserId: toUserId as never });
      }
    },
    systems: {
      async list(workspaceId) {
        const rows = await convexListSystems(workspaceId);
        return rows.map((s: any) => ({ id: String(s._id), workspaceId: String(s.workspaceId), name: s.name, description: s.description, createdBy: String(s.createdBy), createdAt: s.createdAt, updatedAt: s.updatedAt, archivedAt: s.archivedAt }));
      },
      async create(input) {
        const id = await convexCreateSystem(input.workspaceId, input.userId, input.name, input.description);
        return String(id);
      },
      async get(systemId) {
        const s = await getConvexHttpClient().query((api as any).app.getSystem, { id: systemId });
        return s ? { id: String(s._id), workspaceId: String(s.workspaceId), name: s.name, description: s.description, createdBy: String(s.createdBy), createdAt: s.createdAt, updatedAt: s.updatedAt, archivedAt: s.archivedAt } : null;
      },
      async ownerOf(ref) {
        return (await getConvexHttpClient().query(api.app.ownerOf, ref)) as { systemId: string; workspaceId: string } | null;
      },
      async getBundle(systemId) {
        const data = await convexSystemBundle(systemId);
        if (!data.system) throw new Error(`System not found: ${systemId}`);
        return {
          system: { id: String(data.system._id), workspaceId: String(data.system.workspaceId), name: data.system.name, description: data.system.description, createdBy: String(data.system.createdBy), createdAt: data.system.createdAt, updatedAt: data.system.updatedAt, archivedAt: data.system.archivedAt },
          nodes: data.nodes.map((n: any) => ({ id: String(n._id), systemId: String(n.systemId), type: n.type, title: n.title, description: n.description, position: n.position, portIds: n.portIds ?? [] })),
          pipes: data.pipes.map((p: any) => ({ id: String(p._id), systemId: String(p.systemId), fromPortId: p.fromPortId, toPortId: p.toPortId, fromNodeId: String(p.fromNodeId), toNodeId: String(p.toNodeId) })),
          comments: data.comments.map((c: any) => ({ id: String(c._id), systemId: String(c.systemId), authorId: String(c.authorId), body: c.body, nodeId: c.nodeId ? String(c.nodeId) : undefined, createdAt: c.createdAt })),
          versions: data.versions.map((v: any) => ({ id: String(v._id), systemId: String(v.systemId), name: v.name, authorId: String(v.authorId), createdAt: v.createdAt, snapshot: v.snapshot })),
          presence: data.presence.map((p: any) => ({ id: String(p._id), systemId: String(p.systemId), userId: String(p.userId), name: String(p.userId), selectedNodeId: p.selectedNodeId ? String(p.selectedNodeId) : undefined, editingTarget: p.editingTarget, cursor: p.cursor, updatedAt: p.updatedAt }))
        };
      },
      async archive(systemId) {
        await convexArchiveSystem(systemId);
      },
      async update(systemId, patch) {
        await getConvexHttpClient().mutation(api.app.updateSystem, { systemId: systemId as never, ...patch });
      },
      async restore(systemId) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.restoreSystem, { systemId: systemId as never });
      }
    },
    graph: {
      async getNode(nodeId) {
        const row = await getConvexHttpClient().query((api as any).app.getNodeRef, { id: nodeId });
        return row ? { id: String(row.id), systemId: String(row.systemId) } : null;
      },
      async getPipe(pipeId) {
        const row = await getConvexHttpClient().query((api as any).app.getPipeRef, { id: pipeId });
        return row ? { id: String(row.id), systemId: String(row.systemId) } : null;
      },
      async addNode(input) {
        const id = await convexAddNode(input.systemId, input.type, input.title, input.description, input.x, input.y);
        return String(id);
      },
      async updateNode(input) {
        await convexUpdateNode(input.nodeId, input.title, input.description, input.position);
      },
      async deleteNode(nodeId) {
        await convexDeleteNode(nodeId);
      },
      async addPipe(input) {
        const bundle = await convexSystemBundle(input.systemId);
        const fromNode = bundle.nodes.find((n: any) => String(n._id) === input.fromNodeId);
        const toNode = bundle.nodes.find((n: any) => String(n._id) === input.toNodeId);
        const id = await convexAddPipe(input.systemId, input.fromNodeId, fromNode?.portIds?.[1] ?? `${input.fromNodeId}_out`, input.toNodeId, toNode?.portIds?.[0] ?? `${input.toNodeId}_in`);
        return String(id);
      },
      async deletePipe(pipeId) {
        await convexDeletePipe(pipeId);
      }
    },
    comments: {
      async add(input) {
        await convexAddComment(input.systemId, input.authorId, input.body, input.nodeId);
      }
    },
    versions: {
      async list(systemId) {
        const bundle = await convexSystemBundle(systemId);
        return bundle.versions.map((v: any) => ({ id: String(v._id), systemId: String(v.systemId), name: v.name, authorId: String(v.authorId), createdAt: v.createdAt, snapshot: v.snapshot }));
      },
      async add(input) {
        await convexAddVersion(input.systemId, input.authorId, input.name, input.snapshot);
      },
      async get(systemId, versionId) {
        const versions = await this.list(systemId);
        return versions.find((v) => v.id === versionId) ?? null;
      },
      async restoreSnapshot() {
        throw new Error("Version restore is currently supported in mock mode only.");
      }
    },
    invites: {
      async add(input) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.createInvite, { workspaceId: input.workspaceId as never, invitedBy: input.invitedBy as never, email: input.email, role: input.role, token: input.token, expiresAt: input.expiresAt });
      },
      async list(workspaceId) {
        const client = getConvexHttpClient();
        const rows = await client.query(api.app.listInvites, { workspaceId: workspaceId as never });
        return rows.map((r: any) => ({ token: r.token, email: r.email, role: r.role, status: r.status, expiresAt: r.expiresAt }));
      },
      async getByToken(token) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getInviteByToken, { token });
        if (!row) return null;
        return { workspaceId: String(row.workspaceId), token: row.token, email: row.email, role: row.role as Role, status: row.status, expiresAt: row.expiresAt, invitedBy: row.invitedBy ? String(row.invitedBy) : undefined };
      },
      async accept(token, userId, acceptor) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.acceptInvite, { token, userId: userId as never, email: acceptor.email, emailVerified: acceptor.emailVerified });
      },
      async cancel(token) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.cancelInvite, { token });
      }
    },
    entitlements: {
      async applyBillingEvent(input) {
        return getConvexHttpClient().mutation((api as any).app.applyBillingEvent, { ...input });
      },
      async getPlan(workspaceId) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getPlanState, { workspaceId: workspaceId as never });
        return row?.plan ?? "Free";
      },
      async getPlanState(workspaceId) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getPlanState, { workspaceId: workspaceId as never });
        return { plan: row?.plan ?? "Free", status: row?.status ?? "trialing", externalCustomerId: row?.externalCustomerId };
      },
      async getBillingCustomerId(workspaceId) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getPlanState, { workspaceId: workspaceId as never });
        return row?.externalCustomerId ?? null;
      },
      async upsertPlanState(input) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.upsertPlanState, { workspaceId: input.workspaceId as never, plan: input.plan, status: input.status, externalCustomerId: input.externalCustomerId, externalSubscriptionId: input.externalSubscriptionId });
      }
    },
    feedback: {
      async create(input) {
        const client = getConvexHttpClient();
        const id = await client.mutation((api as any).app.createFeedbackItem, {
          workspaceId: input.workspaceId as never,
          createdBy: input.createdBy as never,
          actorType: input.actorType,
          actorId: input.actorId,
          category: input.category,
          severity: input.severity,
          summary: input.summary,
          details: input.details,
          page: input.page,
          systemId: input.systemId as never,
          userEmail: input.userEmail
        });
        return { id: String(id) };
      },
      async list(workspaceId, filter) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listFeedbackItems, { workspaceId: workspaceId as never });
        return rows
          .filter((row: any) => !filter?.status || row.status === filter.status)
          .filter((row: any) => !filter?.category || row.category === filter.category)
          .sort((a: any, b: any) => (a.createdAt < b.createdAt ? 1 : -1))
          .slice(0, filter?.limit ?? 100)
          .map((row: any) => ({
            id: String(row._id),
            workspaceId: String(row.workspaceId),
            createdBy: String(row.createdBy),
            actorType: row.actorType,
            actorId: row.actorId,
            category: row.category,
            severity: row.severity,
            summary: row.summary,
            details: row.details,
            page: row.page,
            systemId: row.systemId ? String(row.systemId) : undefined,
            userEmail: row.userEmail,
            status: row.status,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt
          }));
      },
      async updateStatus(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.updateFeedbackStatus, {
          workspaceId: input.workspaceId as never,
          id: input.id as never,
          status: input.status,
          updatedBy: input.updatedBy as never
        });
      }
    },
    presence: {
      async upsert(input) {
        await convexUpsertPresence(input.systemId, input.userId, input.sessionId, input.selectedNodeId, input.editingTarget, input.cursor);
      },
      async list(systemId) {
        const bundle = await convexSystemBundle(systemId);
        return bundle.presence.map((p: any) => ({ id: String(p._id), systemId: String(p.systemId), userId: String(p.userId), name: String(p.userId), selectedNodeId: p.selectedNodeId ? String(p.selectedNodeId) : undefined, editingTarget: p.editingTarget, cursor: p.cursor, updatedAt: p.updatedAt }));
      }
    },
    agentTokens: {
      async create(input) {
        const client = getConvexHttpClient();
        const id = await client.mutation(api.app.createAgentToken, {
          workspaceId: input.workspaceId as never,
          name: input.name,
          capabilities: input.mcp ? [] : input.capabilities,
          mcp: input.mcp,
          systemId: input.systemId as never,
          tokenHash: input.tokenHash,
          tokenPreview: input.tokenPreview,
          expiresAt: input.expiresAt,
          createdByUserId: input.createdByUserId as never
        });
        return { id: String(id) };
      },
      async list(workspaceId) {
        const client = getConvexHttpClient();
        const rows = await client.query(api.app.listAgentTokens, { workspaceId: workspaceId as never });
        return rows.map((row: any) => ({
          id: String(row._id),
          name: row.name,
          capabilities: row.capabilities ?? [],
          mcp: row.mcp,
          systemId: row.systemId ? String(row.systemId) : undefined,
          tokenPreview: row.tokenPreview,
          issuerDetached: row.issuerDetached,
          reviewedBy: row.reviewedBy,
          reviewedAt: row.reviewedAt,
          reviewDueAt: row.reviewDueAt,
          revision: row.revision ?? 0,
          createdByUserId: String(row.createdByUserId),
          createdAt: row.createdAt,
          lastUsedAt: row.lastUsedAt,
          pausedAt: row.pausedAt,
          expiresAt: row.expiresAt,
          revokedAt: row.revokedAt
        }));
      },
      async revoke(id) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.revokeAgentToken, { tokenId: id as never });
      },
      async findByHash(tokenHash) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getAgentTokenByHash, { tokenHash });
        if (!row) return null;
        return {
          id: String(row._id),
          workspaceId: String(row.workspaceId),
          name: row.name,
          capabilities: row.capabilities ?? [],
          mcp: row.mcp,
          systemId: row.systemId ? String(row.systemId) : undefined,
          createdByUserId: String(row.createdByUserId),
          pausedAt: row.pausedAt,
          expiresAt: row.expiresAt,
          revokedAt: row.revokedAt
        };
      },
      async change(request) {
        return getConvexHttpClient().mutation(api.app.changeAgentGrant, request);
      },
      async authenticate(tokenHash) {
        return getConvexHttpClient().mutation(api.app.authenticateAgentToken, { tokenHash });
      }
    },
    audits: {
      async add(input) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.addAuditEvent, {
          actorType: input.actorType,
          actorId: input.actorId,
          workspaceId: input.workspaceId as never,
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId,
          outcome: input.outcome,
          metadata: input.metadata,
          systemId: input.systemId as never
        });
      },
      async list(workspaceId, filter) {
        return (await pageAudits(workspaceId, { ...filter, limit: filter?.limit ?? 500 })).items;
      },
      async page(workspaceId, filter) {
        return pageAudits(workspaceId, filter);
      }
    },
    idempotency: {
      async get(input) {
        const client = getConvexHttpClient();
        const row = await client.query(api.app.getIdempotencyKey, {
          workspaceId: input.workspaceId as never,
          actorId: input.actorId,
          route: input.route,
          key: input.key
        });
        if (!row) return null;
        return { requestHash: row.requestHash, responseJson: row.responseJson, statusCode: row.statusCode };
      },
      async put(input) {
        const client = getConvexHttpClient();
        await client.mutation(api.app.putIdempotencyKey, {
          workspaceId: input.workspaceId as never,
          actorId: input.actorId,
          route: input.route,
          key: input.key,
          requestHash: input.requestHash,
          responseJson: input.responseJson,
          statusCode: input.statusCode
        });
      }
    },
    rateLimits: {
      async consume(input) {
        const client = getConvexHttpClient();
        const windowStart = new Date(Math.floor(new Date(input.now).getTime() / (input.windowSeconds * 1000)) * input.windowSeconds * 1000).toISOString();
        const count = await client.mutation(api.app.consumeRateLimit, { bucket: input.bucket, windowStart, units: input.units });
        const allowed = count <= input.limit;
        return { allowed, remaining: Math.max(0, input.limit - count), retryAfterSeconds: allowed ? 0 : secondsToWindowEnd(input.now, input.windowSeconds) };
      }
    },
    agentBuilder: {
      async createSession(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation((api as any).app.createAgentSession, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, title: input.title, createdBy: input.createdBy as never });
        return { id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, title: row.title, createdBy: String(row.createdBy), createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async listSessions(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listAgentSessions, { workspaceId: input.workspaceId as never, systemId: input.systemId as never });
        return rows.map((row: any) => ({ id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, title: row.title, createdBy: String(row.createdBy), createdAt: row.createdAt, updatedAt: row.updatedAt }));
      },
      async createRun(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation((api as any).app.createAgentRun, { sessionId: input.sessionId as never, workspaceId: input.workspaceId as never, systemId: input.systemId as never, userMessageId: input.userMessageId as never });
        return { id: String(row._id), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, status: row.status, userMessageId: String(row.userMessageId), startedAt: row.startedAt, endedAt: row.endedAt, error: row.error, createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async updateRun(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.patchAgentRun, { runId: input.runId as never, status: input.status, expectedStatus: input.expectedStatus, startedAt: input.startedAt, endedAt: input.endedAt, error: input.error });
      },
      async getRun(runId) {
        const client = getConvexHttpClient();
        const row = await client.query((api as any).app.getAgentRun, { runId: runId as never });
        if (!row) return null;
        return { id: String(row._id), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, status: row.status, userMessageId: String(row.userMessageId), startedAt: row.startedAt, endedAt: row.endedAt, error: row.error, createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async addMessage(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation((api as any).app.addAgentMessage, { sessionId: input.sessionId as never, runId: input.runId as never, workspaceId: input.workspaceId as never, systemId: input.systemId as never, role: input.role, body: input.body });
        return { id: String(row._id), sessionId: String(row.sessionId), runId: row.runId ? String(row.runId) : undefined, workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, role: row.role, body: row.body, createdAt: row.createdAt };
      },
      async listMessages(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listAgentMessages, { sessionId: input.sessionId as never });
        return rows.map((row: any) => ({ id: String(row._id), sessionId: String(row.sessionId), runId: row.runId ? String(row.runId) : undefined, workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, role: row.role, body: row.body, createdAt: row.createdAt }));
      },
      async addEvent(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addAgentRunEvent, {
          sessionId: input.sessionId,
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          type: input.type,
          at: input.at,
          sequence: input.sequence,
          text: input.text,
          status: input.status,
          metadata: input.metadata ? JSON.stringify(input.metadata) : undefined
        });
        return { id: String(row._id), sessionId: String(row.sessionId), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, type: row.type, at: row.at, sequence: row.sequence, text: row.text, status: row.status, metadata: row.metadata ? JSON.parse(row.metadata) : undefined };
      },
      async listRunEvents(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listAgentRunEvents, { runId: input.runId as never, sessionId: input.sessionId as never });
        return rows.map((row: any) => ({ id: String(row._id), sessionId: String(row.sessionId), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, type: row.type, at: row.at, sequence: row.sequence, text: row.text, status: row.status, metadata: row.metadata ? JSON.parse(row.metadata) : undefined }));
      },

      async addProposal(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addGraphActionProposal, {
          runId: input.runId,
          sessionId: input.sessionId,
          workspaceId: input.workspaceId,
          targetSystemId: input.targetSystemId,
          actionId: input.actionId,
          actionType: input.actionType,
          actorType: input.actor.actorType,
          actorId: input.actor.actorId,
          payload: JSON.stringify(input.payload),
          rationale: input.rationale,
          riskClass: input.riskClass,
          applyMode: input.applyMode,
          sequence: input.sequence,
          validationStatus: input.validationStatus,
          status: input.status,
          proposedAt: input.proposedAt,
          appliedAt: input.appliedAt,
          reviewDecision: input.reviewDecision ? JSON.stringify(input.reviewDecision) : undefined,
          error: input.error
        });
        return { id: String(row._id), runId: String(row.runId), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), targetSystemId: String(row.targetSystemId), actionId: row.actionId, actionType: row.actionType, actor: { actorType: row.actorType, actorId: row.actorId, workspaceId: String(row.workspaceId) }, payload: JSON.parse(row.payload), rationale: row.rationale, riskClass: row.riskClass, applyMode: row.applyMode, sequence: row.sequence, validationStatus: row.validationStatus, status: row.status, proposedAt: row.proposedAt, appliedAt: row.appliedAt, reviewDecision: row.reviewDecision ? JSON.parse(row.reviewDecision) : undefined, error: row.error };
      },
      async listProposals(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listGraphActionProposals, { workspaceId: input.workspaceId, runId: input.runId as never, systemId: input.systemId as never, status: input.status });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), targetSystemId: String(row.targetSystemId), actionId: row.actionId, actionType: row.actionType, actor: { actorType: row.actorType, actorId: row.actorId, workspaceId: String(row.workspaceId) }, payload: JSON.parse(row.payload), rationale: row.rationale, riskClass: row.riskClass, applyMode: row.applyMode, sequence: row.sequence, validationStatus: row.validationStatus, status: row.status, proposedAt: row.proposedAt, appliedAt: row.appliedAt, reviewDecision: row.reviewDecision ? JSON.parse(row.reviewDecision) : undefined, error: row.error }));
      },
      async updateProposal(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.patchGraphActionProposal, { proposalId: input.proposalId as never, status: input.status, expectedStatus: input.expectedStatus, appliedAt: input.appliedAt, reviewDecision: input.reviewDecision ? JSON.stringify(input.reviewDecision) : undefined, error: input.error });
      },
      async getProposal(proposalId) {
        const client = getConvexHttpClient();
        const row = await client.query((api as any).app.getGraphActionProposal, { proposalId: proposalId as never });
        if (!row) return null;
        return { id: String(row._id), runId: String(row.runId), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), targetSystemId: String(row.targetSystemId), actionId: row.actionId, actionType: row.actionType, actor: { actorType: row.actorType, actorId: row.actorId, workspaceId: String(row.workspaceId) }, payload: JSON.parse(row.payload), rationale: row.rationale, riskClass: row.riskClass, applyMode: row.applyMode, sequence: row.sequence, validationStatus: row.validationStatus, status: row.status, proposedAt: row.proposedAt, appliedAt: row.appliedAt, reviewDecision: row.reviewDecision ? JSON.parse(row.reviewDecision) : undefined, error: row.error };
      },
      async addAppliedAction(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addAppliedGraphAction, {
          proposalId: input.proposalId,
          runId: input.runId,
          sessionId: input.sessionId,
          workspaceId: input.workspaceId,
          targetSystemId: input.targetSystemId,
          actionType: input.actionType,
          appliedAt: input.appliedAt,
          validationIssueCount: input.validationIssueCount,
          versionCheckpointId: input.versionCheckpointId
        });
        return { id: String(row._id), proposalId: String(row.proposalId), runId: String(row.runId), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), targetSystemId: String(row.targetSystemId), actionType: row.actionType, appliedAt: row.appliedAt, validationIssueCount: row.validationIssueCount, versionCheckpointId: row.versionCheckpointId ? String(row.versionCheckpointId) : undefined };
      },
      async listAppliedActions(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listAppliedGraphActions, { runId: input.runId as never, systemId: input.systemId as never });
        return rows.map((row: any) => ({ id: String(row._id), proposalId: String(row.proposalId), runId: String(row.runId), sessionId: String(row.sessionId), workspaceId: String(row.workspaceId), targetSystemId: String(row.targetSystemId), actionType: row.actionType, appliedAt: row.appliedAt, validationIssueCount: row.validationIssueCount, versionCheckpointId: row.versionCheckpointId ? String(row.versionCheckpointId) : undefined }));
      },
      async upsertPlan(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation((api as any).app.upsertRunPlan, { planId: input.planId as never, runId: input.runId as never, workspaceId: input.workspaceId as never, systemId: input.systemId as never, summary: input.summary, status: input.status, confidence: input.confidence, requiresApproval: input.requiresApproval, stepsJson: JSON.stringify(input.steps) });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), summary: row.summary, status: row.status, confidence: row.confidence, requiresApproval: row.requiresApproval, steps: JSON.parse(row.stepsJson), createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async getPlan(runId) {
        const client = getConvexHttpClient();
        const row = await client.query((api as any).app.getRunPlan, { runId: runId as never });
        if (!row) return null;
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), summary: row.summary, status: row.status, confidence: row.confidence, requiresApproval: row.requiresApproval, steps: JSON.parse(row.stepsJson), createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async addToolCall(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addToolCall, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          toolName: input.toolName,
          inputJson: input.inputJson,
          outputJson: input.outputJson,
          status: input.status,
          error: input.error,
          startedAt: input.startedAt,
          completedAt: input.completedAt
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), toolName: row.toolName, inputJson: row.inputJson, outputJson: row.outputJson, status: row.status, error: row.error, startedAt: row.startedAt, completedAt: row.completedAt };
      },
      async listToolCalls(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listToolCalls, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), toolName: row.toolName, inputJson: row.inputJson, outputJson: row.outputJson, status: row.status, error: row.error, startedAt: row.startedAt, completedAt: row.completedAt }));
      },
      async addApprovalRequest(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addApprovalRequest, {
          runId: input.runId,
          proposalId: input.proposalId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          targetType: input.targetType,
          targetRef: input.targetRef,
          reason: input.reason,
          status: input.status,
          decisionNote: input.decisionNote,
          requestedAt: input.requestedAt,
          decidedAt: input.decidedAt,
          decidedBy: input.decidedBy
        });
        return { id: String(row._id), runId: String(row.runId), proposalId: String(row.proposalId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), targetType: row.targetType, targetRef: row.targetRef, reason: row.reason, status: row.status, decisionNote: row.decisionNote, requestedAt: row.requestedAt, decidedAt: row.decidedAt, decidedBy: row.decidedBy ? String(row.decidedBy) : undefined };
      },
      async listApprovalRequests(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listApprovalRequests, { runId: input.runId as never, systemId: input.systemId as never, status: input.status });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), proposalId: String(row.proposalId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), targetType: row.targetType, targetRef: row.targetRef, reason: row.reason, status: row.status, decisionNote: row.decisionNote, requestedAt: row.requestedAt, decidedAt: row.decidedAt, decidedBy: row.decidedBy ? String(row.decidedBy) : undefined }));
      },
      async getApprovalRequest(id) {
        const client = getConvexHttpClient();
        const row = await client.query((api as any).app.getApprovalRequest, { requestId: id as never });
        if (!row) return null;
        return { id: String(row._id), runId: String(row.runId), proposalId: String(row.proposalId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), targetType: row.targetType, targetRef: row.targetRef, reason: row.reason, status: row.status, decisionNote: row.decisionNote, requestedAt: row.requestedAt, decidedAt: row.decidedAt, decidedBy: row.decidedBy ? String(row.decidedBy) : undefined };
      },
      async updateApprovalRequest(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.patchApprovalRequest, { requestId: input.requestId as never, status: input.status, expectedStatus: input.expectedStatus, decidedAt: input.decidedAt, decidedBy: input.decidedBy as never, decisionNote: input.decisionNote });
      },
      async addStageRecord(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addRunStageRecord, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          stage: input.stage,
          status: input.status,
          summary: input.summary,
          at: input.at
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, status: row.status, summary: row.summary, at: row.at };
      },
      async listStageRecords(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listRunStageRecords, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, status: row.status, summary: row.summary, at: row.at }));
      },
      async addPlanRevision(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addPlanRevision, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          version: input.version,
          summary: input.summary,
          critique: input.critique,
          assumptionsJson: JSON.stringify(input.assumptions),
          openQuestionsJson: JSON.stringify(input.openQuestions),
          unresolvedRisksJson: JSON.stringify(input.unresolvedRisks),
          recommendedNextStepsJson: JSON.stringify(input.recommendedNextSteps),
          createdAt: input.createdAt
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), version: row.version, summary: row.summary, critique: row.critique, assumptions: JSON.parse(row.assumptionsJson), openQuestions: JSON.parse(row.openQuestionsJson), unresolvedRisks: JSON.parse(row.unresolvedRisksJson), recommendedNextSteps: JSON.parse(row.recommendedNextStepsJson), createdAt: row.createdAt };
      },
      async listPlanRevisions(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listPlanRevisions, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), version: row.version, summary: row.summary, critique: row.critique, assumptions: JSON.parse(row.assumptionsJson), openQuestions: JSON.parse(row.openQuestionsJson), unresolvedRisks: JSON.parse(row.unresolvedRisksJson), recommendedNextSteps: JSON.parse(row.recommendedNextStepsJson), createdAt: row.createdAt }));
      },
      async addRoleActivity(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addRoleActivity, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          stage: input.stage,
          role: input.role,
          summary: input.summary,
          startedAt: input.startedAt,
          completedAt: input.completedAt
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, role: row.role, summary: row.summary, startedAt: row.startedAt, completedAt: row.completedAt };
      },
      async listRoleActivities(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listRoleActivities, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, role: row.role, summary: row.summary, startedAt: row.startedAt, completedAt: row.completedAt }));
      },
      async addProposalBatch(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addProposalBatch, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          stage: input.stage,
          summary: input.summary,
          rationale: input.rationale,
          proposalIdsJson: JSON.stringify(input.proposalIds),
          status: input.status,
          createdAt: input.createdAt,
          updatedAt: input.updatedAt,
          reviewerNote: input.reviewerNote
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, summary: row.summary, rationale: row.rationale, proposalIds: JSON.parse(row.proposalIdsJson), status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt, reviewerNote: row.reviewerNote };
      },
      async updateProposalBatch(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.patchProposalBatch, { batchId: input.batchId as never, status: input.status, updatedAt: input.updatedAt, reviewerNote: input.reviewerNote });
      },
      async listProposalBatches(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listProposalBatches, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, summary: row.summary, rationale: row.rationale, proposalIds: JSON.parse(row.proposalIdsJson), status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt, reviewerNote: row.reviewerNote }));
      },
      async addSubAgentTask(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addSubAgentTask, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          stage: input.stage,
          role: input.role,
          skillId: input.skillId,
          title: input.title,
          contextPackJson: JSON.stringify(input.contextPack),
          status: input.status,
          createdAt: input.createdAt,
          startedAt: input.startedAt,
          completedAt: input.completedAt,
          error: input.error
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, role: row.role, skillId: row.skillId, title: row.title, contextPack: JSON.parse(row.contextPackJson), status: row.status, createdAt: row.createdAt, startedAt: row.startedAt, completedAt: row.completedAt, error: row.error };
      },
      async updateSubAgentTask(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.patchSubAgentTask, { taskId: input.taskId as never, status: input.status, startedAt: input.startedAt, completedAt: input.completedAt, error: input.error });
      },
      async listSubAgentTasks(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listSubAgentTasks, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, role: row.role, skillId: row.skillId, title: row.title, contextPack: JSON.parse(row.contextPackJson), status: row.status, createdAt: row.createdAt, startedAt: row.startedAt, completedAt: row.completedAt, error: row.error }));
      },
      async addSubAgentResult(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addSubAgentResult, {
          taskId: input.taskId,
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          planSummary: input.planSummary,
          critique: input.critique,
          proposedActionTypesJson: JSON.stringify(input.proposedActionTypes),
          openQuestionsJson: JSON.stringify(input.openQuestions),
          conflictSignalsJson: JSON.stringify(input.conflictSignals),
          createdAt: input.createdAt
        });
        return { id: String(row._id), taskId: String(row.taskId), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), planSummary: row.planSummary, critique: row.critique, proposedActionTypes: JSON.parse(row.proposedActionTypesJson), openQuestions: JSON.parse(row.openQuestionsJson), conflictSignals: JSON.parse(row.conflictSignalsJson), createdAt: row.createdAt };
      },
      async listSubAgentResults(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listSubAgentResults, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), taskId: String(row.taskId), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), planSummary: row.planSummary, critique: row.critique, proposedActionTypes: JSON.parse(row.proposedActionTypesJson), openQuestions: JSON.parse(row.openQuestionsJson), conflictSignals: JSON.parse(row.conflictSignalsJson), createdAt: row.createdAt }));
      },
      async addSkillInvocation(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addSkillInvocation, {
          taskId: input.taskId,
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          skillId: input.skillId,
          inputSummary: input.inputSummary,
          status: input.status,
          outputSummary: input.outputSummary,
          createdAt: input.createdAt,
          completedAt: input.completedAt
        });
        return { id: String(row._id), taskId: String(row.taskId), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), skillId: row.skillId, inputSummary: row.inputSummary, status: row.status, outputSummary: row.outputSummary, createdAt: row.createdAt, completedAt: row.completedAt };
      },
      async listSkillInvocations(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listSkillInvocations, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), taskId: String(row.taskId), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), skillId: row.skillId, inputSummary: row.inputSummary, status: row.status, outputSummary: row.outputSummary, createdAt: row.createdAt, completedAt: row.completedAt }));
      },
      async addOrchestrationStep(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addOrchestrationStep, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          stage: input.stage,
          decision: input.decision,
          summary: input.summary,
          at: input.at
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, decision: row.decision, summary: row.summary, at: row.at };
      },
      async listOrchestrationSteps(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listOrchestrationSteps, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), stage: row.stage, decision: row.decision, summary: row.summary, at: row.at }));
      },
      async addReconciliationRecord(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addReconciliationRecord, {
          runId: input.runId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          inputTaskIdsJson: JSON.stringify(input.inputTaskIds),
          decision: input.decision,
          summary: input.summary,
          createdAt: input.createdAt
        });
        return { id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), inputTaskIds: JSON.parse(row.inputTaskIdsJson), decision: row.decision, summary: row.summary, createdAt: row.createdAt };
      },
      async listReconciliationRecords(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listReconciliationRecords, { runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), runId: String(row.runId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), inputTaskIds: JSON.parse(row.inputTaskIdsJson), decision: row.decision, summary: row.summary, createdAt: row.createdAt }));
      },
      ...agentRecords()
    },
    agentMemory: {
      async addMemoryEntry(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addMemoryEntry, {
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          sessionId: input.sessionId,
          runId: input.runId,
          scope: input.scope,
          type: input.type,
          source: input.source,
          confidence: input.confidence,
          status: input.status,
          title: input.title,
          summary: input.summary,
          detail: input.detail,
          tagsJson: JSON.stringify(input.tags),
          provenanceJson: JSON.stringify(input.provenance ?? {}),
          staleAfter: input.staleAfter,
          createdAt: input.createdAt,
          updatedAt: input.updatedAt
        });
        return { id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, sessionId: row.sessionId ? String(row.sessionId) : undefined, runId: row.runId ? String(row.runId) : undefined, scope: row.scope, type: row.type, source: row.source, confidence: row.confidence, status: row.status, title: row.title, summary: row.summary, detail: row.detail, tags: JSON.parse(row.tagsJson), provenance: JSON.parse(row.provenanceJson), staleAfter: row.staleAfter, createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async listMemoryEntries(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listMemoryEntries, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, sessionId: input.sessionId as never, runId: input.runId as never, status: input.status, type: input.type });
        return rows.map((row: any) => ({ id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, sessionId: row.sessionId ? String(row.sessionId) : undefined, runId: row.runId ? String(row.runId) : undefined, scope: row.scope, type: row.type, source: row.source, confidence: row.confidence, status: row.status, title: row.title, summary: row.summary, detail: row.detail, tags: JSON.parse(row.tagsJson), provenance: JSON.parse(row.provenanceJson), staleAfter: row.staleAfter, createdAt: row.createdAt, updatedAt: row.updatedAt }));
      },
      async updateMemoryEntry(input) {
        const client = getConvexHttpClient();
        await client.mutation((api as any).app.patchMemoryEntry, { memoryEntryId: input.memoryEntryId as never, status: input.status, confidence: input.confidence, updatedAt: input.updatedAt });
      },
      async addBuilderStrategy(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addBuilderStrategy, {
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          scope: input.scope,
          name: input.name,
          summary: input.summary,
          planningDirectivesJson: JSON.stringify(input.planningDirectives),
          batchingDirectivesJson: JSON.stringify(input.batchingDirectives),
          reviewPosture: input.reviewPosture,
          confidence: input.confidence,
          status: input.status,
          createdAt: input.createdAt,
          updatedAt: input.updatedAt
        });
        return { id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, scope: row.scope, name: row.name, summary: row.summary, planningDirectives: JSON.parse(row.planningDirectivesJson), batchingDirectives: JSON.parse(row.batchingDirectivesJson), reviewPosture: row.reviewPosture, confidence: row.confidence, status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async listBuilderStrategies(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listBuilderStrategies, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, status: input.status });
        return rows.map((row: any) => ({ id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, scope: row.scope, name: row.name, summary: row.summary, planningDirectives: JSON.parse(row.planningDirectivesJson), batchingDirectives: JSON.parse(row.batchingDirectivesJson), reviewPosture: row.reviewPosture, confidence: row.confidence, status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt }));
      },
      async addPatternArtifact(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addPatternArtifact, {
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          runId: input.runId,
          scope: input.scope,
          title: input.title,
          summary: input.summary,
          intendedUse: input.intendedUse,
          inputContractSummary: input.inputContractSummary,
          outputContractSummary: input.outputContractSummary,
          riskNotes: input.riskNotes,
          tagsJson: JSON.stringify(input.tags),
          provenanceJson: JSON.stringify(input.provenance ?? {}),
          status: input.status,
          createdAt: input.createdAt,
          updatedAt: input.updatedAt
        });
        return { id: String(row._id), workspaceId: String(row.workspaceId), systemId: String(row.systemId), runId: row.runId ? String(row.runId) : undefined, scope: row.scope, title: row.title, summary: row.summary, intendedUse: row.intendedUse, inputContractSummary: row.inputContractSummary, outputContractSummary: row.outputContractSummary, riskNotes: row.riskNotes, tags: JSON.parse(row.tagsJson), provenance: JSON.parse(row.provenanceJson), status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async listPatternArtifacts(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listPatternArtifacts, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, status: input.status, tag: input.tag });
        return rows.map((row: any) => ({ id: String(row._id), workspaceId: String(row.workspaceId), systemId: String(row.systemId), runId: row.runId ? String(row.runId) : undefined, scope: row.scope, title: row.title, summary: row.summary, intendedUse: row.intendedUse, inputContractSummary: row.inputContractSummary, outputContractSummary: row.outputContractSummary, riskNotes: row.riskNotes, tags: JSON.parse(row.tagsJson), provenance: JSON.parse(row.provenanceJson), status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt }));
      },
      async addReusableSubsystemPattern(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addReusableSubsystemPattern, {
          patternArtifactId: input.patternArtifactId,
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          subsystemId: input.subsystemId,
          subsystemSummary: input.subsystemSummary,
          tagsJson: JSON.stringify(input.tags),
          createdAt: input.createdAt
        });
        return { id: String(row._id), patternArtifactId: String(row.patternArtifactId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), subsystemId: row.subsystemId, subsystemSummary: row.subsystemSummary, tags: JSON.parse(row.tagsJson), createdAt: row.createdAt };
      },
      async listReusableSubsystemPatterns(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listReusableSubsystemPatterns, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, subsystemId: input.subsystemId });
        return rows.map((row: any) => ({ id: String(row._id), patternArtifactId: String(row.patternArtifactId), workspaceId: String(row.workspaceId), systemId: String(row.systemId), subsystemId: row.subsystemId, subsystemSummary: row.subsystemSummary, tags: JSON.parse(row.tagsJson), createdAt: row.createdAt }));
      },
      async addDecisionRecord(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addDecisionRecord, {
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          runId: input.runId,
          category: input.category,
          title: input.title,
          decision: input.decision,
          rationale: input.rationale,
          state: input.state,
          confidence: input.confidence,
          staleAfter: input.staleAfter,
          createdAt: input.createdAt,
          updatedAt: input.updatedAt
        });
        return { id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, runId: row.runId ? String(row.runId) : undefined, category: row.category, title: row.title, decision: row.decision, rationale: row.rationale, state: row.state, confidence: row.confidence, staleAfter: row.staleAfter, createdAt: row.createdAt, updatedAt: row.updatedAt };
      },
      async listDecisionRecords(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listDecisionRecords, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), workspaceId: String(row.workspaceId), systemId: row.systemId ? String(row.systemId) : undefined, runId: row.runId ? String(row.runId) : undefined, category: row.category, title: row.title, decision: row.decision, rationale: row.rationale, state: row.state, confidence: row.confidence, staleAfter: row.staleAfter, createdAt: row.createdAt, updatedAt: row.updatedAt }));
      },
      async addSessionContinuationRef(input) {
        const client = getConvexHttpClient();
        const row = await client.mutation(api.app.addSessionContinuationRef, {
          workspaceId: input.workspaceId,
          systemId: input.systemId,
          fromRunId: input.fromRunId,
          toRunId: input.toRunId,
          attachedMemoryEntryIdsJson: JSON.stringify(input.attachedMemoryEntryIds),
          attachedPatternIdsJson: JSON.stringify(input.attachedPatternIds),
          attachedDecisionIdsJson: JSON.stringify(input.attachedDecisionIds),
          strategyId: input.strategyId,
          summary: input.summary,
          createdAt: input.createdAt
        });
        return { id: String(row._id), workspaceId: String(row.workspaceId), systemId: String(row.systemId), fromRunId: String(row.fromRunId), toRunId: String(row.toRunId), attachedMemoryEntryIds: JSON.parse(row.attachedMemoryEntryIdsJson), attachedPatternIds: JSON.parse(row.attachedPatternIdsJson), attachedDecisionIds: JSON.parse(row.attachedDecisionIdsJson), strategyId: row.strategyId ? String(row.strategyId) : undefined, summary: row.summary, createdAt: row.createdAt };
      },
      async listSessionContinuationRefs(input) {
        const client = getConvexHttpClient();
        const rows = await client.query((api as any).app.listSessionContinuationRefs, { workspaceId: input.workspaceId as never, systemId: input.systemId as never, runId: input.runId as never });
        return rows.map((row: any) => ({ id: String(row._id), workspaceId: String(row.workspaceId), systemId: String(row.systemId), fromRunId: String(row.fromRunId), toRunId: String(row.toRunId), attachedMemoryEntryIds: JSON.parse(row.attachedMemoryEntryIdsJson), attachedPatternIds: JSON.parse(row.attachedPatternIdsJson), attachedDecisionIds: JSON.parse(row.attachedDecisionIdsJson), strategyId: row.strategyId ? String(row.strategyId) : undefined, summary: row.summary, createdAt: row.createdAt }));
      }
    }
  };
}
