import { runFits, START_METRIC, startWindow, USAGE_KIND } from "@/domain/usage/admission";
import { screenHead } from "@/domain/studio/sweep/read";
import { SCREEN_ACCESS, PART_KIND, SWEEP_KIND, documentAccess, type CommitAccess } from "@/domain/cloud/design-access";
import { grantStatus, grantChange, issuerMatches } from "@/domain/permissions/grants";
import { RequestIssue } from "@/domain/request-issue";
import { ALERTS, signal, initialize, METRICS, principal, reduceMetrics, type Metrics, type MetricRequest, type MetricResult } from "@/domain/cloud/metrics";
import { denied, requireAccess } from "@/lib/convex/project-access";
import type { Principal } from "@/domain/cloud/transaction";
import { ADMISSION_LIMIT, MAX_REVIEWED_RELEASES, authorityFor, matchesAuthority, stillReviewed, sameRelease, type Authority } from "@/lib/convex/authority";
import { invalidateLocal } from "@/lib/cloud/local-changes";
import { store, type DbShape } from "@/lib/convex/store";
import { assertDocumentWorkspace, listWorkspace } from "@/lib/convex/documentScope";
import { secondsToWindowEnd } from "@/lib/rate-window";
import { billingEventOutcome } from "@/lib/billing/apply";
import { INVITE_INVALID, inviteAcceptable } from "@/lib/invites/accept";
import { admetosBusConfig } from "@/lib/admetos/bus";
import { isTaskEvent, DIRECTORY } from "@/domain/cloud/directory";
import { recordOutboxRow, systemOutboxRow, type OutboxRow } from "@/lib/admetos/outbox";
import { linkedSubject } from "@/lib/admetos/person-grader";
import type { AdmetosChange, RecordChange } from "@/lib/admetos/events-contract";
import type { Plan, Role } from "@/domain/pipes_schema_v1/schema";
import { AUDIT_PAGE_SIZE, type AppContext, type AuditFilter, type AuditRecord, type ProvisionIdentity, type RepositorySet, type SystemBundle } from "@/lib/repositories/contracts";

/**
 * The outbox row announcing a system change, when the bus is configured and the workspace mirrors
 * an Admetos org; null otherwise. Built before the write, then stored by the same write as the
 * change (`enqueue`), so the event exists exactly when the change does.
 */
async function systemEvent(change: AdmetosChange, system: { id: string; workspaceId: string; name: string }, at: number, version?: string): Promise<OutboxRow | null> {
  if (!admetosBusConfig()) return null;
  const orgId = store.readDb().workspaces.find((w) => w.id === system.workspaceId)?.admetosOrgId;
  return orgId ? systemOutboxRow({ change, system, orgId, at, version }) : null;
}

/** Outbox rows for record changes in one workspace, built before the write that stores them. */
async function recordEvents(workspaceId: string, records: RecordChange[] | undefined): Promise<OutboxRow[]> {
  if (!records?.length) return [];
  if (!admetosBusConfig()) records = records.filter((r) => isTaskEvent("com.admetos.pipes." + r.change));
  const orgId = store.readDb().workspaces.find((w) => w.id === workspaceId)?.admetosOrgId;
  return orgId ? Promise.all(records.map((record) => recordOutboxRow({ record, orgId, workspaceId }))) : [];
}

function enqueue(db: DbShape, row: OutboxRow | null) {
  if (row && !db.admetosOutbox.some((r) => r.eventId === row.eventId)) db.admetosOutbox.push(row);
}

/** A workspace's audit events that match the filter, newest first. */
function matchingAudits(workspaceId: string, filter?: AuditFilter): AuditRecord[] {
  return store.readDb().audits
    .filter((audit) => audit.workspaceId === workspaceId)
    .filter((audit) => !filter?.actorType || audit.actorType === filter.actorType)
    .filter((audit) => !filter?.actorId || audit.actorId === filter.actorId)
    .filter((audit) => !filter?.actionPrefix || audit.action.startsWith(filter.actionPrefix))
    .filter((audit) => !filter?.systemId || audit.systemId === filter.systemId)
    .filter((audit) => !filter?.outcome || audit.outcome === filter.outcome)
    .filter((audit) => !filter?.since || new Date(audit.createdAt).getTime() >= new Date(filter.since).getTime())
    .filter((audit) => !filter?.until || new Date(audit.createdAt).getTime() <= new Date(filter.until).getTime())
    .filter((audit) => {
      if (!filter?.transport) return true;
      try {
        return JSON.parse(audit.metadata ?? "{}").transport === filter.transport;
      } catch {
        return false;
      }
    })
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((audit) => ({
      id: audit.id,
      actorType: audit.actorType,
      actorId: audit.actorId,
      action: audit.action,
      targetType: audit.targetType,
      targetId: audit.targetId,
      outcome: audit.outcome,
      createdAt: audit.createdAt,
      systemId: audit.systemId,
      metadata: audit.metadata
    }));
}

const now = () => new Date().toISOString();

async function provision(identity: ProvisionIdentity): Promise<AppContext> {
  const db = store.readDb();
  let user = db.users.find((u) => u.externalId === identity.externalId);

  if (!user) {
    user = { id: store.createId("usr"), externalId: identity.externalId, email: identity.email, name: identity.name, createdAt: now() };
    db.users.push(user);
  }
  const userId = user.id;

  // Only the user's own memberships; with none left (say they were removed from every workspace)
  // they get a fresh personal workspace, never someone else's.
  const preferred = identity.workspaceId ? db.memberships.find((m) => m.userId === userId && m.workspaceId === identity.workspaceId) : undefined;
  if (identity.workspaceId && !preferred) throw new Error("No workspace membership for this account.");
  let membership = preferred ?? db.memberships.find((m) => m.userId === userId);
  if (!membership) {
    const workspaceId = store.createId("wks");
    db.workspaces.push({ id: workspaceId, ownerId: userId, name: `${identity.name.split(" ")[0]}'s Workspace`, slug: `${identity.name.toLowerCase().replace(/\s+/g, "-")}-${Math.random().toString(36).slice(2, 6)}`, plan: "Free", createdAt: now() });
    membership = { id: store.createId("mem"), workspaceId, userId, role: "Owner", createdAt: now() };
    db.memberships.push(membership);
    db.planState.push({ workspaceId, plan: "Free", status: "trialing", updatedAt: now() });
    store.writeDb(db);
  }
  const plan = db.planState.find((p) => p.workspaceId === membership.workspaceId)?.plan ?? "Free";
  const workspace = db.workspaces.find((entry) => entry.id === membership.workspaceId);
  if (!workspace || workspace.admetosEndedAt != null) throw new Error("No workspace membership for this account.");
  return { userId: user.id, workspaceId: membership.workspaceId, workspaceName: workspace.name, role: membership.role, plan, actorType: "user", actorId: user.id };
}

function getBundle(systemId: string): SystemBundle {
  const db = store.readDb();
  const system = db.systems.find((s) => s.id === systemId && !s.archivedAt);
  if (!system) throw new RequestIssue("System not found.");
  const usersById = new Map(db.users.map((u) => [u.id, u]));
  return {
    system,
    nodes: db.nodes.filter((n) => n.systemId === systemId),
    pipes: db.pipes
      .filter((p) => p.systemId === systemId)
      .map((p) => ({ ...p, fromNodeId: db.nodes.find((n) => n.portIds.includes(p.fromPortId))?.id, toNodeId: db.nodes.find((n) => n.portIds.includes(p.toPortId))?.id })),
    comments: db.comments.filter((c) => c.systemId === systemId),
    versions: db.versions.filter((v) => v.systemId === systemId),
    presence: db.presence.filter((p) => p.systemId === systemId).map((p) => ({ ...p, name: usersById.get(p.userId)?.name ?? p.name }))
  };
}

function authority(db: DbShape, workspaceId: string, level: Authority["level"], userId?: string) {
  const workspace = db.workspaces.find((w) => w.id === workspaceId);
  const member = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === (userId ?? workspace?.ownerId));
  return authorityFor(workspace, member, level, userId);
}

function checkProjectAccess(db: DbShape, request: Principal & { requiresOpen: boolean }, workspaceId: string, access: CommitAccess) {
  const { userId, actorId, requiresOpen } = request;
  if (request.workspaceId !== workspaceId) throw denied();
  const workspace = db.workspaces.find((w) => w.id === workspaceId);
  const issuer = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === userId);
  requireAccess(request, {
    workspace, role: issuer?.role, issuer,
    token: db.agentTokens.find((t) => t.id === actorId),
    blocked: (db.admetosAgentBlocks ?? []).some((row) => row.orgId === workspace?.admetosOrgId && "admetos:" + row.agentId === actorId),
    stop: requiresOpen ? db.documents.find((d) => d.kind === "rail_switch" && d.id === "ws:" + workspaceId) : null
  }, access);
}

async function metrics(request: MetricRequest): Promise<MetricResult> {
  const { workspaceId, update } = request;
  const find = (db: DbShape) => db.documents.find((d) => d.kind === METRICS && d.id === workspaceId);
  for (let tries = 0; tries < 5; tries++) {
    const db = store.readDb();
    const ws = db.workspaces.find((w) => w.id === workspaceId);
    if (!ws || ws.admetosEndedAt != null) return "denied";
    const row = find(db);
    if (row && row.workspaceId !== workspaceId) return "denied";
    const state = structuredClone(row?.data as Metrics | undefined) ?? initialize();
    const revision = state.rev;
    const previous = signal(state)?.id;
    const actor = principal(state, update);
    const grant = actor ? authority(db, workspaceId, "Admin", actor) : null;
    const { result, save, audit, events } = reduceMetrics(request, state, grant, !!ws.admetosOrgId, !!admetosBusConfig(), Date.now());
    if (!save) return result;
    const outbound = events?.length ? await recordEvents(workspaceId, events) : [];
    // Creating an envelope is async. Never overwrite a competing policy edit or lost grant.
    const live = store.readDb();
    const existing = find(live);
    if (((existing?.data as Metrics | undefined)?.rev ?? -1) !== revision ||
      (grant && !matchesAuthority(authority(live, workspaceId, "Admin", actor), grant))) continue;
    const ts = now();
    if (existing) Object.assign(existing, { data: save, updatedAt: ts });
    else live.documents.push({ id: workspaceId, workspaceId, kind: METRICS, data: save, createdAt: ts, updatedAt: ts });
    const next = signal(save);
    if (previous !== next?.id) {
      live.documents = live.documents.filter((d) => !(d.kind === ALERTS && d.workspaceId === workspaceId));
      if (next) live.documents.push({ id: workspaceId, kind: ALERTS, workspaceId, data: next, createdAt: ts, updatedAt: ts });
    }
    if (audit) live.audits.push({ id: store.createId("aud"), ...audit });
    for (const message of outbound) enqueue(live, message);
    store.writeDb(live);
    if (previous !== next?.id) invalidateLocal(workspaceId);
    return result;
  }
  return "stale";
}

export function createMockRepositories(): RepositorySet {
  return {
    documents: {
      atomicRunLimit: true,
      metrics,
      async screenStatus(input) {
        const db=store.readDb();
        checkProjectAccess(db, {...input.actor,requiresOpen:false}, input.actor.workspaceId, SCREEN_ACCESS);
        const find=(kind:string,id:string)=>db.documents.find(d=>d.kind===kind && d.id===id);
        return screenHead(input,find(SWEEP_KIND,input.id),find(PART_KIND,input.key));
      },
      async eventsReady() { return Boolean(admetosBusConfig()); },
      async get(kind, id) {
        const doc = store.readDb().documents.find((d) => d.kind === kind && d.id === id);
        return (doc as any) ?? null;
      },
      async put(input) {
        const db = store.readDb();
        const existing = db.documents.find((d) => d.kind === input.kind && d.id === input.id);
        assertDocumentWorkspace(existing, input.workspaceId);
        const ts = now();
        if (existing) {
          Object.assign(existing, { workspaceId: input.workspaceId, refId: input.refId, data: input.data, updatedAt: ts });
          store.writeDb(db);
          return existing as any;
        }
        const doc = { ...input, createdAt: ts, updatedAt: ts };
        db.documents.push(doc);
        store.writeDb(db);
        return doc as any;
      },
      async list(kind, filter) {
        const workspaceId = listWorkspace(filter);
        return store
          .readDb()
          .documents.filter((d) => d.kind === kind && (!workspaceId || d.workspaceId === workspaceId) && (!filter.refId || d.refId === filter.refId)) as any;
      },
      async byCreation(kind, workspaceId, refId, limit, order) {
        listWorkspace({ workspaceId });
        const rows = store.readDb().documents.filter((d) => d.workspaceId === workspaceId && d.kind === kind && d.refId === refId);
        return (order === "asc" ? rows : rows.reverse()).slice(0, Math.min(250, Math.max(1, Math.trunc(limit)))) as never;
      },
      async recent(kind, workspaceId, limit, refId, oldest) {
        listWorkspace({ workspaceId });
        return store.readDb().documents.filter((d) => d.workspaceId === workspaceId && d.kind === kind && (refId === undefined || d.refId === refId))
          .reverse().sort((a, b) => (oldest ? -1 : 1) * b.updatedAt.localeCompare(a.updatedAt)).slice(0, Math.min(250, Math.max(1, Math.trunc(limit)))) as never;
      },
      async remove(kind, id) {
        const db = store.readDb();
        db.documents = db.documents.filter((d) => !(d.kind === kind && d.id === id));
        store.writeDb(db);
      },
      async commit(input) {
        const events = await recordEvents(input.put.workspaceId, input.events);
        // Read, compare and write in one synchronous step: nothing can interleave.
        const db = store.readDb();
        const ts = now();
        const existing = db.documents.find((d) => d.kind === input.put.kind && d.id === input.put.id);
        const currentRev = existing ? Number((existing.data as { rev?: number } | undefined)?.rev ?? 0) : -1;
        if (currentRev !== input.put.expectedRev) return { ok: false as const, currentRev };
        if (input.put.kind === DIRECTORY && (input.put.data as { enabled: boolean }).enabled && !admetosBusConfig()) return { ok: false as const, currentRev };
        if (input.dispatch) checkProjectAccess(db, input.dispatch, input.put.workspaceId, documentAccess(input.put));
        if (input.guard) {
          const guard = input.guard;
          if (guard.notAfter !== undefined && Date.now() >= guard.notAfter) return { ok: false as const, currentRev };
          const grant = guard.authority;
          if (grant && !matchesAuthority(authority(db, input.put.workspaceId, grant.level, grant.userId), grant)) return { ok: false as const, currentRev };
          const releases = guard.releases;
          if (releases && (releases.versions.length > MAX_REVIEWED_RELEASES || releases.versions.some((v) =>
            !sameRelease(input.put.workspaceId, v, db.documents.find((d) => d.kind === releases.kind && d.id === v.id))))) {
            return { ok: false as const, currentRev };
          }
          const admissions = guard.admissions;
          if (admissions) {
            const rows = db.documents.filter((d) => d.workspaceId === input.put.workspaceId && d.kind === admissions.kind &&
              d.refId === admissions.refId).reverse().slice(0, ADMISSION_LIMIT);
            if (!stillReviewed(admissions.keys, rows)) return { ok: false as const, currentRev };
          }
          const parent = db.documents.find((d) => d.kind === guard.kind && d.id === guard.id);
          if (!parent || parent.workspaceId !== input.put.workspaceId || ((parent.data as { rev?: number }).rev ?? 0) !== guard.expectedRev) {
            return { ok: false as const, currentRev };
          }
        }
        if (input.freeStart) {
          const refId = startWindow(input.put.workspaceId, input.inserts);
          const usage = db.documents.filter(d => d.kind === USAGE_KIND && d.workspaceId === input.put.workspaceId &&
            d.refId === refId && (d.data as { metric?: unknown } | null)?.metric === START_METRIC);
          if (!runFits(usage)) return { ok: false as const, currentRev, limit: "runs" as const };
        }
        const { expectedRev: _expectedRev, ...put } = input.put;
        for (const doc of [put, ...(input.inserts ?? [])]) assertDocumentWorkspace(db.documents.find((d) => d.kind === doc.kind && d.id === doc.id), doc.workspaceId);
        for (const doc of [put, ...(input.inserts ?? [])]) {
          const found = db.documents.find((d) => d.kind === doc.kind && d.id === doc.id);
          if (found && doc.kind === USAGE_KIND && doc !== put) throw new Error("usage_receipt_exists");
          if (found) Object.assign(found, { workspaceId: doc.workspaceId, refId: doc.refId, data: doc.data, updatedAt: ts });
          else db.documents.push({ ...doc, createdAt: ts, updatedAt: ts } as never);
        }
        for (const row of events) enqueue(db, row);
        store.writeDb(db);
        if (input.inserts?.some((d) => d.kind.startsWith("cloud_") && d.kind.endsWith("_summary"))) invalidateLocal(put.workspaceId);
        return { ok: true as const };
      }
    },
    users: {
      provision,
      async findByEmail(email) {
        const user = store.readDb().users.find((u) => u.email === email);
        return user ? { id: user.id, email: user.email, name: user.name } : null;
      },
      async admetosSubject(userId) {
        const bus = admetosBusConfig();
        const db = store.readDb();
        const user = db.users.find((u) => u.id === userId);
        if (!bus || !user) return null;
        return linkedSubject(db.admetosIdentities.filter((i) => i.externalId === user.externalId), bus.issuer);
      },
      async rename(externalId, name) {
        const db = store.readDb();
        const user = db.users.find((u) => u.externalId === externalId);
        if (user) {
          user.name = name;
          store.writeDb(db);
        }
      }
    },
    workspaces: {
      async getPlan(workspaceId) {
        return store.readDb().planState.find((p) => p.workspaceId === workspaceId)?.plan ?? "Free";
      }
    },
    memberships: {
      async authority(workspaceId, level, userId) { return authority(store.readDb(), workspaceId, level, userId); },
      async add(workspaceId, userId, role) {
        const db = store.readDb();
        const exists = db.memberships.some((m) => m.workspaceId === workspaceId && m.userId === userId);
        if (!exists) {
          db.memberships.push({ id: store.createId("mem"), workspaceId, userId, role, createdAt: now() });
          store.writeDb(db);
        }
      },
      async list(workspaceId) {
        const db = store.readDb();
        const users = new Map(db.users.map((u) => [u.id, u]));
        return db.memberships.filter((m) => m.workspaceId === workspaceId).map((m) => ({ userId: m.userId, role: m.role, name: users.get(m.userId)?.name, email: users.get(m.userId)?.email }));
      },
      async updateRole(workspaceId, userId, role) {
        const db = store.readDb();
        const row = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === userId);
        if (!row) throw new RequestIssue("Membership not found.");
        row.role = role;
        store.writeDb(db);
      },
      async remove(workspaceId, userId) {
        const db = store.readDb();
        db.memberships = db.memberships.filter((m) => !(m.workspaceId === workspaceId && m.userId === userId));
        store.writeDb(db);
      },
      async transferOwnership(workspaceId, fromUserId, toUserId) {
        const db = store.readDb();
        const from = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === fromUserId);
        const to = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === toUserId);
        const workspace = db.workspaces.find((w) => w.id === workspaceId);
        if (!from || !to || !workspace || from.role !== "Owner") throw new RequestIssue("Ownership can only move from the Owner to another member.");
        from.role = "Admin";
        to.role = "Owner";
        workspace.ownerId = toUserId;
        store.writeDb(db);
      }
    },
    systems: {
      async list(workspaceId) {
        return store.readDb().systems.filter((system) => system.workspaceId === workspaceId);
      },
      async create(input) {
        const systemId = store.createId("sys");
        const at = Date.now();
        const event = await systemEvent("system.created", { id: systemId, workspaceId: input.workspaceId, name: input.name }, at);
        // One read and one write: the system and its outbox row land together.
        const db = store.readDb();
        db.systems.push({ id: systemId, workspaceId: input.workspaceId, name: input.name, description: input.description, createdBy: input.userId, createdAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString() });
        enqueue(db, event);
        store.writeDb(db);
        return systemId;
      },
      async get(systemId) {
        return store.readDb().systems.find((s) => s.id === systemId) ?? null;
      },
      async getBundle(systemId) {
        return getBundle(systemId);
      },
      async ownerOf(ref) {
        const db = store.readDb();
        const systemId = ref.systemId ?? (ref.nodeId ? db.nodes.find((n) => n.id === ref.nodeId)?.systemId : undefined) ?? (ref.pipeId ? db.pipes.find((p) => p.id === ref.pipeId)?.systemId : undefined);
        const system = systemId ? db.systems.find((s) => s.id === systemId) : undefined;
        return system ? { systemId: system.id, workspaceId: system.workspaceId } : null;
      },
      async update(systemId, patch) {
        const db = store.readDb();
        const system = db.systems.find((s) => s.id === systemId);
        if (!system) throw new RequestIssue("System not found.");
        if (patch.name !== undefined) system.name = patch.name;
        if (patch.description !== undefined) system.description = patch.description;
        system.updatedAt = now();
        store.writeDb(db);
      },
      async archive(systemId) {
        const at = Date.now();
        const archivedAt = new Date(at).toISOString();
        const current = store.readDb().systems.find((s) => s.id === systemId);
        if (!current) throw new RequestIssue("System not found.");
        const event = await systemEvent("system.archived", current, at, archivedAt);
        const db = store.readDb();
        const system = db.systems.find((s) => s.id === systemId);
        if (!system) throw new RequestIssue("System not found.");
        system.archivedAt = archivedAt;
        system.updatedAt = archivedAt;
        enqueue(db, event);
        store.writeDb(db);
      },
      async restore(systemId) {
        const db = store.readDb();
        const system = db.systems.find((s) => s.id === systemId);
        if (!system) throw new RequestIssue("System not found.");
        delete system.archivedAt;
        system.updatedAt = now();
        store.writeDb(db);
      }
    },
    graph: {
      async getNode(nodeId) {
        const node = store.readDb().nodes.find((n) => n.id === nodeId);
        return node ? { id: node.id, systemId: node.systemId } : null;
      },
      async getPipe(pipeId) {
        const pipe = store.readDb().pipes.find((p) => p.id === pipeId);
        return pipe ? { id: pipe.id, systemId: pipe.systemId } : null;
      },
      async addNode(input) {
        const db = store.readDb();
        const id = store.createId("n");
        db.nodes.push({ id, systemId: input.systemId, type: input.type as never, title: input.title, description: input.description, position: { x: input.x, y: input.y }, config: {}, portIds: [`${id}_in`, `${id}_out`] });
        store.writeDb(db);
        return id;
      },
      async updateNode(input) {
        const db = store.readDb();
        const node = db.nodes.find((n) => n.id === input.nodeId);
        if (!node) throw new RequestIssue("Node not found.");
        if (input.title !== undefined) node.title = input.title;
        if (input.description !== undefined) node.description = input.description;
        if (input.position) node.position = input.position;
        store.writeDb(db);
      },
      async deleteNode(nodeId) {
        const db = store.readDb();
        db.nodes = db.nodes.filter((n) => n.id !== nodeId);
        db.pipes = db.pipes.filter((pipe) => {
          const fromNodeId = db.nodes.find((n) => n.portIds.includes(pipe.fromPortId))?.id;
          const toNodeId = db.nodes.find((n) => n.portIds.includes(pipe.toPortId))?.id;
          return fromNodeId !== nodeId && toNodeId !== nodeId;
        });
        store.writeDb(db);
      },
      async addPipe(input) {
        const db = store.readDb();
        const fromNode = db.nodes.find((n) => n.id === input.fromNodeId);
        const toNode = db.nodes.find((n) => n.id === input.toNodeId);
        if (!fromNode || !toNode) throw new RequestIssue("Nodes not found.");
        const pipeId = store.createId("pipe");
        db.pipes.push({ id: pipeId, systemId: input.systemId, fromPortId: fromNode.portIds.find((pid) => pid.endsWith("_out")) ?? fromNode.portIds[0], toPortId: toNode.portIds.find((pid) => pid.endsWith("_in")) ?? toNode.portIds[0] });
        store.writeDb(db);
        return pipeId;
      },
      async deletePipe(pipeId) {
        const db = store.readDb();
        db.pipes = db.pipes.filter((p) => p.id !== pipeId);
        store.writeDb(db);
      }
    },
    comments: {
      async add(input) {
        const db = store.readDb();
        db.comments.push({ id: store.createId("com"), systemId: input.systemId, authorId: input.authorId, body: input.body, nodeId: input.nodeId, createdAt: now() });
        store.writeDb(db);
      }
    },
    versions: {
      async list(systemId) {
        return store.readDb().versions.filter((v) => v.systemId === systemId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      },
      async add(input) {
        const db = store.readDb();
        db.versions.push({ id: store.createId("ver"), systemId: input.systemId, name: input.name, authorId: input.authorId, createdAt: now(), snapshot: input.snapshot });
        store.writeDb(db);
      },
      async get(systemId, versionId) {
        return store.readDb().versions.find((v) => v.systemId === systemId && v.id === versionId) ?? null;
      },
      async restoreSnapshot(systemId, snapshot) {
        const parsed = JSON.parse(snapshot) as { nodes: Array<{ systemId: string }>; pipes: Array<{ systemId: string }> };
        const db = store.readDb();
        db.nodes = db.nodes.filter((n) => n.systemId !== systemId).concat((parsed.nodes as never[]).filter((n: any) => n.systemId === systemId));
        db.pipes = db.pipes.filter((p) => p.systemId !== systemId).concat((parsed.pipes as never[]).filter((p: any) => p.systemId === systemId));
        store.writeDb(db);
      }
    },
    invites: {
      async add(input) {
        const db = store.readDb();
        db.invites.push({ id: store.createId("inv"), workspaceId: input.workspaceId, email: input.email, role: input.role, token: input.token, status: "pending", invitedBy: input.invitedBy, createdAt: now(), expiresAt: input.expiresAt });
        store.writeDb(db);
      },
      async list(workspaceId) {
        return store.readDb().invites.filter((i) => i.workspaceId === workspaceId).map((i) => ({ token: i.token, email: i.email, role: i.role, status: i.status, expiresAt: i.expiresAt }));
      },
      async getByToken(token) {
        const invite = store.readDb().invites.find((i) => i.token === token) ?? null;
        if (!invite) return null;
        return { workspaceId: invite.workspaceId, token: invite.token, email: invite.email, role: invite.role, status: invite.status, expiresAt: invite.expiresAt, invitedBy: invite.invitedBy };
      },
      async accept(token, userId, acceptor) {
        const db = store.readDb();
        const invite = db.invites.find((i) => i.token === token);
        if (!invite || !inviteAcceptable(invite, acceptor, Date.now())) throw new RequestIssue(INVITE_INVALID);
        invite.status = "accepted";
        invite.acceptedBy = userId;
        invite.acceptedAt = now();
        if (!db.memberships.some((m) => m.workspaceId === invite.workspaceId && m.userId === userId)) {
          db.memberships.push({ id: store.createId("mem"), workspaceId: invite.workspaceId, userId, role: invite.role, createdAt: now() });
        }
        store.writeDb(db);
      },
      async cancel(token) {
        const db = store.readDb();
        const invite = db.invites.find((i) => i.token === token);
        if (!invite) throw new RequestIssue("Invite not found.");
        invite.status = "canceled";
        invite.canceledAt = now();
        store.writeDb(db);
      }
    },
    presence: {
      async upsert(input) {
        const db = store.readDb();
        const user = db.users.find((u) => u.id === input.userId);
        db.presence = db.presence.filter((p) => !(p.systemId === input.systemId && p.userId === input.userId));
        db.presence.push({ id: store.createId("prs"), systemId: input.systemId, userId: input.userId, name: user?.name ?? "Unknown", selectedNodeId: input.selectedNodeId, updatedAt: now() });
        db.presence = db.presence.filter((item) => Date.now() - new Date(item.updatedAt).getTime() < 120000);
        store.writeDb(db);
      },
      async list(systemId) {
        return store.readDb().presence.filter((p) => p.systemId === systemId).map((p) => ({ ...p, editingTarget: undefined, cursor: undefined }));
      }
    },
    entitlements: {
      async applyBillingEvent(input) {
        // One read and one write of the store: the event id and the plan change land together.
        const db = store.readDb();
        if (db.billingEvents.some((e) => e.eventId === input.eventId)) return "duplicate";
        if (!db.workspaces.some((w) => w.id === input.workspaceId)) return "unknown_workspace";
        const existing = db.planState.find((p) => p.workspaceId === input.workspaceId);
        const outcome = billingEventOutcome(existing, input);
        db.billingEvents.push({ eventId: input.eventId, workspaceId: input.workspaceId, occurredAt: input.occurredAt, outcome, receivedAt: now() });
        if (outcome === "applied") {
          const next = { workspaceId: input.workspaceId, plan: input.plan, status: input.status, externalCustomerId: input.externalCustomerId ?? existing?.externalCustomerId, externalSubscriptionId: input.externalSubscriptionId ?? existing?.externalSubscriptionId, lastEventAt: input.occurredAt, updatedAt: now() };
          if (existing) Object.assign(existing, next);
          else db.planState.push(next);
        }
        store.writeDb(db);
        return outcome;
      },
      async getPlan(workspaceId: string): Promise<Plan> {
        return store.readDb().planState.find((p) => p.workspaceId === workspaceId)?.plan ?? "Free";
      },
      async getPlanState(workspaceId) {
        const row = store.readDb().planState.find((p) => p.workspaceId === workspaceId);
        return { plan: row?.plan ?? "Free", status: row?.status ?? "trialing", externalCustomerId: row?.externalCustomerId };
      },
      async getBillingCustomerId(workspaceId) {
        return store.readDb().planState.find((p) => p.workspaceId === workspaceId)?.externalCustomerId ?? null;
      },
      async upsertPlanState(input) {
        const db = store.readDb();
        const existing = db.planState.find((p) => p.workspaceId === input.workspaceId);
        if (existing) {
          existing.plan = input.plan;
          existing.status = input.status;
          existing.externalCustomerId = input.externalCustomerId;
          existing.externalSubscriptionId = input.externalSubscriptionId;
          existing.updatedAt = now();
        } else {
          db.planState.push({ workspaceId: input.workspaceId, plan: input.plan, status: input.status, externalCustomerId: input.externalCustomerId, externalSubscriptionId: input.externalSubscriptionId, updatedAt: now() });
        }
        store.writeDb(db);
      }
    },
    feedback: {
      async create(input) {
        const db = store.readDb();
        db.feedback = db.feedback ?? [];
        const id = store.createId("fbk");
        db.feedback.push({
          id,
          workspaceId: input.workspaceId,
          createdBy: input.createdBy,
          actorType: input.actorType,
          actorId: input.actorId,
          category: input.category,
          severity: input.severity,
          summary: input.summary,
          details: input.details,
          page: input.page,
          systemId: input.systemId,
          userEmail: input.userEmail,
          status: "new",
          createdAt: now(),
          updatedAt: now()
        });
        store.writeDb(db);
        return { id };
      },
      async list(workspaceId, filter) {
        const db = store.readDb();
        const feedback = db.feedback ?? [];
        let rows = feedback.filter((item) => item.workspaceId === workspaceId);
        if (filter?.status) rows = rows.filter((item) => item.status === filter.status);
        if (filter?.category) rows = rows.filter((item) => item.category === filter.category);
        return rows.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, filter?.limit ?? 100);
      },
      async updateStatus(input) {
        const db = store.readDb();
        db.feedback = db.feedback ?? [];
        const row = db.feedback.find((item) => item.workspaceId === input.workspaceId && item.id === input.id);
        if (!row) throw new RequestIssue("Feedback not found.");
        row.status = input.status;
        row.updatedAt = now();
        store.writeDb(db);
      }
    },
    agentTokens: {
      async create(input) {
        const id = store.createId("agt");
        const db = store.readDb();
        const member = db.memberships.find((m) => m.workspaceId === input.workspaceId && m.userId === input.createdByUserId);
        const workspace = db.workspaces.find((w) => w.id === input.workspaceId);
        if (!member || !workspace || workspace.admetosEndedAt != null) throw new RequestIssue("Membership required.", 403);
        db.agentTokens.push({
          id, membershipId: member.id,
          workspaceId: input.workspaceId,
          name: input.name,
          capabilities: input.mcp ? [] : input.capabilities,
          mcp: input.mcp,
          systemId: input.systemId,
          tokenHash: input.tokenHash,
          tokenPreview: input.tokenPreview,
          expiresAt: input.expiresAt,
          createdByUserId: input.createdByUserId,
          createdAt: now()
        });
        store.writeDb(db);
        return { id };
      },
      async list(workspaceId) {
        const db = store.readDb();
        const issuers = new Map(db.memberships.filter((m) => m.workspaceId === workspaceId).map((m) => [m.userId, m]));
        return db.agentTokens
          .filter((token) => token.workspaceId === workspaceId)
          .map((token) => ({
            id: token.id,
            name: token.name,
            capabilities: token.capabilities, mcp: token.mcp,
            systemId: token.systemId,
            tokenPreview: token.tokenPreview,
            issuerDetached: !issuerMatches(token, issuers.get(token.createdByUserId)),
            createdByUserId: token.createdByUserId,
            createdAt: token.createdAt,
            lastUsedAt: token.lastUsedAt,
            reviewedBy: token.reviewedBy,
            reviewedAt: token.reviewedAt,
            reviewDueAt: token.reviewDueAt,
            revision: token.revision ?? 0,
            pausedAt: token.pausedAt,
            expiresAt: token.expiresAt,
            revokedAt: token.revokedAt
          }));
      },
      async revoke(id) {
        const db = store.readDb();
        const token = db.agentTokens.find((row) => row.id === id);
        if (!token) throw new RequestIssue("Agent token not found.");
        token.revokedAt = now();
        store.writeDb(db);
      },
      async findByHash(tokenHash) {
        const token = store.readDb().agentTokens.find((row) => row.tokenHash === tokenHash) ?? null;
        if (!token) return null;
        return {
          id: token.id,
          workspaceId: token.workspaceId,
          name: token.name,
          capabilities: token.capabilities, mcp: token.mcp,
          systemId: token.systemId,
          createdByUserId: token.createdByUserId,
          pausedAt: token.pausedAt,
          expiresAt: token.expiresAt,
          revokedAt: token.revokedAt
        };
      },
      async change(request) {
        const db = store.readDb();
        const { userId, workspaceId, tokenId } = request;
        const token = db.agentTokens.find((t) => t.id === tokenId);
        const workspace = db.workspaces.find((row) => row.id === workspaceId);
        if (!token || !workspace || workspace.admetosEndedAt != null) return "unavailable";
        const member = db.memberships.find((m) => m.userId === userId && m.workspaceId === workspaceId);
        const at = Date.now();
        const issuer = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === token.createdByUserId);
        const decision = grantChange({ ...token, issuerDetached: !issuerMatches(token, issuer) }, request, member?.role, at);
        if (decision.result !== "changed") return decision.result;
        Object.assign(token, decision.patch);
        db.audits.push({
          id: store.createId("aud"), workspaceId, actorType: "user", actorId: userId,
          action: "token." + request.change.action, targetType: "agent_token", targetId: tokenId,
          outcome: "success", createdAt: new Date(at).toISOString(), metadata: decision.metadata, systemId: token.systemId
        });
        store.writeDb(db);
        return decision.result;
      },
      async authenticate(tokenHash) {
        const db = store.readDb();
        const token = db.agentTokens.find((row) => row.tokenHash === tokenHash);
        const at = Date.now();
        if (!token || grantStatus(token, at) !== "active") return null;
        const { workspaceId, id, capabilities, systemId, createdByUserId } = token;
        const workspace = db.workspaces.find((w) => w.id === workspaceId);
        const member = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === createdByUserId);
        if (!workspace || workspace.admetosEndedAt != null || !member || !issuerMatches(token, member)) return null;
        if (!token.lastUsedAt || at - Date.parse(token.lastUsedAt) >= 1000) {
          token.lastUsedAt = new Date(at).toISOString();
          store.writeDb(db);
        }
        return { id, workspaceId, capabilities, mcp:token.mcp, systemId, createdByUserId, role: member.role };
      }
    },
    audits: {
      async add(input) {
        const db = store.readDb();
        db.audits.push({
          id: store.createId("aud"),
          actorType: input.actorType,
          actorId: input.actorId,
          workspaceId: input.workspaceId,
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId,
          outcome: input.outcome,
          metadata: input.metadata,
          systemId: input.systemId,
          createdAt: now()
        });
        store.writeDb(db);
      },
      async list(workspaceId, filter) {
        return matchingAudits(workspaceId, filter).slice(0, filter?.limit ?? 500);
      },
      async page(workspaceId, filter) {
        const rows = matchingAudits(workspaceId, filter);
        const start = Math.max(0, Number.parseInt(filter?.cursor ?? "0", 10) || 0);
        const end = start + Math.min(Math.max(filter?.limit ?? AUDIT_PAGE_SIZE, 1), 500);
        return { items: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null };
      }
    },
    idempotency: {
      async get(input) {
        const row = store.readDb().idempotency.find((i) => i.workspaceId === input.workspaceId && i.actorId === input.actorId && i.route === input.route && i.key === input.key) ?? null;
        if (!row) return null;
        return { requestHash: row.requestHash, responseJson: row.responseJson, statusCode: row.statusCode };
      },
      async put(input) {
        const db = store.readDb();
        db.idempotency.push({ id: store.createId("idem"), ...input, createdAt: now() });
        store.writeDb(db);
      }
    },
    rateLimits: {
      async consume(input) {
        const db = store.readDb();
        const windowStart = new Date(Math.floor(new Date(input.now).getTime() / (input.windowSeconds * 1000)) * input.windowSeconds * 1000).toISOString();
        let row = db.rateLimits.find((r) => r.bucket === input.bucket && r.windowStart === windowStart);
        if (!row) {
          row = { id: store.createId("rte"), bucket: input.bucket, windowStart, count: 0, updatedAt: input.now };
          db.rateLimits.push(row);
        }
        const units = input.units ?? 1;
        if (!Number.isSafeInteger(units) || units < 1 || units > 100) throw new Error("Invalid rate limit units.");
        row.count += units;
        row.updatedAt = input.now;
        store.writeDb(db);
        const allowed = row.count <= input.limit;
        return { allowed, remaining: Math.max(0, input.limit - row.count), retryAfterSeconds: allowed ? 0 : secondsToWindowEnd(input.now, input.windowSeconds) };
      }
    },
    agentBuilder: {
      async createSession(input) {
        const db = store.readDb();
        const session = { id: store.createId("as"), workspaceId: input.workspaceId, systemId: input.systemId, title: input.title, createdBy: input.createdBy, createdAt: now(), updatedAt: now() };
        db.agentSessions.push(session);
        store.writeDb(db);
        return session;
      },
      async listSessions(input) {
        return store.readDb().agentSessions.filter((item) => item.workspaceId === input.workspaceId && (!input.systemId || item.systemId === input.systemId));
      },
      async createRun(input) {
        const db = store.readDb();
        const run = { id: store.createId("run"), sessionId: input.sessionId, workspaceId: input.workspaceId, systemId: input.systemId, status: "created" as const, userMessageId: input.userMessageId, createdAt: now(), updatedAt: now() };
        db.agentRuns.push(run);
        store.writeDb(db);
        return run;
      },
      async updateRun(input) {
        const db = store.readDb();
        const run = db.agentRuns.find((item) => item.id === input.runId);
        if (input.expectedStatus !== undefined && run?.status !== input.expectedStatus) throw new RequestIssue("agent_state_changed", 409);
        if (!run) return;
        run.status = input.status;
        run.startedAt = input.startedAt ?? run.startedAt;
        run.endedAt = input.endedAt ?? run.endedAt;
        run.error = input.error ?? run.error;
        run.updatedAt = now();
        store.writeDb(db);
      },
      async getRun(runId) {
        return store.readDb().agentRuns.find((item) => item.id === runId) ?? null;
      },
      async addMessage(input) {
        const db = store.readDb();
        const message = { id: store.createId("msg"), sessionId: input.sessionId, runId: input.runId, workspaceId: input.workspaceId, systemId: input.systemId, role: input.role, body: input.body, createdAt: now() };
        db.runMessages.push(message);
        store.writeDb(db);
        return message;
      },
      async listMessages(input) {
        return store.readDb().runMessages.filter((item) => item.sessionId === input.sessionId);
      },
      async addEvent(input) {
        const db = store.readDb();
        const event = { ...input, id: store.createId("evt") };
        db.runEvents.push(event);
        store.writeDb(db);
        return event;
      },
      async listRunEvents(input) {
        return store.readDb().runEvents.filter((item) => (!input.runId || item.runId === input.runId) && (!input.sessionId || item.sessionId === input.sessionId)).sort((a, b) => a.sequence - b.sequence);
      },
      async addProposal(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("prop") };
        db.graphActionProposals.push(row);
        store.writeDb(db);
        return row;
      },
      async listProposals(input) {
        return store.readDb().graphActionProposals
          .filter((item) => (!input.workspaceId || item.workspaceId === input.workspaceId) && (!input.runId || item.runId === input.runId) && (!input.systemId || item.targetSystemId === input.systemId) && (!input.status || item.status === input.status))
          .sort((a, b) => a.sequence - b.sequence);
      },
      async updateProposal(input) {
        const db = store.readDb();
        const row = db.graphActionProposals.find((item) => item.id === input.proposalId);
        if (input.expectedStatus !== undefined && row?.status !== input.expectedStatus) throw new RequestIssue("agent_state_changed", 409);
        if (!row) return;
        row.status = input.status;
        row.appliedAt = input.appliedAt ?? row.appliedAt;
        row.reviewDecision = input.reviewDecision ?? row.reviewDecision;
        row.error = input.error ?? row.error;
        store.writeDb(db);
      },
      async getProposal(proposalId) {
        return store.readDb().graphActionProposals.find((item) => item.id === proposalId) ?? null;
      },
      async addAppliedAction(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("applied") };
        db.appliedGraphActions.push(row);
        store.writeDb(db);
        return row;
      },
      async listAppliedActions(input) {
        return store.readDb().appliedGraphActions.filter((item) => (!input.runId || item.runId === input.runId) && (!input.systemId || item.targetSystemId === input.systemId));
      },
      async upsertPlan(input) {
        const db = store.readDb();
        const existing = input.planId ? db.runPlans.find((row) => row.id === input.planId) : db.runPlans.find((row) => row.runId === input.runId);
        if (existing) {
          existing.summary = input.summary;
          existing.status = input.status;
          existing.confidence = input.confidence;
          existing.requiresApproval = input.requiresApproval;
          existing.steps = input.steps;
          existing.updatedAt = now();
          store.writeDb(db);
          return existing;
        }
        const row = { id: store.createId("plan"), runId: input.runId, workspaceId: input.workspaceId, systemId: input.systemId, summary: input.summary, status: input.status, confidence: input.confidence, requiresApproval: input.requiresApproval, steps: input.steps, createdAt: now(), updatedAt: now() };
        db.runPlans.push(row);
        store.writeDb(db);
        return row;
      },
      async getPlan(runId) {
        return store.readDb().runPlans.find((row) => row.runId === runId) ?? null;
      },
      async addToolCall(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("tool") };
        db.toolCalls.push(row);
        store.writeDb(db);
        return row;
      },
      async listToolCalls(input) {
        return store.readDb().toolCalls.filter((row) => row.runId === input.runId);
      },
      async addApprovalRequest(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("apr") };
        db.approvalRequests.push(row);
        store.writeDb(db);
        return row;
      },
      async listApprovalRequests(input) {
        return store.readDb().approvalRequests.filter((row) => (!input.runId || row.runId === input.runId) && (!input.systemId || row.systemId === input.systemId) && (!input.status || row.status === input.status));
      },
      async getApprovalRequest(id) {
        return store.readDb().approvalRequests.find((row) => row.id === id) ?? null;
      },
      async updateApprovalRequest(input) {
        const db = store.readDb();
        const row = db.approvalRequests.find((item) => item.id === input.requestId);
        if (input.expectedStatus !== undefined && row?.status !== input.expectedStatus) throw new RequestIssue("agent_state_changed", 409);
        if (!row) return;
        row.status = input.status;
        row.decidedAt = input.decidedAt ?? row.decidedAt;
        row.decidedBy = input.decidedBy ?? row.decidedBy;
        row.decisionNote = input.decisionNote ?? row.decisionNote;
        store.writeDb(db);
      },
      async addStageRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("stage") };
        db.stageRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listStageRecords(input) {
        return store.readDb().stageRecords.filter((row) => row.runId === input.runId);
      },
      async addPlanRevision(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("prv") };
        db.planRevisions.push(row);
        store.writeDb(db);
        return row;
      },
      async listPlanRevisions(input) {
        return store.readDb().planRevisions.filter((row) => row.runId === input.runId);
      },
      async addRoleActivity(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("role") };
        db.roleActivities.push(row);
        store.writeDb(db);
        return row;
      },
      async listRoleActivities(input) {
        return store.readDb().roleActivities.filter((row) => row.runId === input.runId);
      },
      async addProposalBatch(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("batch") };
        db.proposalBatches.push(row);
        store.writeDb(db);
        return row;
      },
      async updateProposalBatch(input) {
        const db = store.readDb();
        const row = db.proposalBatches.find((item) => item.id === input.batchId);
        if (!row) return;
        row.status = input.status;
        row.updatedAt = input.updatedAt ?? now();
        row.reviewerNote = input.reviewerNote ?? row.reviewerNote;
        store.writeDb(db);
      },
      async listProposalBatches(input) {
        return store.readDb().proposalBatches.filter((row) => row.runId === input.runId);
      },
      async addSubAgentTask(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("sat") };
        db.subAgentTasks.push(row);
        store.writeDb(db);
        return row;
      },
      async updateSubAgentTask(input) {
        const db = store.readDb();
        const row = db.subAgentTasks.find((item) => item.id === input.taskId);
        if (!row) return;
        row.status = input.status;
        row.startedAt = input.startedAt ?? row.startedAt;
        row.completedAt = input.completedAt ?? row.completedAt;
        row.error = input.error ?? row.error;
        store.writeDb(db);
      },
      async listSubAgentTasks(input) {
        return store.readDb().subAgentTasks.filter((row) => row.runId === input.runId);
      },
      async addSubAgentResult(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("sar") };
        db.subAgentResults.push(row);
        store.writeDb(db);
        return row;
      },
      async listSubAgentResults(input) {
        return store.readDb().subAgentResults.filter((row) => row.runId === input.runId);
      },
      async addSkillInvocation(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("ski") };
        db.skillInvocations.push(row);
        store.writeDb(db);
        return row;
      },
      async listSkillInvocations(input) {
        return store.readDb().skillInvocations.filter((row) => row.runId === input.runId);
      },
      async addOrchestrationStep(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("orc") };
        db.orchestrationSteps.push(row);
        store.writeDb(db);
        return row;
      },
      async listOrchestrationSteps(input) {
        return store.readDb().orchestrationSteps.filter((row) => row.runId === input.runId);
      },
      async addReconciliationRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("rec") };
        db.reconciliationRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listReconciliationRecords(input) {
        return store.readDb().reconciliationRecords.filter((row) => row.runId === input.runId);
      },
      async addEvaluationRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("eval") };
        db.evaluationRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listEvaluationRecords(input) {
        return store.readDb().evaluationRecords.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.runId || row.runId === input.runId)
          && (!input.scope || row.scope === input.scope)
        );
      },
      async addStrategyPerformanceRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("strperf") };
        db.strategyPerformanceRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listStrategyPerformanceRecords(input) {
        return store.readDb().strategyPerformanceRecords.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.strategyId || row.strategyId === input.strategyId)
          && (!input.runId || row.runId === input.runId)
        );
      },
      async addSkillPerformanceRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("skperf") };
        db.skillPerformanceRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listSkillPerformanceRecords(input) {
        return store.readDb().skillPerformanceRecords.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.runId || row.runId === input.runId)
          && (!input.skillId || row.skillId === input.skillId)
        );
      },
      async addPatternPromotionRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("pprom") };
        db.patternPromotionRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listPatternPromotionRecords(input) {
        return store.readDb().patternPromotionRecords.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.patternArtifactId || row.patternArtifactId === input.patternArtifactId)
        );
      },
      async addPatternDemotionRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("pdem") };
        db.patternDemotionRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listPatternDemotionRecords(input) {
        return store.readDb().patternDemotionRecords.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.patternArtifactId || row.patternArtifactId === input.patternArtifactId)
        );
      },
      async addLearningArtifact(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("learn") };
        db.learningArtifacts.push(row);
        store.writeDb(db);
        return row;
      },
      async listLearningArtifacts(input) {
        return store.readDb().learningArtifacts.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.runId || row.runId === input.runId)
        );
      },
      async upsertRunReviewer(input) {
        const db = store.readDb();
        const existing = db.runReviewers.find((row) => row.runId === input.runId && row.userId === input.userId);
        if (existing) {
          Object.assign(existing, input, { updatedAt: now() });
          store.writeDb(db);
          return existing;
        }
        const row = { ...input, id: store.createId("rvw"), updatedAt: input.updatedAt ?? now() };
        db.runReviewers.push(row);
        store.writeDb(db);
        return row;
      },
      async listRunReviewers(input) { return store.readDb().runReviewers.filter((row) => row.runId === input.runId); },
      async upsertSharedRunVisibility(input) {
        const db = store.readDb();
        const existing = db.sharedRunVisibility.find((row) => row.runId === input.runId && row.userId === input.userId);
        if (existing) {
          Object.assign(existing, input, { updatedAt: now(), viewedAt: now() });
          store.writeDb(db);
          return existing;
        }
        const row = { ...input, id: store.createId("rvis"), viewedAt: input.viewedAt ?? now(), updatedAt: input.updatedAt ?? now() };
        db.sharedRunVisibility.push(row);
        store.writeDb(db);
        return row;
      },
      async listSharedRunVisibility(input) { return store.readDb().sharedRunVisibility.filter((row) => row.runId === input.runId); },
      async addReviewThread(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("thr") };
        db.reviewThreads.push(row);
        store.writeDb(db);
        return row;
      },
      async listReviewThreads(input) { return store.readDb().reviewThreads.filter((row) => row.runId === input.runId && (!input.targetType || row.targetType === input.targetType) && (!input.targetId || row.targetId === input.targetId)); },
      async resolveReviewThread(input) {
        const db = store.readDb();
        const row = db.reviewThreads.find((item) => item.id === input.threadId && item.workspaceId === input.workspaceId);
        if (!row) return false;
        row.status = input.status;
        row.resolvedBy = input.resolvedBy;
        row.resolvedAt = input.resolvedAt;
        store.writeDb(db);
        return true;
      },
      async addReviewComment(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("rcom") };
        db.reviewComments.push(row);
        store.writeDb(db);
        return row;
      },
      async listReviewComments(input) { return store.readDb().reviewComments.filter((row) => row.runId === input.runId && (!input.threadId || row.threadId === input.threadId) && (!input.targetType || row.targetType === input.targetType) && (!input.targetId || row.targetId === input.targetId)); },
      async addReviewDecisionRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("rdec") };
        db.reviewDecisionRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listReviewDecisionRecords(input) { return store.readDb().reviewDecisionRecords.filter((row) => row.runId === input.runId && (!input.approvalRequestId || row.approvalRequestId === input.approvalRequestId) && (!input.batchId || row.batchId === input.batchId)); },
      async addApprovalParticipantRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("apr") };
        db.approvalParticipantRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listApprovalParticipantRecords(input) { return store.readDb().approvalParticipantRecords.filter((row) => row.runId === input.runId && (!input.approvalRequestId || row.approvalRequestId === input.approvalRequestId)); },
      async addHandoffRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("hof") };
        db.handoffRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listHandoffRecords(input) { return store.readDb().handoffRecords.filter((row) => row.runId === input.runId); },
      async updateHandoffStatus(input) {
        const db = store.readDb();
        const row = db.handoffRecords.find((item) => item.id === input.handoffId && item.workspaceId === input.workspaceId);
        if (!row) return false;
        row.status = input.status;
        row.respondedAt = input.respondedAt ?? now();
        store.writeDb(db);
        return true;
      },
      async addRevisionRequest(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("revreq") };
        db.revisionRequests.push(row);
        store.writeDb(db);
        return row;
      },
      async listRevisionRequests(input) { return store.readDb().revisionRequests.filter((row) => row.runId === input.runId && (!input.status || row.status === input.status)); },
      async updateRevisionRequest(input) {
        const db = store.readDb();
        const row = db.revisionRequests.find((item) => item.id === input.revisionRequestId && item.workspaceId === input.workspaceId);
        if (!row) return;
        row.status = input.status;
        row.resolvedAt = input.resolvedAt ?? now();
        store.writeDb(db);
      },
      async upsertAgentPolicy({ expectedUpdatedAt, ...input }) {
        const db = store.readDb();
        const existing = db.agentPolicies.find((row) => row.workspaceId === input.workspaceId && row.systemId === input.systemId);
        if (expectedUpdatedAt !== undefined && (existing?.updatedAt ?? new Date(0).toISOString()) !== expectedUpdatedAt) {
          throw new RequestIssue("agent_policy_changed", 409);
        }
        if (existing) {
          Object.assign(existing, input, { updatedAt: input.updatedAt ?? now() });
          store.writeDb(db);
          return existing;
        }
        const row = { ...input, id: input.id ?? store.createId("pol"), createdAt: input.createdAt ?? now(), updatedAt: input.updatedAt ?? now() };
        db.agentPolicies.push(row as any);
        store.writeDb(db);
        return row as any;
      },
      async getAgentPolicy(input) {
        return store.readDb().agentPolicies.find((row) => row.workspaceId === input.workspaceId && row.systemId === input.systemId) ?? store.readDb().agentPolicies.find((row) => row.workspaceId === input.workspaceId && !row.systemId) ?? null;
      },
      async addRunPolicySnapshot(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("rps") };
        db.runPolicySnapshots.push(row);
        store.writeDb(db);
        return row;
      },
      async getRunPolicySnapshot(input) { return store.readDb().runPolicySnapshots.find((row) => row.runId === input.runId) ?? null; },
      async addPolicyDecisionRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("pdr") };
        db.policyDecisionRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listPolicyDecisionRecords(input) { return store.readDb().policyDecisionRecords.filter((row) => row.runId === input.runId); },
      async upsertRuntimeUsageRecord(input) {
        const db = store.readDb();
        const existing = db.runtimeUsageRecords.find((row) => row.runId === input.runId);
        if (existing) {
          Object.assign(existing, input, { updatedAt: input.updatedAt ?? now() });
          store.writeDb(db);
          return existing;
        }
        const row = { ...input, id: input.id ?? store.createId("rur"), createdAt: input.createdAt ?? now(), updatedAt: input.updatedAt ?? now() };
        db.runtimeUsageRecords.push(row as any);
        store.writeDb(db);
        return row as any;
      },
      async getRuntimeUsageRecord(input) { return store.readDb().runtimeUsageRecords.find((row) => row.runId === input.runId) ?? null; },
      async addEscalationRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("esc") };
        db.escalationRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listEscalationRecords(input) { return store.readDb().escalationRecords.filter((row) => row.runId === input.runId); }
    },
    agentMemory: {
      async addMemoryEntry(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("memr") };
        db.memoryEntries.push(row);
        store.writeDb(db);
        return row;
      },
      async listMemoryEntries(input) {
        return store.readDb().memoryEntries.filter((row) =>
          row.workspaceId === input.workspaceId
          && (!input.systemId || row.systemId === input.systemId)
          && (!input.sessionId || row.sessionId === input.sessionId)
          && (!input.runId || row.runId === input.runId)
          && (!input.status || row.status === input.status)
          && (!input.type || row.type === input.type)
        );
      },
      async updateMemoryEntry(input) {
        const db = store.readDb();
        const row = db.memoryEntries.find((item) => item.id === input.memoryEntryId);
        if (!row) return;
        row.status = input.status ?? row.status;
        row.confidence = input.confidence ?? row.confidence;
        row.updatedAt = input.updatedAt ?? now();
        store.writeDb(db);
      },
      async addBuilderStrategy(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("strat") };
        db.builderStrategies.push(row);
        store.writeDb(db);
        return row;
      },
      async listBuilderStrategies(input) {
        return store.readDb().builderStrategies.filter((row) => row.workspaceId === input.workspaceId && (!input.systemId || row.systemId === input.systemId) && (!input.status || row.status === input.status));
      },
      async addPatternArtifact(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("pat") };
        db.patternArtifacts.push(row);
        store.writeDb(db);
        return row;
      },
      async listPatternArtifacts(input) {
        return store.readDb().patternArtifacts.filter((row) => row.workspaceId === input.workspaceId && (!input.systemId || row.systemId === input.systemId) && (!input.status || row.status === input.status) && (!input.tag || row.tags.includes(input.tag)));
      },
      async addReusableSubsystemPattern(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("rsp") };
        db.reusableSubsystemPatterns.push(row);
        store.writeDb(db);
        return row;
      },
      async listReusableSubsystemPatterns(input) {
        return store.readDb().reusableSubsystemPatterns.filter((row) => row.workspaceId === input.workspaceId && (!input.systemId || row.systemId === input.systemId) && (!input.subsystemId || row.subsystemId === input.subsystemId));
      },
      async addDecisionRecord(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("dec") };
        db.decisionRecords.push(row);
        store.writeDb(db);
        return row;
      },
      async listDecisionRecords(input) {
        return store.readDb().decisionRecords.filter((row) => row.workspaceId === input.workspaceId && (!input.systemId || row.systemId === input.systemId) && (!input.runId || row.runId === input.runId));
      },
      async addSessionContinuationRef(input) {
        const db = store.readDb();
        const row = { ...input, id: store.createId("cont") };
        db.sessionContinuationRefs.push(row);
        store.writeDb(db);
        return row;
      },
      async listSessionContinuationRefs(input) {
        return store.readDb().sessionContinuationRefs.filter((row) => row.workspaceId === input.workspaceId && row.systemId === input.systemId && (!input.runId || row.toRunId === input.runId));
      }
    }
  };
}
