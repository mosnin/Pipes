import { store, type AdmetosSubscriptionRow, type DbShape } from "@/lib/convex/store";
import {
  ACCOUNTS_ACTOR_ID,
  FORMER_MEMBER,
  activeSession,
  applyMemberEvent,
  consumeLogoutToken,
  endSession,
  revoke,
  ROLE_FROM_ADMETOS,
  signIn,
  type AdmetosMemberRepo,
  type AdmetosRepo,
  type MemberEventInput,
  type MemberEventResult,
  type SessionRow,
  type SignInInput,
  type SignInOutcome
} from "@/lib/admetos/core";

/**
 * Where Admetos sign-ins are recorded. Provider mode keeps them in Convex
 * (`convex/admetos.ts`, behind PIPES_CONVEX_SECRET); mock mode keeps them in
 * the local mock database. Both run `./core.ts`.
 */
export interface AdmetosStore {
  signIn(input: SignInInput): Promise<SignInOutcome>;
  session(sessionId: string): Promise<SessionRow | null>;
  endSession(sessionId: string): Promise<void>;
  revoke(input: { issuer: string; sid: string | null; sub: string | null }): Promise<number>;
  consumeLogoutToken(input: { issuer: string; jti: string; expiresAt: number }): Promise<boolean>;
  /** The workspace that mirrors an org: where an agent token for it acts. */
  workspaceForOrg(orgId: string): Promise<{ id: string; ownerId: string } | null>;
  /** The org a workspace mirrors, if any: where its events go. */
  orgOfWorkspace(workspaceId: string): Promise<string | null>;
  /** Applies one Accounts member event in one transaction with its (org, event id) record. */
  applyMemberEvent(input: MemberEventInput): Promise<MemberEventResult>;
  /** The bus subscriptions held for an org, secrets sealed. */
  subscriptions(orgId: string): Promise<AdmetosSubscriptionRow[]>;
  saveSubscription(row: Omit<AdmetosSubscriptionRow, "createdAt">): Promise<void>;
  forgetSubscription(orgId: string, subscriptionId: string): Promise<void>;
}

const iso = (ms: number) => new Date(ms).toISOString();

function slugify(input: string) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "workspace";
}

/** AdmetosRepo over one in-memory copy of the mock database. */
export function dbRepo(db: DbShape): AdmetosRepo {
  return {
    async findIdentity(issuer, subject) {
      const row = db.admetosIdentities.find((i) => i.issuer === issuer && i.subject === subject);
      return row ? { externalId: row.externalId } : null;
    },
    async isLinked(externalId) {
      return db.admetosIdentities.some((i) => i.externalId === externalId);
    },
    async usersByEmail(email) {
      const wanted = email.toLowerCase();
      return db.users.filter((u) => u.email.toLowerCase() === wanted).map((u) => ({ externalId: u.externalId }));
    },
    async insertIdentity(row) {
      db.admetosIdentities.push(row);
    },
    async ensureUser(user, now) {
      const existing = db.users.find((u) => u.externalId === user.externalId);
      if (existing) return existing.id;
      const id = store.createId("usr");
      db.users.push({ id, externalId: user.externalId, email: user.email, name: user.name, createdAt: iso(now) });
      return id;
    },
    async syncOrg(userId, org, now) {
      let workspace = db.workspaces.find((w) => w.admetosOrgId === org.id);
      if (!workspace) {
        const base = slugify(org.slug);
        let slug = base;
        for (let n = 2; db.workspaces.some((w) => w.slug === slug); n += 1) slug = `${base}-${n}`;
        workspace = { id: store.createId("wks"), ownerId: userId, name: org.name, slug, plan: "Free", createdAt: iso(now), admetosOrgId: org.id };
        db.workspaces.push(workspace);
        db.planState.push({ workspaceId: workspace.id, plan: "Free", status: "trialing", updatedAt: iso(now) });
      }
      const role = ROLE_FROM_ADMETOS[org.role];
      const membership = db.memberships.find((m) => m.workspaceId === workspace.id && m.userId === userId);
      if (!membership) db.memberships.push({ id: store.createId("mem"), workspaceId: workspace.id, userId, role, createdAt: iso(now) });
      else if (membership.role !== role) membership.role = role;
      return workspace.id;
    },
    async endAccountAccess(externalId, now) {
      for (const s of db.admetosSessions) {
        if (s.externalId === externalId && s.revokedAt === null) s.revokedAt = now;
      }
      const user = db.users.find((u) => u.externalId === externalId);
      if (!user) return;
      for (const t of db.agentTokens) {
        if (t.createdByUserId === user.id && !t.revokedAt) t.revokedAt = iso(now);
      }
    },
    async insertSession(row) {
      const id = store.createId("ses");
      db.admetosSessions.push({ ...row, id });
      return id;
    },
    async getSession(id) {
      const row = db.admetosSessions.find((s) => s.id === id);
      return row ? { ...row, emailVerified: row.emailVerified === true } : null;
    },
    async revokeSession(id, now) {
      const row = db.admetosSessions.find((s) => s.id === id);
      if (row && row.revokedAt === null) row.revokedAt = now;
    },
    async revokeSessions(match, now) {
      let count = 0;
      for (const s of db.admetosSessions) {
        if (s.issuer !== match.issuer || s.revokedAt !== null) continue;
        const hit = match.sid ? s.sid === match.sid && (!match.subject || s.subject === match.subject) : s.subject === match.subject;
        if (hit) {
          s.revokedAt = now;
          count += 1;
        }
      }
      return count;
    },
    async consumeJti(row, now) {
      db.admetosLogoutJtis = db.admetosLogoutJtis.filter((j) => j.expiresAt > now);
      if (db.admetosLogoutJtis.some((j) => j.issuer === row.issuer && j.jti === row.jti)) return false;
      db.admetosLogoutJtis.push(row);
      return true;
    }
  };
}

/** AdmetosMemberRepo over one in-memory copy of the mock database. */
export function dbMemberRepo(db: DbShape): AdmetosMemberRepo {
  return {
    async recordInboundEvent(row, now) {
      if (db.admetosInboundEvents.some((e) => e.orgId === row.orgId && e.eventId === row.eventId)) return false;
      db.admetosInboundEvents.push({ ...row, receivedAt: now });
      return true;
    },
    async findIdentity(issuer, subject) {
      const row = db.admetosIdentities.find((i) => i.issuer === issuer && i.subject === subject);
      return row ? { externalId: row.externalId } : null;
    },
    async userIdOf(externalId) {
      return db.users.find((u) => u.externalId === externalId)?.id ?? null;
    },
    async workspaceForOrg(orgId) {
      const workspace = db.workspaces.find((w) => w.admetosOrgId === orgId);
      return workspace ? { id: workspace.id } : null;
    },
    async membershipRole(workspaceId, userId) {
      return (db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === userId)?.role as never) ?? null;
    },
    async setMembershipRole(workspaceId, userId, role) {
      const row = db.memberships.find((m) => m.workspaceId === workspaceId && m.userId === userId);
      if (row) row.role = role;
    },
    async removeMembership(workspaceId, userId) {
      db.memberships = db.memberships.filter((m) => !(m.workspaceId === workspaceId && m.userId === userId));
    },
    async revokeWorkspaceSessions(match, now) {
      let count = 0;
      for (const s of db.admetosSessions) {
        if (s.issuer === match.issuer && s.subject === match.subject && s.workspaceId === match.workspaceId && s.revokedAt === null) {
          s.revokedAt = now;
          count += 1;
        }
      }
      return count;
    },
    async revokeCreatedTokens(workspaceId, userId, now) {
      let count = 0;
      for (const t of db.agentTokens) {
        if (t.workspaceId === workspaceId && t.createdByUserId === userId && !t.revokedAt) {
          t.revokedAt = iso(now);
          count += 1;
        }
      }
      return count;
    },
    async audit(row, now) {
      db.audits.push({ id: store.createId("aud"), actorType: "system", actorId: ACCOUNTS_ACTOR_ID, workspaceId: row.workspaceId, action: row.action, targetType: "user", targetId: row.targetId, outcome: "success", metadata: row.metadata, createdAt: iso(now) });
    },
    async eraseInWorkspace(workspaceId, userId, now) {
      let count = 0;
      for (const f of db.feedback ?? []) {
        if (f.workspaceId !== workspaceId || f.createdBy !== userId || f.userEmail === undefined) continue;
        delete f.userEmail;
        count += 1;
      }
      const email = db.users.find((u) => u.id === userId)?.email.toLowerCase();
      for (const i of db.invites ?? []) {
        if (!email || i.workspaceId !== workspaceId || i.status !== "pending" || i.email.toLowerCase() !== email) continue;
        i.status = "canceled";
        i.canceledAt = iso(now);
        count += 1;
      }
      return count;
    },
    async sharedMemberships(userId) {
      return db.memberships.filter((m) => {
        if (m.userId !== userId) return false;
        const w = db.workspaces.find((x) => x.id === m.workspaceId);
        return !w || w.ownerId !== userId || Boolean(w.admetosOrgId);
      }).length;
    },
    async eraseAccount(externalId, userId, now) {
      const user = db.users.find((u) => u.id === userId);
      if (user) {
        user.name = FORMER_MEMBER;
        user.email = "";
      }
      for (const s of db.admetosSessions) {
        if (s.externalId !== externalId) continue;
        if (s.revokedAt === null) s.revokedAt = now;
        s.email = "";
        s.name = FORMER_MEMBER;
      }
      for (const t of db.agentTokens) {
        if (t.createdByUserId === userId && !t.revokedAt) t.revokedAt = iso(now);
      }
    }
  };
}

/** Each operation reads the mock database, runs the core, and writes it back. */
export function mockAdmetosStore(now: () => number = Date.now): AdmetosStore {
  async function run<T>(op: (repo: AdmetosRepo) => Promise<T>, write = true): Promise<T> {
    const db = store.readDb();
    const result = await op(dbRepo(db));
    if (write) store.writeDb(db);
    return result;
  }
  return {
    signIn: (input) => run((repo) => signIn(repo, input, now())),
    session: (sessionId) => run((repo) => activeSession(repo, sessionId, now()), false),
    endSession: (sessionId) => run((repo) => endSession(repo, sessionId, now())),
    revoke: (input) => run((repo) => revoke(repo, input, now())),
    consumeLogoutToken: (input) => run((repo) => consumeLogoutToken(repo, input, now())),
    workspaceForOrg: async (orgId) => {
      const workspace = store.readDb().workspaces.find((w) => w.admetosOrgId === orgId);
      return workspace ? { id: workspace.id, ownerId: workspace.ownerId } : null;
    },
    orgOfWorkspace: async (workspaceId) => store.readDb().workspaces.find((w) => w.id === workspaceId)?.admetosOrgId ?? null,
    applyMemberEvent: async (input) => {
      const db = store.readDb();
      const result = await applyMemberEvent(dbMemberRepo(db), input, now());
      if (result.outcome !== "duplicate") store.writeDb(db);
      return result;
    },
    subscriptions: async (orgId) => store.readDb().admetosSubscriptions.filter((r) => r.orgId === orgId),
    saveSubscription: async (row) => {
      const db = store.readDb();
      db.admetosSubscriptions.push({ ...row, createdAt: now() });
      store.writeDb(db);
    },
    forgetSubscription: async (orgId, subscriptionId) => {
      const db = store.readDb();
      db.admetosSubscriptions = db.admetosSubscriptions.filter((r) => !(r.orgId === orgId && r.subscriptionId === subscriptionId));
      store.writeDb(db);
    }
  };
}

/** Convex-backed store: the server client adds the secret every Convex function checks. */
export function convexAdmetosStore(): AdmetosStore {
  const call = async (name: string, args: Record<string, unknown>) => {
    const { getConvexHttpClient } = await import("@/lib/convex/httpClient");
    const { api } = await import("../../../convex/_generated/api");
    const fn = (api as any).admetos[name];
    return getConvexHttpClient().mutation(fn, args) as Promise<any>;
  };
  return {
    signIn: (input) => call("signInWithAdmetos", { input }),
    session: async (sessionId) => (await call("session", { sessionId })) ?? null,
    endSession: async (sessionId) => {
      await call("endAdmetosSession", { sessionId });
    },
    revoke: async (input) => Number(await call("revokeAdmetosSessions", input)),
    consumeLogoutToken: async (input) => (await call("consumeAdmetosLogoutToken", input)) === true,
    workspaceForOrg: async (orgId) => (await call("workspaceForOrg", { orgId })) ?? null,
    orgOfWorkspace: async (workspaceId) => (await call("orgOfWorkspace", { workspaceId })) ?? null,
    applyMemberEvent: async (input) => (await call("applyMemberEvent", { input })) as MemberEventResult,
    subscriptions: async (orgId) => ((await call("admetosSubscriptions", { orgId })) ?? []) as AdmetosSubscriptionRow[],
    saveSubscription: async (row) => {
      await call("saveAdmetosSubscription", row);
    },
    forgetSubscription: async (orgId, subscriptionId) => {
      await call("forgetAdmetosSubscription", { orgId, subscriptionId });
    }
  };
}
