// @ts-nocheck
import { mutation, query } from "./lib";
import { internalMutation } from "./_generated/server";
import { pendingTransfer, adopt } from "./transfer";
import { v } from "convex/values";
import {
  ACCOUNTS_ACTOR_ID,
  FORMER_MEMBER,
  activeSession,
  applyMemberEvent as applyMemberEventCore,
  consumeLogoutToken,
  endSession,
  revoke,
  ROLE_FROM_ADMETOS,
  signIn,
  type AdmetosMemberRepo,
  type AdmetosRepo
} from "../src/lib/admetos/core";
import { membershipChangeApplies } from "../src/lib/admetos/membership";
import { personAccess } from "../src/lib/admetos/person-access";
import { linkedSubject } from "../src/lib/admetos/person-grader";

// Sign in with Admetos, server side. Like every function here, these are for
// the Next.js server only: `mutation` from ./lib requires the server key. The
// decisions themselves live in src/lib/admetos/core.ts.

const iso = (ms: number) => new Date(ms).toISOString();

function slugify(input: string) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "workspace";
}

function toRow(doc) {
  return doc ? { id: String(doc._id), issuer: doc.issuer, subject: doc.subject, sid: doc.sid, externalId: doc.externalId, email: doc.email, emailVerified: doc.emailVerified === true, name: doc.name, workspaceId: doc.workspaceId, ...(doc.orgSlug ? { orgSlug: doc.orgSlug } : {}), expiresAt: doc.expiresAt, revokedAt: doc.revokedAt, createdAt: doc.createdAt } : null;
}

function identityOf(row) {
  return row ? { externalId: row.externalId, ...(row.erasedAt !== undefined ? { erasedAt: row.erasedAt } : {}) } : null;
}

/** `admitMembership` (src/lib/admetos/membership.ts) over admetos_membership_marks. */
function membershipAdmitter(ctx) {
  return {
    async admitMembership(key, version, now) {
      const row = await ctx.db.query("admetos_membership_marks").withIndex("by_person", (q) => q.eq("issuer", key.issuer).eq("orgId", key.orgId).eq("subject", key.subject)).first();
      if (!membershipChangeApplies(row?.version, version)) return false;
      if (version === undefined) return true;
      if (!row) await ctx.db.insert("admetos_membership_marks", { ...key, version, updatedAt: now });
      else if (version > row.version) await ctx.db.patch(row._id, { version, updatedAt: now });
      return true;
    },
  };
}

function convexRepo(ctx, transfer = null): AdmetosRepo {
  return {
    ...membershipAdmitter(ctx),
    async findIdentity(issuer, subject) {
      return identityOf(await ctx.db.query("admetos_identities").withIndex("by_subject", (q) => q.eq("issuer", issuer).eq("subject", subject)).first());
    },
    async isLinked(externalId) {
      return Boolean(await ctx.db.query("admetos_identities").withIndex("by_external", (q) => q.eq("externalId", externalId)).first());
    },
    async usersByEmail(email) {
      // Stored emails keep the case they arrived in, so compare lowercased.
      // Runs once per Admetos subject (its first sign-in), never per request.
      const wanted = email.trim().toLowerCase();
      if (!wanted) return [];
      const lookup = (key) => ctx.db.query("users").withIndex("by_email_key", (q) => q.eq("emailKey", key));
      const [indexed, older] = await Promise.all([lookup(wanted).take(2), lookup(undefined).take(101)]);
      // Never accept a potentially incomplete set of matches during a cutover.
      if (older.length > 100) throw new Error("identity_index_pending");
      return [...indexed, ...older.filter((u) => u.email.trim().toLowerCase() === wanted)].slice(0, 2)
        .map((u) => ({ externalId: u.externalId }));
    },
    async insertIdentity(row) {
      await ctx.db.insert("admetos_identities", row);
    },
    async ensureUser(user, now) {
      const existing = await ctx.db.query("users").withIndex("by_external", (q) => q.eq("externalId", user.externalId)).first();
      if (existing) return String(existing._id);
      return String(await ctx.db.insert("users", { ...user, emailKey: user.email.trim().toLowerCase(), createdAt: iso(now), updatedAt: iso(now) }));
    },
    async syncOrg(userId, org, now) {
      let workspace = await ctx.db.query("workspaces").withIndex("by_admetos_org", (q) => q.eq("admetosOrgId", org.id)).first();
      if (transfer) workspace = await adopt(ctx, transfer, userId);
      if (!workspace) {
        const base = slugify(org.slug);
        let slug = base;
        for (let n = 2; await ctx.db.query("workspaces").withIndex("by_slug", (q) => q.eq("slug", slug)).first(); n += 1) slug = `${base}-${n}`;
        const id = await ctx.db.insert("workspaces", { ownerId: userId, name: org.name, slug, plan: "Free", admetosOrgId: org.id, createdAt: iso(now), updatedAt: iso(now) });
        await ctx.db.insert("plan_state", { workspaceId: id, plan: "Free", status: "trialing", updatedAt: iso(now) });
        workspace = await ctx.db.get(id);
      }
      if (workspace.admetosEndedAt !== undefined) await ctx.db.patch(workspace._id, { admetosEndedAt: undefined });
      const role = ROLE_FROM_ADMETOS[org.role];
      const membership = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspace._id).eq("userId", userId)).first();
      if (!membership) await ctx.db.insert("workspace_members", { workspaceId: workspace._id, userId, role, createdAt: iso(now), updatedAt: iso(now) });
      else if (membership.role !== role) await ctx.db.patch(membership._id, { role, updatedAt: iso(now) });
      return String(workspace._id);
    },
    async endAccountAccess(externalId, now) {
      const sessions = await ctx.db.query("admetos_sessions").withIndex("by_external", (q) => q.eq("externalId", externalId)).collect();
      for (const s of sessions) if (s.revokedAt === null) await ctx.db.patch(s._id, { revokedAt: now });
      const user = await ctx.db.query("users").withIndex("by_external", (q) => q.eq("externalId", externalId)).first();
      if (!user) return;
      const tokens = await ctx.db.query("agent_tokens").withIndex("by_creator", (q) => q.eq("createdByUserId", user._id)).collect();
      for (const t of tokens) if (!t.revokedAt) await ctx.db.patch(t._id, { revokedAt: iso(now) });
    },
    async insertSession(row) {
      return String(await ctx.db.insert("admetos_sessions", row));
    },
    async getSession(id) {
      const docId = ctx.db.normalizeId("admetos_sessions", id);
      return docId ? toRow(await ctx.db.get(docId)) : null;
    },
    async revokeSession(id, now) {
      const docId = ctx.db.normalizeId("admetos_sessions", id);
      const doc = docId ? await ctx.db.get(docId) : null;
      if (doc && doc.revokedAt === null) await ctx.db.patch(doc._id, { revokedAt: now });
    },
    async revokeSessions(match, now) {
      const rows = match.sid
        ? (await ctx.db.query("admetos_sessions").withIndex("by_sid", (q) => q.eq("issuer", match.issuer).eq("sid", match.sid)).collect()).filter((s) => !match.subject || s.subject === match.subject)
        : await ctx.db.query("admetos_sessions").withIndex("by_subject", (q) => q.eq("issuer", match.issuer).eq("subject", match.subject)).collect();
      let count = 0;
      for (const s of rows) {
        if (s.revokedAt !== null) continue;
        await ctx.db.patch(s._id, { revokedAt: now });
        count += 1;
      }
      return count;
    },
    async consumeJti(row, now) {
      const expired = await ctx.db.query("admetos_logout_jtis").withIndex("by_expiry", (q) => q.lt("expiresAt", now)).take(50);
      for (const e of expired) await ctx.db.delete(e._id);
      const seen = await ctx.db.query("admetos_logout_jtis").withIndex("by_jti", (q) => q.eq("issuer", row.issuer).eq("jti", row.jti)).first();
      if (seen) return false;
      await ctx.db.insert("admetos_logout_jtis", row);
      return true;
    }
  };
}

const org = v.object({
  id: v.string(),
  slug: v.string(),
  name: v.string(),
  role: v.union(v.literal("owner"), v.literal("admin"), v.literal("member")),
  membershipVersion: v.optional(v.number())
});

/** Idempotent rollout step. The index itself is the cursor, including erased rows. */
export const indexIdentities = internalMutation({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("users").withIndex("by_email_key", (q) => q.eq("emailKey", undefined)).take(201);
    const batch = rows.slice(0, 200);
    for (const user of batch) await ctx.db.patch(user._id, { emailKey: user.email.trim().toLowerCase() });
    return { processed: batch.length, more: rows.length > batch.length };
  }
});

export const signInWithAdmetos = mutation({
  args: {
    input: v.object({ linkExternalId: v.optional(v.string()), issuer: v.string(), subject: v.string(), email: v.string(), emailVerified: v.boolean(), name: v.union(v.string(), v.null()), sid: v.union(v.string(), v.null()), org, expiresAt: v.number() })
  },
  handler: async (ctx, args) => {
    const pending = await pendingTransfer(ctx, args.input);
    if (pending === false) return { ok: false, reason: "transfer_reserved" };
    const data = pending ? { ...args.input, linkExternalId: pending.externalId } : args.input;
    return signIn(convexRepo(ctx, pending?.row), data, Date.now());
  }
});

export const session = mutation({
  args: { sessionId: v.string() },
  handler: async (ctx, args) => {
    return activeSession(convexRepo(ctx), args.sessionId, Date.now());
  }
});

export const endAdmetosSession = mutation({
  args: { sessionId: v.string() },
  handler: async (ctx, args) => {
    await endSession(convexRepo(ctx), args.sessionId, Date.now());
  }
});

export const revokeAdmetosSessions = mutation({
  args: { issuer: v.string(), sid: v.union(v.string(), v.null()), sub: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    return revoke(convexRepo(ctx), { issuer: args.issuer, sid: args.sid, sub: args.sub }, Date.now());
  }
});

export const consumeAdmetosLogoutToken = mutation({
  args: { issuer: v.string(), jti: v.string(), expiresAt: v.number() },
  handler: async (ctx, args) => {
    return consumeLogoutToken(convexRepo(ctx), { issuer: args.issuer, jti: args.jti, expiresAt: args.expiresAt }, Date.now());
  }
});

// Check the user, org, membership and revocation mark in a single consistent snapshot.
export const personWorkspace = query({
  args: { issuer: v.string(), orgId: v.string(), subject: v.string(), version: v.optional(v.number()) },
  handler: async (ctx, key) => {
    const workspace = await ctx.db.query("workspaces").withIndex("by_admetos_org", (q) => q.eq("admetosOrgId", key.orgId)).first();
    if (!workspace || workspace.admetosEndedAt !== undefined) return null;
    const mark = await ctx.db.query("admetos_membership_marks").withIndex("by_person", (q) =>
      q.eq("issuer", key.issuer).eq("orgId", key.orgId).eq("subject", key.subject)).first();
    return personAccess(convexMemberRepo(ctx), key, String(workspace._id), mark?.version);
  }
});

// Where an Admetos agent token for an org acts: the workspace that mirrors the
// org, unless Pipes was removed from it or the org deleted, or Admetos stopped
// that agent there (src/lib/admetos/store.ts `agentWorkspaceIn` is the same rule).
export const agentWorkspace = mutation({
  args: { orgId: v.string(), agentId: v.string() },
  handler: async (ctx, args) => {
    const workspace = await ctx.db.query("workspaces").withIndex("by_admetos_org", (q) => q.eq("admetosOrgId", args.orgId)).first();
    if (!workspace) return { ok: false, reason: "no_workspace" };
    if (workspace.admetosEndedAt !== undefined) return { ok: false, reason: "ended" };
    const blocked = await ctx.db.query("admetos_agent_blocks").withIndex("by_org_agent", (q) => q.eq("orgId", args.orgId).eq("agentId", args.agentId)).first();
    if (blocked) return { ok: false, reason: "agent_blocked" };
    return { ok: true, workspace: { id: String(workspace._id), ownerId: String(workspace.ownerId) } };
  }
});

// The Admetos org a workspace mirrors, if any: where its events are published.
export const orgOfWorkspace = mutation({
  args: { workspaceId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("workspaces", args.workspaceId);
    const workspace = id ? await ctx.db.get(id) : null;
    return workspace?.admetosEndedAt == null ? workspace?.admetosOrgId ?? null : null;
  }
});

// Leaving an org: Accounts' member events (src/lib/admetos/core.ts `applyMemberEvent`).
// The Next.js route has already checked the signature; this records (org, event id)
// and applies the change in one transaction.
function convexMemberRepo(ctx): AdmetosMemberRepo {
  const workspaceDoc = (id) => ctx.db.normalizeId("workspaces", id);
  const userDoc = (id) => ctx.db.normalizeId("users", id);
  const member = async (workspaceId, userId) => {
    const w = workspaceDoc(workspaceId);
    const u = userDoc(userId);
    if (!w || !u) return null;
    return ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", w).eq("userId", u)).first();
  };
  return {
    ...membershipAdmitter(ctx),
    async recordInboundEvent(row, now) {
      const seen = await ctx.db.query("admetos_inbound_events").withIndex("by_org_event", (q) => q.eq("orgId", row.orgId).eq("eventId", row.eventId)).first();
      if (seen) return false;
      await ctx.db.insert("admetos_inbound_events", { ...row, receivedAt: now });
      return true;
    },
    async findIdentity(issuer, subject) {
      return identityOf(await ctx.db.query("admetos_identities").withIndex("by_subject", (q) => q.eq("issuer", issuer).eq("subject", subject)).first());
    },
    async markErased(issuer, subject, now) {
      const row = await ctx.db.query("admetos_identities").withIndex("by_subject", (q) => q.eq("issuer", issuer).eq("subject", subject)).first();
      if (!row || row.erasedAt !== undefined) return false;
      await ctx.db.patch(row._id, { erasedAt: now });
      return true;
    },
    async revokeSubjectSessions(match, now) {
      let count = 0;
      for (const s of await ctx.db.query("admetos_sessions").withIndex("by_subject", (q) => q.eq("issuer", match.issuer).eq("subject", match.subject)).take(1000)) {
        if (s.revokedAt !== null) continue;
        await ctx.db.patch(s._id, { revokedAt: now });
        count += 1;
      }
      return count;
    },
    async userIdOf(externalId) {
      const user = await ctx.db.query("users").withIndex("by_external", (q) => q.eq("externalId", externalId)).first();
      return user ? String(user._id) : null;
    },
    async workspaceForOrg(orgId) {
      const workspace = await ctx.db.query("workspaces").withIndex("by_admetos_org", (q) => q.eq("admetosOrgId", orgId)).first();
      return workspace ? { id: String(workspace._id) } : null;
    },
    async membershipRole(workspaceId, userId) {
      return (await member(workspaceId, userId))?.role ?? null;
    },
    async setMembershipRole(workspaceId, userId, role, now) {
      const row = await member(workspaceId, userId);
      if (row) await ctx.db.patch(row._id, { role, updatedAt: iso(now) });
    },
    async removeMembership(workspaceId, userId) {
      const row = await member(workspaceId, userId);
      if (row) await ctx.db.delete(row._id);
    },
    async revokeWorkspaceSessions(match, now) {
      const rows = await ctx.db.query("admetos_sessions").withIndex("by_subject", (q) => q.eq("issuer", match.issuer).eq("subject", match.subject)).take(500);
      let count = 0;
      for (const s of rows) {
        if (s.workspaceId !== match.workspaceId || s.revokedAt !== null) continue;
        await ctx.db.patch(s._id, { revokedAt: now });
        count += 1;
      }
      return count;
    },
    async revokeCreatedTokens(workspaceId, userId, now) {
      const u = userDoc(userId);
      if (!u) return 0;
      const tokens = await ctx.db.query("agent_tokens").withIndex("by_creator", (q) => q.eq("createdByUserId", u)).take(500);
      let count = 0;
      for (const t of tokens) {
        if (String(t.workspaceId) !== workspaceId || t.revokedAt) continue;
        await ctx.db.patch(t._id, { revokedAt: iso(now) });
        count += 1;
      }
      return count;
    },
    async audit(row, now) {
      const w = workspaceDoc(row.workspaceId);
      if (!w) return;
      await ctx.db.insert("audit_events", { actorType: "system", actorId: ACCOUNTS_ACTOR_ID, workspaceId: w, action: row.action, targetType: row.targetType ?? "user", targetId: row.targetId, outcome: "success", metadata: row.metadata, createdAt: iso(now) });
    },
    async endWorkspace(workspaceId, now) {
      const w = workspaceDoc(workspaceId);
      const doc = w ? await ctx.db.get(w) : null;
      if (!doc || doc.admetosEndedAt !== undefined) return false;
      await ctx.db.patch(doc._id, { admetosEndedAt: now });
      return true;
    },
    async revokeAllWorkspaceSessions(workspaceId, now) {
      let count = 0;
      for (const s of await ctx.db.query("admetos_sessions").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).take(2000)) {
        if (s.revokedAt !== null) continue;
        await ctx.db.patch(s._id, { revokedAt: now });
        count += 1;
      }
      return count;
    },
    async memberIds(workspaceId) {
      const w = workspaceDoc(workspaceId);
      if (!w) return [];
      return (await ctx.db.query("workspace_members").withIndex("by_workspace", (q) => q.eq("workspaceId", w)).take(2000)).map((m) => String(m.userId));
    },
    async agentBlock(orgId, agentId) {
      const row = await ctx.db.query("admetos_agent_blocks").withIndex("by_org_agent", (q) => q.eq("orgId", orgId).eq("agentId", agentId)).first();
      return row ? { orgId: row.orgId, agentId: row.agentId, reason: row.reason, at: row.at } : null;
    },
    async putAgentBlock(row) {
      const existing = await ctx.db.query("admetos_agent_blocks").withIndex("by_org_agent", (q) => q.eq("orgId", row.orgId).eq("agentId", row.agentId)).first();
      if (existing) await ctx.db.patch(existing._id, { reason: row.reason, at: row.at });
      else await ctx.db.insert("admetos_agent_blocks", row);
    },
    async liftAgentBlock(orgId, agentId) {
      const existing = await ctx.db.query("admetos_agent_blocks").withIndex("by_org_agent", (q) => q.eq("orgId", orgId).eq("agentId", agentId)).first();
      if (existing) await ctx.db.delete(existing._id);
    },
    async eraseInWorkspace(workspaceId, userId, now) {
      const w = workspaceDoc(workspaceId);
      const u = userDoc(userId);
      if (!w || !u) return 0;
      let count = 0;
      for (const f of await ctx.db.query("feedback_items").withIndex("by_workspace", (q) => q.eq("workspaceId", w)).take(2000)) {
        if (f.createdBy !== u || f.userEmail === undefined) continue;
        await ctx.db.patch(f._id, { userEmail: undefined, updatedAt: iso(now) });
        count += 1;
      }
      const email = (await ctx.db.get(u))?.email?.toLowerCase();
      if (email) {
        for (const i of await ctx.db.query("system_invites").withIndex("by_workspace", (q) => q.eq("workspaceId", w)).take(2000)) {
          if (i.status !== "pending" || i.email.toLowerCase() !== email) continue;
          await ctx.db.patch(i._id, { status: "canceled", canceledAt: iso(now) });
          count += 1;
        }
      }
      // Their presence on the workspace's systems.
      for (const system of await ctx.db.query("systems").withIndex("by_workspace", (q) => q.eq("workspaceId", w)).take(2000)) {
        for (const p of await ctx.db.query("system_presence").withIndex("by_system", (q) => q.eq("systemId", system._id)).take(500)) {
          if (p.userId !== u) continue;
          await ctx.db.delete(p._id);
          count += 1;
        }
      }
      return count;
    },
    async sharedMemberships(userId) {
      const u = userDoc(userId);
      if (!u) return 0;
      let count = 0;
      for (const m of await ctx.db.query("workspace_members").withIndex("by_user", (q) => q.eq("userId", u)).take(500)) {
        const w = await ctx.db.get(m.workspaceId);
        if (!w || w.ownerId !== u || w.admetosOrgId) count += 1;
      }
      return count;
    },
    async eraseAccount(externalId, userId, now) {
      const u = userDoc(userId);
      if (u) await ctx.db.patch(u, { name: FORMER_MEMBER, email: "", emailKey: "", updatedAt: iso(now) });
      for (const s of await ctx.db.query("admetos_sessions").withIndex("by_external", (q) => q.eq("externalId", externalId)).take(1000)) {
        await ctx.db.patch(s._id, { revokedAt: s.revokedAt ?? now, email: "", name: FORMER_MEMBER });
      }
      if (u) {
        for (const t of await ctx.db.query("agent_tokens").withIndex("by_creator", (q) => q.eq("createdByUserId", u)).take(1000)) {
          if (!t.revokedAt) await ctx.db.patch(t._id, { revokedAt: iso(now) });
        }
      }
    }
  };
}

const role = v.union(v.literal("owner"), v.literal("admin"), v.literal("member"));
const change = v.union(
  v.null(),
  v.object({ kind: v.literal("removed"), subject: v.string(), role, reason: v.union(v.literal("removed"), v.literal("left")), membershipVersion: v.optional(v.number()) }),
  v.object({ kind: v.literal("role_changed"), subject: v.string(), role, membershipVersion: v.optional(v.number()) }),
  v.object({ kind: v.literal("erased"), subject: v.string(), membershipVersion: v.optional(v.number()) }),
  v.object({ kind: v.literal("org_ended"), reason: v.union(v.literal("installation_removed"), v.literal("organization_deleted")) }),
  v.object({ kind: v.literal("agent_stopped"), agentId: v.string(), block: v.union(v.literal("revoked"), v.literal("govern_deleted"), v.literal("govern_status")), at: v.union(v.number(), v.null()) }),
  v.object({ kind: v.literal("agent_active"), agentId: v.string(), at: v.union(v.number(), v.null()) })
);

export const applyMemberEvent = mutation({
  args: { input: v.object({ issuer: v.string(), orgId: v.string(), eventId: v.string(), type: v.string(), change }) },
  handler: async (ctx, args) => applyMemberEventCore(convexMemberRepo(ctx), args.input, Date.now())
});

export const admetosSubscriptions = mutation({
  args: { orgId: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("admetos_subscriptions").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).take(100);
    return rows.map((r) => ({ orgId: r.orgId, subscriptionId: r.subscriptionId, filter: r.filter, endpoint: r.endpoint, sealedSecret: r.sealedSecret, createdAt: r.createdAt }));
  }
});

export const saveAdmetosSubscription = mutation({
  args: { orgId: v.string(), subscriptionId: v.string(), filter: v.string(), endpoint: v.string(), sealedSecret: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.insert("admetos_subscriptions", { ...args, createdAt: Date.now() });
  }
});

export const forgetAdmetosSubscription = mutation({
  args: { orgId: v.string(), subscriptionId: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("admetos_subscriptions").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).take(100);
    for (const r of rows) if (r.subscriptionId === args.subscriptionId) await ctx.db.delete(r._id);
  }
});

/**
 * The Admetos subject a Pipes user's account is linked to for `issuer`, or null (unlinked, erased,
 * or no such user). Who a person is when they grade an agent's work (Admetos ADR 0061).
 */
export const admetosSubjectOfUser = query({
  args: { userId: v.string(), issuer: v.string() },
  handler: async (ctx, { userId, issuer }) => {
    const id = ctx.db.normalizeId("users", userId);
    const user = id ? await ctx.db.get(id) : null;
    if (!user) return null;
    const rows = await ctx.db.query("admetos_identities").withIndex("by_external", (q) => q.eq("externalId", user.externalId)).collect();
    return linkedSubject(rows, issuer);
  }
});
