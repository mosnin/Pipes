// @ts-nocheck
import { mutation } from "./_generated/server";
import { v } from "convex/values";
import {
  activeSession,
  consumeLogoutToken,
  endSession,
  revoke,
  ROLE_FROM_ADMETOS,
  signIn,
  type AdmetosRepo
} from "../src/lib/admetos/core";

// Sign in with Admetos, server side. Only the Next.js server calls these: each
// one requires ADMETOS_CONVEX_SECRET (set on both deployments), because the
// rest of this backend takes no caller identity and these decide who a
// person is. The decisions themselves live in src/lib/admetos/core.ts.

const iso = (ms: number) => new Date(ms).toISOString();

function secretsMatch(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function requireSecret(secret: string) {
  const expected = process.env.ADMETOS_CONVEX_SECRET;
  if (!expected || expected.length < 32 || !secretsMatch(secret, expected)) throw new Error("forbidden");
}

function slugify(input: string) {
  return input.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "workspace";
}

function toRow(doc) {
  return doc ? { id: String(doc._id), issuer: doc.issuer, subject: doc.subject, sid: doc.sid, externalId: doc.externalId, email: doc.email, name: doc.name, workspaceId: doc.workspaceId, expiresAt: doc.expiresAt, revokedAt: doc.revokedAt, createdAt: doc.createdAt } : null;
}

function convexRepo(ctx): AdmetosRepo {
  return {
    async findIdentity(issuer, subject) {
      const row = await ctx.db.query("admetos_identities").withIndex("by_subject", (q) => q.eq("issuer", issuer).eq("subject", subject)).first();
      return row ? { externalId: row.externalId } : null;
    },
    async isLinked(externalId) {
      return Boolean(await ctx.db.query("admetos_identities").withIndex("by_external", (q) => q.eq("externalId", externalId)).first());
    },
    async usersByEmail(email) {
      // Stored emails keep the case they arrived in, so compare lowercased.
      // Runs once per Admetos subject (its first sign-in), never per request.
      const wanted = email.toLowerCase();
      const all = await ctx.db.query("users").collect();
      return all.filter((u) => u.email.toLowerCase() === wanted).map((u) => ({ externalId: u.externalId }));
    },
    async insertIdentity(row) {
      await ctx.db.insert("admetos_identities", row);
    },
    async ensureUser(user, now) {
      const existing = await ctx.db.query("users").withIndex("by_external", (q) => q.eq("externalId", user.externalId)).first();
      if (existing) return String(existing._id);
      return String(await ctx.db.insert("users", { ...user, createdAt: iso(now), updatedAt: iso(now) }));
    },
    async syncOrg(userId, org, now) {
      let workspace = await ctx.db.query("workspaces").withIndex("by_admetos_org", (q) => q.eq("admetosOrgId", org.id)).first();
      if (!workspace) {
        const base = slugify(org.slug);
        let slug = base;
        for (let n = 2; await ctx.db.query("workspaces").withIndex("by_slug", (q) => q.eq("slug", slug)).first(); n += 1) slug = `${base}-${n}`;
        const id = await ctx.db.insert("workspaces", { ownerId: userId, name: org.name, slug, plan: "Free", admetosOrgId: org.id, createdAt: iso(now), updatedAt: iso(now) });
        await ctx.db.insert("plan_state", { workspaceId: id, plan: "Free", status: "trialing", updatedAt: iso(now) });
        workspace = await ctx.db.get(id);
      }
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

const org = v.object({ id: v.string(), slug: v.string(), name: v.string(), role: v.union(v.literal("owner"), v.literal("admin"), v.literal("member")) });

export const signInWithAdmetos = mutation({
  args: {
    secret: v.string(),
    input: v.object({ issuer: v.string(), subject: v.string(), email: v.string(), emailVerified: v.boolean(), name: v.union(v.string(), v.null()), sid: v.union(v.string(), v.null()), org, expiresAt: v.number() })
  },
  handler: async (ctx, args) => {
    requireSecret(args.secret);
    return signIn(convexRepo(ctx), args.input, Date.now());
  }
});

export const session = mutation({
  args: { secret: v.string(), sessionId: v.string() },
  handler: async (ctx, args) => {
    requireSecret(args.secret);
    return activeSession(convexRepo(ctx), args.sessionId, Date.now());
  }
});

export const endAdmetosSession = mutation({
  args: { secret: v.string(), sessionId: v.string() },
  handler: async (ctx, args) => {
    requireSecret(args.secret);
    await endSession(convexRepo(ctx), args.sessionId, Date.now());
  }
});

export const revokeAdmetosSessions = mutation({
  args: { secret: v.string(), issuer: v.string(), sid: v.union(v.string(), v.null()), sub: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    requireSecret(args.secret);
    return revoke(convexRepo(ctx), { issuer: args.issuer, sid: args.sid, sub: args.sub }, Date.now());
  }
});

export const consumeAdmetosLogoutToken = mutation({
  args: { secret: v.string(), issuer: v.string(), jti: v.string(), expiresAt: v.number() },
  handler: async (ctx, args) => {
    requireSecret(args.secret);
    return consumeLogoutToken(convexRepo(ctx), { issuer: args.issuer, jti: args.jti, expiresAt: args.expiresAt }, Date.now());
  }
});
