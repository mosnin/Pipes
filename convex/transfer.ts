import { v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { SignInInput } from "../src/lib/admetos/core";

const fields = {
  workspaceId: v.id("workspaces"), ownerId: v.id("users"), issuer: v.string(), subject: v.string(), orgId: v.string()
};
type Destination = Pick<Doc<"admetos_transfers">, keyof typeof fields>;
type Context = MutationCtx | QueryCtx;
type Approval = Doc<"admetos_transfers">;

// Operator-only. A matching email or a sign-in can never select a workspace for transfer.
async function verify(ctx: Context, spec: Destination) {
  const { workspaceId, ownerId, issuer, orgId, subject } = spec;
  if (issuer !== process.env.ADMETOS_ISSUER?.replace(/\/+$/, "") || !/^https:\/\/[^/]+$/.test(issuer) ||
    ![subject, orgId].every((v) => /^[\w.~-]{1,128}$/.test(v))) throw new Error("invalid_destination");
  const [workspace, member, destination, owner, identity] = await Promise.all([
    ctx.db.get(workspaceId),
    ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", ownerId)).unique(),
    ctx.db.query("workspaces").withIndex("by_admetos_org", (q) => q.eq("admetosOrgId", orgId)).first(),
    ctx.db.get(ownerId),
    ctx.db.query("admetos_identities").withIndex("by_subject", (q) => q.eq("issuer", issuer).eq("subject", subject)).first()
  ]);
  if (workspace?.ownerId !== ownerId || !owner?.email || member?.role !== "Owner") throw new Error("owner_required");
  if (workspace.admetosOrgId || workspace.admetosEndedAt !== undefined || destination) throw new Error("already_bound");
  if (identity || await ctx.db.query("admetos_identities").withIndex("by_external", (q) => q.eq("externalId", owner.externalId)).first()) {
    throw new Error("identity_already_bound");
  }
  return { workspace, owner };
}

export const preview = internalQuery({
  args: fields,
  handler: async (ctx, args) => {
    const { workspace } = await verify(ctx, args);
    const rows = await ctx.db.query("systems").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).take(101);
    return { workspaceId: workspace._id, orgId: args.orgId, plan: workspace.plan, workflows: Math.min(100, rows.length), more: rows.length > 100 };
  }
});

async function audit(ctx: MutationCtx, item: Destination & { reference: string }, state: Approval["state"]) {
  await ctx.db.insert("audit_events", {
    workspaceId: item.workspaceId, actorType: "system", actorId: "admetos:transfer",
    action: "workspace.transfer." + state, targetType: "workspace", targetId: item.workspaceId,
    metadata: JSON.stringify({ reference: item.reference }), outcome: "success", createdAt: new Date().toISOString()
  });
}

async function close(ctx: MutationCtx, row: Approval, state: "canceled" | "applied") {
  await ctx.db.patch(row._id, { state, closedAt: Date.now() });
  await audit(ctx, row, state);
}

/** Use only after verifying control of both accounts and recording owner approval out of band. */
export const stage = internalMutation({
  args: { ...fields, reference: v.string(), confirm: v.string() },
  handler: async (ctx, args) => {
    const { confirm, ...data } = args;
    if (!/^[A-Za-z0-9._-]{3,80}$/.test(data.reference) || confirm !== data.workspaceId + "=>" + data.orgId) {
      throw new Error("confirmation_required");
    }
    await verify(ctx, data);
    const existing = [
      await ctx.db.query("admetos_transfers").withIndex("by_source", (q) => q.eq("workspaceId", data.workspaceId).eq("state", "staged")).unique(),
      await ctx.db.query("admetos_transfers").withIndex("by_destination", (q) => q.eq("orgId", data.orgId).eq("state", "staged")).unique()
    ];
    const now = Date.now();
    const stale = new Map<string, Approval>();
    for (const r of existing) if (r) {
      if (r.expiresAt > now) throw new Error("already_staged");
      stale.set(r._id, r);
    }
    for (const r of stale.values()) await close(ctx, r, "canceled");
    const expiresAt = now + 3600000;
    const id = await ctx.db.insert("admetos_transfers", { ...data, state: "staged", createdAt: now, expiresAt });
    await audit(ctx, data, "staged");
    return { id, expiresAt };
  }
});

export const cancel = internalMutation({
  args: { id: v.id("admetos_transfers") },
  handler: async (ctx, { id }) => {
    const row = await ctx.db.get(id);
    if (!row || row.state !== "staged") throw new Error("not_staged");
    await close(ctx, row, "canceled");
  }
});

export async function pendingTransfer(ctx: MutationCtx, input: SignInInput) {
  const row = await ctx.db.query("admetos_transfers").withIndex("by_destination",
    (q) => q.eq("orgId", input.org.id).eq("state", "staged")).unique();
  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    await close(ctx, row, "canceled");
    return null;
  }
  if (input.issuer !== row.issuer || input.subject !== row.subject || input.org.role !== "owner" || !input.emailVerified) return false;
  const { owner } = await verify(ctx, row);
  if (owner.email.trim().toLowerCase() !== input.email.trim().toLowerCase() ||
    (input.linkExternalId && owner.externalId !== input.linkExternalId)) return false;
  return { row, externalId: owner.externalId };
}

/** Execute inside the validated sign-in mutation. Never copy a document, change an ID or combine orgs. */
export async function adopt(ctx: MutationCtx, row: Approval, userId: Id<"users">) {
  if (row.ownerId !== userId) throw new Error("owner_required");
  const workspaceId = row.workspaceId;
  const now = new Date().toISOString();
  // Expire old, unexchanged grants and invites. All new access is through Accounts.
  for await (const token of ctx.db.query("agent_tokens").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))) {
    if (!token.revokedAt) await ctx.db.patch(token._id, { revokedAt: now });
  }
  for await (const item of ctx.db.query("system_invites").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))) {
    if (item.status === "pending") await ctx.db.patch(item._id, { status: "canceled", canceledAt: now });
  }
  const cutoff = new Date(Date.now() - 3600000).toISOString();
  for await (const code of ctx.db.query("documents").withIndex("by_kind_workspace_updated", (q) =>
    q.eq("kind", "oauth_code").eq("workspaceId", workspaceId).gte("updatedAt", cutoff))) {
    if (code.data?.used === false) await ctx.db.patch(code._id, { data: { ...code.data, used: true } });
  }
  await ctx.db.patch(workspaceId, { admetosOrgId: row.orgId, updatedAt: now });
  await close(ctx, row, "applied");
  return ctx.db.get(workspaceId);
}
