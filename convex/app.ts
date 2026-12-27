// @ts-nocheck
import { mutation, query } from "./lib";
import { v } from "convex/values";
import { grantStatus, grantChange, issuerMatches } from "../src/domain/permissions/grants";
import { billingEventOutcome } from "../src/lib/billing/apply";
import { INVITE_INVALID, inviteAcceptable } from "../src/lib/invites/accept";
import { enqueueSystemEvent } from "./admetosOutbox";

const now = () => new Date().toISOString();

export const provisionUser = mutation({
  args: { externalId: v.string(), email: v.string(), name: v.string(), workspaceId: v.optional(v.id("workspaces")) },
  handler: async (ctx, args) => {
    let user = await ctx.db.query("users").withIndex("by_external", (q) => q.eq("externalId", args.externalId)).first();
    // Never substitute another workspace when the signed session has an explicit org.
    if (args.workspaceId) {
      const workspace = await ctx.db.get(args.workspaceId);
      if (!user || !workspace || workspace.admetosEndedAt != null) return { user, membership: null };
      const preferred = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", user._id)).first();
      return { user, membership: preferred, workspaceName: workspace.name };
    }
    const personalWorkspace = async (userId) => {
      const workspaceId = await ctx.db.insert("workspaces", { ownerId: userId, name: `${args.name.split(" ")[0]}'s Workspace`, slug: `${args.name.toLowerCase().replace(/\s+/g, "-")}-${Math.random().toString(36).slice(2, 6)}`, plan: "Free", createdAt: now(), updatedAt: now() });
      await ctx.db.insert("workspace_members", { workspaceId, userId, role: "Owner", createdAt: now(), updatedAt: now() });
      await ctx.db.insert("plan_state", { workspaceId, plan: "Free", status: "trialing", updatedAt: now() });
      return ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", workspaceId).eq("userId", userId)).first();
    };
    if (!user) {
      const userId = await ctx.db.insert("users", { externalId: args.externalId, email: args.email, emailKey: args.email.trim().toLowerCase(), name: args.name, createdAt: now(), updatedAt: now() });
      user = await ctx.db.get(userId);
      const membership = await personalWorkspace(userId);
      return { user, membership, workspaceName: (await ctx.db.get(membership.workspaceId))?.name };
    }

    // A workspace the user owns, while they are still a member of it; else any membership they
    // hold. Owning a workspace they were removed from gives them nothing there (docs/admetos.md).
    const owned = await ctx.db.query("workspaces").withIndex("by_owner", (q) => q.eq("ownerId", user._id)).first();
    const ownedMembership = owned ? await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", owned._id).eq("userId", user._id)).first() : null;
    const membership = ownedMembership ?? (await ctx.db.query("workspace_members").withIndex("by_user", (q) => q.eq("userId", user._id)).first()) ?? (await personalWorkspace(user._id));
    return { user, membership, workspaceName: (await ctx.db.get(membership.workspaceId))?.name };
  }
});

export const listSystems = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    return ctx.db.query("systems").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
  }
});

// Creating and archiving a system also writes its Admetos event, in the same transaction.
export const createSystem = mutation({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users"), name: v.string(), description: v.string() },
  handler: async (ctx, args) => {
    const { userId, ...rest } = args;
    const at = Date.now();
    const id = await ctx.db.insert("systems", { ...rest, createdBy: userId, createdAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString() });
    await enqueueSystemEvent(ctx, "system.created", { id: String(id), workspaceId: String(args.workspaceId), name: args.name }, at);
    return id;
  }
});

export const updateSystem = mutation({
  args: { systemId: v.id("systems"), name: v.optional(v.string()), description: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const patch: Record<string, string> = { updatedAt: now() };
    if (args.name !== undefined) patch.name = args.name;
    if (args.description !== undefined) patch.description = args.description;
    await ctx.db.patch(args.systemId, patch);
  }
});

export const updateUserName = mutation({
  args: { externalId: v.string(), name: v.string() },
  handler: async (ctx, args) => {
    const user = await ctx.db.query("users").withIndex("by_external", (q) => q.eq("externalId", args.externalId)).first();
    if (user) await ctx.db.patch(user._id, { name: args.name, updatedAt: now() });
  }
});

export const archiveSystem = mutation({
  args: { systemId: v.id("systems") },
  handler: async (ctx, args) => {
    const system = await ctx.db.get(args.systemId);
    if (!system) throw new Error("System not found.");
    const at = Date.now();
    const archivedAt = new Date(at).toISOString();
    await ctx.db.patch(args.systemId, { archivedAt, updatedAt: archivedAt });
    await enqueueSystemEvent(ctx, "system.archived", { id: String(system._id), workspaceId: String(system.workspaceId), name: system.name }, at, archivedAt);
  }
});


export const restoreSystem = mutation({
  args: { systemId: v.id("systems") },
  handler: async (ctx, args) => ctx.db.patch(args.systemId, { archivedAt: undefined, updatedAt: now() })
});
export const ownerOf = query({
  args: { systemId: v.optional(v.string()), nodeId: v.optional(v.string()), pipeId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    let systemId = args.systemId ? ctx.db.normalizeId("systems", args.systemId) : null;
    if (!systemId && args.nodeId) {
      const nodeId = ctx.db.normalizeId("system_nodes", args.nodeId);
      systemId = nodeId ? ((await ctx.db.get(nodeId))?.systemId ?? null) : null;
    }
    if (!systemId && args.pipeId) {
      const pipeId = ctx.db.normalizeId("system_pipes", args.pipeId);
      systemId = pipeId ? ((await ctx.db.get(pipeId))?.systemId ?? null) : null;
    }
    const system = systemId ? await ctx.db.get(systemId) : null;
    return system ? { systemId: String(system._id), workspaceId: String(system.workspaceId) } : null;
  }
});

export const getSystemBundle = query({
  args: { systemId: v.id("systems") },
  handler: async (ctx, args) => {
    const [system, nodes, pipes, comments, versions, presence] = await Promise.all([
      ctx.db.get(args.systemId),
      ctx.db.query("system_nodes").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect(),
      ctx.db.query("system_pipes").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect(),
      ctx.db.query("system_comments").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect(),
      ctx.db.query("system_versions").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect(),
      ctx.db.query("system_presence").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect()
    ]);
    return { system, nodes, pipes, comments, versions, presence };
  }
});

// Id lookups for the server's workspace checks (src/domain/services/object_access.ts). They take
// a plain string so a malformed or foreign-table id answers null rather than a validation error.
export const getSystem = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("systems", args.id);
    return id ? ctx.db.get(id) : null;
  }
});

export const getNodeRef = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("system_nodes", args.id);
    const node = id ? await ctx.db.get(id) : null;
    return node ? { id: node._id, systemId: node.systemId } : null;
  }
});

export const getPipeRef = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("system_pipes", args.id);
    const pipe = id ? await ctx.db.get(id) : null;
    return pipe ? { id: pipe._id, systemId: pipe.systemId } : null;
  }
});

export const addNode = mutation({
  args: { systemId: v.id("systems"), type: v.string(), title: v.string(), description: v.optional(v.string()), x: v.number(), y: v.number() },
  handler: async (ctx, args) => {
    const nodeId = await ctx.db.insert("system_nodes", { systemId: args.systemId, type: args.type, title: args.title, description: args.description, position: { x: args.x, y: args.y }, portIds: [`${Math.random().toString(36).slice(2)}_in`, `${Math.random().toString(36).slice(2)}_out`], config: {}, createdAt: now(), updatedAt: now() });
    return nodeId;
  }
});

export const updateNode = mutation({
  args: { nodeId: v.id("system_nodes"), title: v.optional(v.string()), description: v.optional(v.string()), x: v.optional(v.number()), y: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) return;
    await ctx.db.patch(args.nodeId, { title: args.title ?? node.title, description: args.description ?? node.description, position: { x: args.x ?? node.position.x, y: args.y ?? node.position.y }, updatedAt: now() });
  }
});

export const deleteNode = mutation({
  args: { nodeId: v.id("system_nodes") },
  handler: async (ctx, args) => {
    const node = await ctx.db.get(args.nodeId);
    if (!node) return;
    const pipes = await ctx.db.query("system_pipes").withIndex("by_system", (q) => q.eq("systemId", node.systemId)).collect();
    for (const pipe of pipes) {
      if (pipe.fromNodeId === args.nodeId || pipe.toNodeId === args.nodeId) await ctx.db.delete(pipe._id);
    }
    await ctx.db.delete(args.nodeId);
  }
});

export const addPipe = mutation({
  args: { systemId: v.id("systems"), fromNodeId: v.id("system_nodes"), fromPortId: v.string(), toNodeId: v.id("system_nodes"), toPortId: v.string() },
  handler: async (ctx, args) => ctx.db.insert("system_pipes", { ...args, createdAt: now(), updatedAt: now() })
});

export const deletePipe = mutation({
  args: { pipeId: v.id("system_pipes") },
  handler: async (ctx, args) => ctx.db.delete(args.pipeId)
});

export const addComment = mutation({
  args: { systemId: v.id("systems"), authorId: v.id("users"), body: v.string(), nodeId: v.optional(v.id("system_nodes")) },
  handler: async (ctx, args) => ctx.db.insert("system_comments", { ...args, createdAt: now(), updatedAt: now() })
});

export const addVersion = mutation({
  args: { systemId: v.id("systems"), authorId: v.id("users"), name: v.string(), snapshot: v.string() },
  handler: async (ctx, args) => ctx.db.insert("system_versions", { ...args, createdAt: now() })
});

export const upsertPresence = mutation({
  args: { systemId: v.id("systems"), userId: v.id("users"), sessionId: v.string(), selectedNodeId: v.optional(v.id("system_nodes")), editingTarget: v.optional(v.string()), cursorX: v.optional(v.number()), cursorY: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("system_presence").withIndex("by_system_user_session", (q) => q.eq("systemId", args.systemId).eq("userId", args.userId).eq("sessionId", args.sessionId)).first();
    const payload = { systemId: args.systemId, userId: args.userId, sessionId: args.sessionId, selectedNodeId: args.selectedNodeId, editingTarget: args.editingTarget, cursor: args.cursorX !== undefined && args.cursorY !== undefined ? { x: args.cursorX, y: args.cursorY } : undefined, lastSeenAt: now(), updatedAt: now() };
    if (existing) await ctx.db.patch(existing._id, payload); else await ctx.db.insert("system_presence", payload);

    const rows = await ctx.db.query("system_presence").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect();
    const cutoff = Date.now() - 120000;
    for (const row of rows) {
      if (new Date(row.lastSeenAt).getTime() < cutoff) await ctx.db.delete(row._id);
    }
  }
});

// Adds a known user to a workspace. There is no email-only branch: an invite is made by
// createInvite and addressed to one person, never an open link (src/lib/invites/accept.ts).
export const addCollaborator = mutation({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users"), email: v.string(), role: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.userId)).first();
    if (existing) return;
    await ctx.db.insert("workspace_members", { workspaceId: args.workspaceId, userId: args.userId, role: args.role as never, createdAt: now(), updatedAt: now() });
  }
});

export const listWorkspaceMembers = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("workspace_members").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    // With each member's name and email, so the Members page never shows ids.
    return Promise.all(rows.map(async (row) => {
      const user = await ctx.db.get(row.userId);
      return { ...row, name: user?.name, email: user?.email };
    }));
  }
});

export const listInvites = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    return ctx.db.query("system_invites").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
  }
});

// An invite never grants Owner (src/domain/permissions canGrantRole decides the rest).
const invitableRole = v.union(v.literal("Admin"), v.literal("Editor"), v.literal("Commenter"), v.literal("Viewer"));

export const createInvite = mutation({
  args: { workspaceId: v.id("workspaces"), invitedBy: v.id("users"), email: v.string(), role: invitableRole, token: v.string(), expiresAt: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.insert("system_invites", { workspaceId: args.workspaceId, invitedBy: args.invitedBy, email: args.email, role: args.role, token: args.token, status: "pending", expiresAt: args.expiresAt, createdAt: now() });
  }
});

export const getInviteByToken = query({
  args: { token: v.string() },
  handler: async (ctx, args) => ctx.db.query("system_invites").withIndex("by_token", (q) => q.eq("token", args.token)).first()
});

// email and emailVerified are what the accepting person's identity provider says, read by the
// Next.js server from their session; this mutation answers only that server (./_server).
// Every refusal is the same error, whether or not the token exists.
export const acceptInvite = mutation({
  args: { token: v.string(), userId: v.id("users"), email: v.string(), emailVerified: v.boolean() },
  handler: async (ctx, args) => {
    const invite = await ctx.db.query("system_invites").withIndex("by_token", (q) => q.eq("token", args.token)).first();
    if (!invite || invite.role === "Owner" || !inviteAcceptable(invite, { email: args.email, emailVerified: args.emailVerified }, Date.now())) throw new Error(INVITE_INVALID);
    await ctx.db.patch(invite._id, { status: "accepted", acceptedBy: args.userId, acceptedAt: now() });
    const existing = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", invite.workspaceId).eq("userId", args.userId)).first();
    if (!existing) {
      await ctx.db.insert("workspace_members", { workspaceId: invite.workspaceId, userId: args.userId, role: invite.role as never, createdAt: now(), updatedAt: now() });
    }
  }
});

export const cancelInvite = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const invite = await ctx.db.query("system_invites").withIndex("by_token", (q) => q.eq("token", args.token)).first();
    if (!invite) throw new Error("Invite not found.");
    await ctx.db.patch(invite._id, { status: "canceled", canceledAt: now() });
  }
});

export const updateMemberRole = mutation({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users"), role: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.userId)).first();
    if (!row) throw new Error("Membership not found.");
    await ctx.db.patch(row._id, { role: args.role as never, updatedAt: now() });
  }
});

export const removeMember = mutation({
  args: { workspaceId: v.id("workspaces"), userId: v.id("users") },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", args.userId)).first();
    if (!row) throw new Error("Membership not found.");
    if (row.role === "Owner") throw new Error("The Owner cannot be removed.");
    await ctx.db.delete(row._id);
  }
});

/** One transaction: the new Owner, the old Owner as Admin, and the workspace's owner field. */
export const transferOwnership = mutation({
  args: { workspaceId: v.id("workspaces"), fromUserId: v.id("users"), toUserId: v.id("users") },
  handler: async (ctx, args) => {
    const member = (userId: typeof args.fromUserId) => ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) => q.eq("workspaceId", args.workspaceId).eq("userId", userId)).first();
    const [from, to] = await Promise.all([member(args.fromUserId), member(args.toUserId)]);
    if (!from || !to || from.role !== "Owner") throw new Error("Ownership can only move from the Owner to another member.");
    await ctx.db.patch(from._id, { role: "Admin" as never, updatedAt: now() });
    await ctx.db.patch(to._id, { role: "Owner" as never, updatedAt: now() });
    await ctx.db.patch(args.workspaceId, { ownerId: args.toUserId });
  }
});

export const getPlanState = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => ctx.db.query("plan_state").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).first()
});

export const upsertPlanState = mutation({
  args: { workspaceId: v.id("workspaces"), plan: v.union(v.literal("Free"), v.literal("Pro"), v.literal("Builder")), status: v.union(v.literal("active"), v.literal("canceled"), v.literal("past_due"), v.literal("trialing")), externalCustomerId: v.optional(v.string()), externalSubscriptionId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("plan_state").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).first();
    if (row) await ctx.db.patch(row._id, { plan: args.plan, status: args.status, externalCustomerId: args.externalCustomerId, externalSubscriptionId: args.externalSubscriptionId, updatedAt: now() });
    else await ctx.db.insert("plan_state", { workspaceId: args.workspaceId, plan: args.plan, status: args.status, externalCustomerId: args.externalCustomerId, externalSubscriptionId: args.externalSubscriptionId, updatedAt: now() });
  }
});

// A Creem event, verified by the Next.js webhook route. The event id and the plan change are
// written in this one mutation, so a redelivery is a no-op and a retry after a failure applies.
export const applyBillingEvent = mutation({
  args: {
    eventId: v.string(),
    occurredAt: v.number(),
    workspaceId: v.string(),
    plan: v.union(v.literal("Free"), v.literal("Pro"), v.literal("Builder")),
    status: v.union(v.literal("active"), v.literal("canceled"), v.literal("past_due"), v.literal("trialing")),
    externalCustomerId: v.optional(v.string()),
    externalSubscriptionId: v.optional(v.string()),
    ifCurrentSubscription: v.optional(v.boolean())
  },
  handler: async (ctx, args) => {
    const seen = await ctx.db.query("billing_events").withIndex("by_event", (q) => q.eq("eventId", args.eventId)).first();
    if (seen) return "duplicate";
    const workspaceId = ctx.db.normalizeId("workspaces", args.workspaceId);
    if (!workspaceId || !(await ctx.db.get(workspaceId))) return "unknown_workspace";
    const row = await ctx.db.query("plan_state").withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId)).first();
    const outcome = billingEventOutcome(row, args);
    await ctx.db.insert("billing_events", { eventId: args.eventId, workspaceId, occurredAt: args.occurredAt, outcome, receivedAt: now() });
    if (outcome !== "applied") return outcome;
    const next = { plan: args.plan, status: args.status, externalCustomerId: args.externalCustomerId ?? row?.externalCustomerId, externalSubscriptionId: args.externalSubscriptionId ?? row?.externalSubscriptionId, lastEventAt: args.occurredAt, updatedAt: now() };
    if (row) await ctx.db.patch(row._id, next);
    else await ctx.db.insert("plan_state", { workspaceId, ...next });
    return "applied";
  }
});

async function tokenIssuer(ctx, workspaceId, userId) {
  const member = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) =>
    q.eq("workspaceId", workspaceId).eq("userId", userId)).unique();
  return member && { id: member._id, createdAt: member.createdAt, role: member.role };
}

export const createAgentToken = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    name: v.string(),
    capabilities: v.array(v.string()),
    mcp: v.optional(v.object({ tools: v.array(v.string()), capabilities: v.array(v.string()) })),
    systemId: v.optional(v.id("systems")),
    tokenHash: v.string(),
    tokenPreview: v.string(),
    expiresAt: v.optional(v.string()),
    createdByUserId: v.id("users")
  },
  handler: async (ctx, args) => {
    const [member, workspace] = await Promise.all([
      tokenIssuer(ctx, args.workspaceId, args.createdByUserId), ctx.db.get("workspaces", args.workspaceId)
    ]);
    if (!workspace || workspace.admetosEndedAt != null || !member) throw new Error("Membership required.");
    return ctx.db.insert("agent_tokens", {
      membershipId: member.id,
      workspaceId: args.workspaceId,
      name: args.name,
      capabilities: args.mcp ? [] : args.capabilities,
      mcp: args.mcp,
      systemId: args.systemId,
      tokenHash: args.tokenHash,
      tokenPreview: args.tokenPreview,
      expiresAt: args.expiresAt,
      createdByUserId: args.createdByUserId,
      createdAt: now()
    });
  }
});

export const listAgentTokens = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const [tokens, members] = await Promise.all([
      ctx.db.query("agent_tokens").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect(),
      ctx.db.query("workspace_members").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect()
    ]);
    const issuers = new Map(members.map((m) => [m.userId, { id: m._id, createdAt: m.createdAt }]));
    return tokens.map(({ tokenHash, membershipId, ...row }) => ({
      ...row, issuerDetached: !issuerMatches({ membershipId, createdAt: row.createdAt }, issuers.get(row.createdByUserId))
    }));
  }
});

export const getAgentTokenByHash = query({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => ctx.db.query("agent_tokens").withIndex("by_token_hash", (q) => q.eq("tokenHash", args.tokenHash)).first()
});

// Changing the grant and recording the decision are one transaction. A stale
// settings tab cannot resume a grant after another reviewer has acted on it.
export const changeAgentGrant = mutation({
  args: {
    workspaceId: v.id("workspaces"), userId: v.id("users"), tokenId: v.string(),
    change: v.union(
      v.object({ action: v.union(v.literal("pause"), v.literal("resume")), revision: v.number() }),
      v.object({ action: v.literal("review"), revision: v.number(), days: v.union(v.literal(7), v.literal(30), v.literal(90)) }),
      v.object({ action: v.literal("revoke") })
    )
  },
  handler: async (ctx, request) => {
    const { workspaceId, userId } = request;
    const id = ctx.db.normalizeId("agent_tokens", request.tokenId);
    if (!id) return "unavailable";
    const [token, workspace, member] = await Promise.all([
      ctx.db.get("agent_tokens", id), ctx.db.get("workspaces", workspaceId),
      ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) =>
        q.eq("workspaceId", workspaceId).eq("userId", userId)).unique()
    ]);
    if (!token || !workspace || workspace.admetosEndedAt != null) return "unavailable";
    const at = Date.now();
    const issuer = await tokenIssuer(ctx, workspaceId, token.createdByUserId);
    const decision = grantChange({ ...token, issuerDetached: !issuerMatches(token, issuer) }, request, member?.role, at);
    if (decision.result !== "changed") return decision.result;
    await ctx.db.patch(id, decision.patch);
    await ctx.db.insert("audit_events", {
      workspaceId, actorType: "user", actorId: userId, action: "token." + request.change.action,
      targetType: "agent_token", targetId: id, outcome: "success",
      createdAt: new Date(at).toISOString(), metadata: decision.metadata, systemId: token.systemId
    });
    return decision.result;
  }
});

export const revokeAgentToken = mutation({
  args: { tokenId: v.id("agent_tokens") },
  handler: async (ctx, args) => ctx.db.patch(args.tokenId, { revokedAt: now() })
});

/** One indexed authorization per request. The grant, issuer and organization
 * are observed in one snapshot. Never return the stored digest. */
export const authenticateAgentToken = mutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }) => {
    const token = await ctx.db.query("agent_tokens").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).unique();
    const at = Date.now();
    if (!token || grantStatus(token, at) !== "active") return null;
    const { workspaceId, createdByUserId, capabilities, systemId } = token;
    const [workspace, issuer] = await Promise.all([
      ctx.db.get("workspaces", workspaceId), tokenIssuer(ctx, workspaceId, createdByUserId)
    ]);
    if (!workspace || workspace.admetosEndedAt != null || !issuerMatches(token, issuer)) return null;
    // Avoid contending on a busy shared grant for every concurrent fleet request.
    if (!token.lastUsedAt || at - Date.parse(token.lastUsedAt) >= 1000)
      await ctx.db.patch(token._id, { lastUsedAt: new Date(at).toISOString() });
    return { id: token._id, workspaceId, createdByUserId, capabilities, mcp:token.mcp, systemId, role: issuer.role };
  }
});

export const addAuditEvent = mutation({
  args: {
    actorType: v.union(v.literal("user"), v.literal("agent")),
    actorId: v.string(),
    workspaceId: v.id("workspaces"),
    action: v.string(),
    targetType: v.string(),
    targetId: v.optional(v.string()),
    outcome: v.union(v.literal("success"), v.literal("failure")),
    metadata: v.optional(v.string()),
    systemId: v.optional(v.id("systems"))
  },
  handler: async (ctx, args) => {
    await ctx.db.insert("audit_events", { ...args, createdAt: now() });
  }
});

/**
 * One page of a workspace's audit events, newest first. Filters run inside
 * the query so a page holds matching rows; `continueCursor` is null on the
 * last page. Transport lives in the metadata JSON and is filtered by the caller.
 */
export const listAuditEvents = query({
  args: {
    workspaceId: v.id("workspaces"),
    actorType: v.optional(v.string()),
    actorId: v.optional(v.string()),
    actionPrefix: v.optional(v.string()),
    systemId: v.optional(v.string()),
    outcome: v.optional(v.string()),
    since: v.optional(v.string()),
    until: v.optional(v.string()),
    numItems: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null()))
  },
  handler: async (ctx, args) => {
    const numItems = Math.min(Math.max(Math.floor(args.numItems ?? 100), 1), 500);
    let q = ctx.db.query("audit_events").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).order("desc");
    if (args.actorType) q = q.filter((f) => f.eq(f.field("actorType"), args.actorType));
    if (args.actorId) q = q.filter((f) => f.eq(f.field("actorId"), args.actorId));
    if (args.actionPrefix) q = q.filter((f) => f.and(f.gte(f.field("action"), args.actionPrefix), f.lt(f.field("action"), `${args.actionPrefix}￿`)));
    if (args.systemId) q = q.filter((f) => f.eq(f.field("systemId"), args.systemId));
    if (args.outcome) q = q.filter((f) => f.eq(f.field("outcome"), args.outcome));
    if (args.since) q = q.filter((f) => f.gte(f.field("createdAt"), args.since));
    if (args.until) q = q.filter((f) => f.lte(f.field("createdAt"), args.until));
    const result = await q.paginate({ numItems, cursor: args.cursor ?? null });
    return { page: result.page, continueCursor: result.isDone ? null : result.continueCursor };
  }
});

export const getIdempotencyKey = query({
  args: { workspaceId: v.id("workspaces"), actorId: v.string(), route: v.string(), key: v.string() },
  handler: async (ctx, args) => ctx.db.query("idempotency_keys").withIndex("by_lookup", (q) => q.eq("workspaceId", args.workspaceId).eq("actorId", args.actorId).eq("route", args.route).eq("key", args.key)).first()
});

export const putIdempotencyKey = mutation({
  args: { workspaceId: v.id("workspaces"), actorId: v.string(), route: v.string(), key: v.string(), requestHash: v.string(), responseJson: v.string(), statusCode: v.number() },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("idempotency_keys").withIndex("by_lookup", (q) => q.eq("workspaceId", args.workspaceId).eq("actorId", args.actorId).eq("route", args.route).eq("key", args.key)).first();
    if (existing) return;
    await ctx.db.insert("idempotency_keys", { ...args, createdAt: now() });
  }
});

export const consumeRateLimit = mutation({
  args: { bucket: v.string(), windowStart: v.string(), units: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const units = args.units ?? 1;
    if (!Number.isSafeInteger(units) || units < 1 || units > 100) throw new Error("Invalid rate limit units.");
    const row = await ctx.db.query("rate_limits").withIndex("by_bucket_window", (q) => q.eq("bucket", args.bucket).eq("windowStart", args.windowStart)).first();
    if (row) {
      await ctx.db.patch(row._id, { count: row.count + units, updatedAt: now() });
      return row.count + units;
    }
    await ctx.db.insert("rate_limits", { bucket: args.bucket, windowStart: args.windowStart, count: units, updatedAt: now() });
    return units;
  }
});

export const createFeedbackItem = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    createdBy: v.id("users"),
    actorType: v.union(v.literal("user"), v.literal("agent")),
    actorId: v.string(),
    category: v.union(v.literal("bug"), v.literal("ux"), v.literal("feature_request"), v.literal("reliability"), v.literal("billing"), v.literal("other")),
    severity: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    summary: v.string(),
    details: v.string(),
    page: v.string(),
    systemId: v.optional(v.id("systems")),
    userEmail: v.optional(v.string())
  },
  handler: async (ctx, args) => ctx.db.insert("feedback_items", { ...args, status: "new", createdAt: now(), updatedAt: now() })
});

export const listFeedbackItems = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => ctx.db.query("feedback_items").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect()
});

export const createAgentSession = mutation({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), title: v.string(), createdBy: v.id("users") },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("agent_sessions", { ...args, createdAt: now(), updatedAt: now() });
    return ctx.db.get(id);
  }
});

export const listAgentSessions = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("agent_sessions").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    return rows.filter((row) => !args.systemId || row.systemId === args.systemId);
  }
});

export const addAgentMessage = mutation({
  args: { sessionId: v.id("agent_sessions"), runId: v.optional(v.id("agent_runs")), workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), role: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("agent_messages", { ...args, createdAt: now() });
    return ctx.db.get(id);
  }
});

export const listAgentMessages = query({
  args: { sessionId: v.id("agent_sessions") },
  handler: async (ctx, args) => ctx.db.query("agent_messages").withIndex("by_session", (q) => q.eq("sessionId", args.sessionId)).collect()
});

export const createAgentRun = mutation({
  args: { sessionId: v.id("agent_sessions"), workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), userMessageId: v.id("agent_messages") },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("agent_runs", { ...args, status: "created", createdAt: now(), updatedAt: now() });
    return ctx.db.get(id);
  }
});

export const patchAgentRun = mutation({
  args: { runId: v.id("agent_runs"), status: v.string(), expectedStatus: v.optional(v.string()), startedAt: v.optional(v.string()), endedAt: v.optional(v.string()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get(args.runId);
    if (args.expectedStatus !== undefined && run?.status !== args.expectedStatus) throw new Error("agent_state_changed");
    if (!run) return;
    await ctx.db.patch(args.runId, { status: args.status, startedAt: args.startedAt ?? run.startedAt, endedAt: args.endedAt ?? run.endedAt, error: args.error ?? run.error, updatedAt: now() });
  }
});

export const getAgentRun = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.get(args.runId)
});

export const addAgentRunEvent = mutation({
  args: { sessionId: v.id("agent_sessions"), runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), type: v.string(), at: v.string(), sequence: v.number(), text: v.optional(v.string()), status: v.optional(v.string()), metadata: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("agent_run_events", args);
    return ctx.db.get(id);
  }
});

export const listAgentRunEvents = query({
  args: { runId: v.optional(v.id("agent_runs")), sessionId: v.optional(v.id("agent_sessions")) },
  handler: async (ctx, args) => {
    if (args.runId) return ctx.db.query("agent_run_events").withIndex("by_run", (q) => q.eq("runId", args.runId!)).collect();
    if (args.sessionId) return ctx.db.query("agent_run_events").withIndex("by_session", (q) => q.eq("sessionId", args.sessionId!)).collect();
    return [];
  }
});

export const addGraphActionProposal = mutation({
  args: {
    runId: v.id("agent_runs"),
    sessionId: v.id("agent_sessions"),
    workspaceId: v.id("workspaces"),
    targetSystemId: v.id("systems"),
    actionId: v.string(),
    actionType: v.string(),
    actorType: v.string(),
    actorId: v.string(),
    payload: v.string(),
    rationale: v.string(),
    riskClass: v.string(),
    applyMode: v.string(),
    sequence: v.number(),
    validationStatus: v.string(),
    status: v.string(),
    proposedAt: v.string(),
    appliedAt: v.optional(v.string()),
    reviewDecision: v.optional(v.string()),
    error: v.optional(v.string())
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("graph_action_proposals", args);
    return ctx.db.get(id);
  }
});

export const patchGraphActionProposal = mutation({
  args: { proposalId: v.id("graph_action_proposals"), status: v.string(), expectedStatus: v.optional(v.string()), appliedAt: v.optional(v.string()), reviewDecision: v.optional(v.string()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.proposalId);
    if (args.expectedStatus !== undefined && row?.status !== args.expectedStatus) throw new Error("agent_state_changed");
    if (!row) return;
    await ctx.db.patch(args.proposalId, {
      status: args.status,
      appliedAt: args.appliedAt ?? row.appliedAt,
      reviewDecision: args.reviewDecision ?? row.reviewDecision,
      error: args.error ?? row.error
    });
  }
});

export const getGraphActionProposal = query({
  args: { proposalId: v.id("graph_action_proposals") },
  handler: async (ctx, args) => ctx.db.get(args.proposalId)
});

export const listGraphActionProposals = query({
  args: { workspaceId: v.optional(v.id("workspaces")), runId: v.optional(v.id("agent_runs")), systemId: v.optional(v.id("systems")), status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const rows = args.runId
      ? await ctx.db.query("graph_action_proposals").withIndex("by_run", (q) => q.eq("runId", args.runId!)).collect()
      : args.systemId
        ? await ctx.db.query("graph_action_proposals").withIndex("by_system", (q) => q.eq("targetSystemId", args.systemId!)).collect()
        : args.workspaceId ? await ctx.db.query("graph_action_proposals").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).order("desc").take(250) : [];
    return rows.filter((row) => (!args.workspaceId || args.workspaceId === row.workspaceId) && (!args.status || row.status === args.status));
  }
});

export const addAppliedGraphAction = mutation({
  args: {
    proposalId: v.id("graph_action_proposals"),
    runId: v.id("agent_runs"),
    sessionId: v.id("agent_sessions"),
    workspaceId: v.id("workspaces"),
    targetSystemId: v.id("systems"),
    actionType: v.string(),
    appliedAt: v.string(),
    validationIssueCount: v.number(),
    versionCheckpointId: v.optional(v.id("versions"))
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("applied_graph_actions", args);
    return ctx.db.get(id);
  }
});

export const listAppliedGraphActions = query({
  args: { runId: v.optional(v.id("agent_runs")), systemId: v.optional(v.id("systems")) },
  handler: async (ctx, args) => {
    if (args.runId) return ctx.db.query("applied_graph_actions").withIndex("by_run", (q) => q.eq("runId", args.runId!)).collect();
    if (args.systemId) return ctx.db.query("applied_graph_actions").withIndex("by_system", (q) => q.eq("targetSystemId", args.systemId!)).collect();
    return [];
  }
});

export const upsertRunPlan = mutation({
  args: { planId: v.optional(v.id("run_plans")), runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), summary: v.string(), status: v.string(), confidence: v.number(), requiresApproval: v.boolean(), stepsJson: v.string() },
  handler: async (ctx, args) => {
    if (args.planId) {
      await ctx.db.patch(args.planId, { summary: args.summary, status: args.status, confidence: args.confidence, requiresApproval: args.requiresApproval, stepsJson: args.stepsJson, updatedAt: now() });
      return ctx.db.get(args.planId);
    }
    const id = await ctx.db.insert("run_plans", { ...args, createdAt: now(), updatedAt: now() });
    return ctx.db.get(id);
  }
});

export const getRunPlan = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("run_plans").withIndex("by_run", (q) => q.eq("runId", args.runId)).first()
});

export const addToolCall = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), toolName: v.string(), inputJson: v.string(), outputJson: v.optional(v.string()), status: v.string(), error: v.optional(v.string()), startedAt: v.string(), completedAt: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("tool_calls", args);
    return ctx.db.get(id);
  }
});

export const listToolCalls = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("tool_calls").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});

export const addApprovalRequest = mutation({
  args: { runId: v.id("agent_runs"), proposalId: v.id("graph_action_proposals"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), targetType: v.string(), targetRef: v.string(), reason: v.string(), status: v.string(), decisionNote: v.optional(v.string()), requestedAt: v.string(), decidedAt: v.optional(v.string()), decidedBy: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("approval_requests", args);
    return ctx.db.get(id);
  }
});

export const listApprovalRequests = query({
  args: { runId: v.optional(v.id("agent_runs")), systemId: v.optional(v.id("systems")), status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const rows = args.runId
      ? await ctx.db.query("approval_requests").withIndex("by_run", (q) => q.eq("runId", args.runId!)).collect()
      : args.systemId
        ? await ctx.db.query("approval_requests").withIndex("by_system", (q) => q.eq("systemId", args.systemId!)).collect()
        : [];
    return rows.filter((row) => !args.status || row.status === args.status);
  }
});

export const getApprovalRequest = query({
  args: { requestId: v.id("approval_requests") },
  handler: async (ctx, args) => ctx.db.get(args.requestId)
});

export const patchApprovalRequest = mutation({
  args: { requestId: v.id("approval_requests"), status: v.string(), expectedStatus: v.optional(v.string()), decidedAt: v.optional(v.string()), decidedBy: v.optional(v.id("users")), decisionNote: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.requestId);
    if (args.expectedStatus !== undefined && row?.status !== args.expectedStatus) throw new Error("agent_state_changed");
    if (!row) return;
    await ctx.db.patch(args.requestId, { status: args.status, decidedAt: args.decidedAt ?? row.decidedAt, decidedBy: args.decidedBy ?? row.decidedBy, decisionNote: args.decisionNote ?? row.decisionNote });
  }
});

export const addRunStageRecord = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), stage: v.string(), status: v.string(), summary: v.optional(v.string()), at: v.string() },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("run_stage_records", args);
    return ctx.db.get(id);
  }
});
export const listRunStageRecords = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("run_stage_records").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});

export const addPlanRevision = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), version: v.number(), summary: v.string(), critique: v.optional(v.string()), assumptionsJson: v.string(), openQuestionsJson: v.string(), unresolvedRisksJson: v.string(), recommendedNextStepsJson: v.string(), createdAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("plan_revisions", args); return ctx.db.get(id); }
});
export const listPlanRevisions = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("plan_revisions").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});

export const addRoleActivity = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), stage: v.string(), role: v.string(), summary: v.string(), startedAt: v.string(), completedAt: v.optional(v.string()) },
  handler: async (ctx, args) => { const id = await ctx.db.insert("role_activities", args); return ctx.db.get(id); }
});
export const listRoleActivities = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("role_activities").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});

export const addProposalBatch = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), stage: v.string(), summary: v.string(), rationale: v.string(), proposalIdsJson: v.string(), status: v.string(), createdAt: v.string(), updatedAt: v.string(), reviewerNote: v.optional(v.string()) },
  handler: async (ctx, args) => { const id = await ctx.db.insert("proposal_batches", args); return ctx.db.get(id); }
});
export const patchProposalBatch = mutation({
  args: { batchId: v.id("proposal_batches"), status: v.string(), updatedAt: v.optional(v.string()), reviewerNote: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.batchId);
    if (!row) return;
    await ctx.db.patch(args.batchId, { status: args.status, updatedAt: args.updatedAt ?? row.updatedAt, reviewerNote: args.reviewerNote ?? row.reviewerNote });
  }
});
export const listProposalBatches = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("proposal_batches").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});

export const addSubAgentTask = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), stage: v.string(), role: v.string(), skillId: v.string(), title: v.string(), contextPackJson: v.string(), status: v.string(), createdAt: v.string(), startedAt: v.optional(v.string()), completedAt: v.optional(v.string()), error: v.optional(v.string()) },
  handler: async (ctx, args) => { const id = await ctx.db.insert("sub_agent_tasks", args); return ctx.db.get(id); }
});
export const patchSubAgentTask = mutation({
  args: { taskId: v.id("sub_agent_tasks"), status: v.string(), startedAt: v.optional(v.string()), completedAt: v.optional(v.string()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.taskId);
    if (!row) return;
    await ctx.db.patch(args.taskId, { status: args.status, startedAt: args.startedAt ?? row.startedAt, completedAt: args.completedAt ?? row.completedAt, error: args.error ?? row.error });
  }
});
export const listSubAgentTasks = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("sub_agent_tasks").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});
export const addSubAgentResult = mutation({
  args: { taskId: v.id("sub_agent_tasks"), runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), planSummary: v.optional(v.string()), critique: v.optional(v.string()), proposedActionTypesJson: v.string(), openQuestionsJson: v.string(), conflictSignalsJson: v.string(), createdAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("sub_agent_results", args); return ctx.db.get(id); }
});
export const listSubAgentResults = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("sub_agent_results").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});
export const addSkillInvocation = mutation({
  args: { taskId: v.id("sub_agent_tasks"), runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), skillId: v.string(), inputSummary: v.string(), status: v.string(), outputSummary: v.optional(v.string()), createdAt: v.string(), completedAt: v.optional(v.string()) },
  handler: async (ctx, args) => { const id = await ctx.db.insert("skill_invocations", args); return ctx.db.get(id); }
});
export const listSkillInvocations = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("skill_invocations").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});
export const addOrchestrationStep = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), stage: v.string(), decision: v.string(), summary: v.string(), at: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("orchestration_steps", args); return ctx.db.get(id); }
});
export const listOrchestrationSteps = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("orchestration_steps").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});
export const addReconciliationRecord = mutation({
  args: { runId: v.id("agent_runs"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), inputTaskIdsJson: v.string(), decision: v.string(), summary: v.string(), createdAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("reconciliation_records", args); return ctx.db.get(id); }
});
export const listReconciliationRecords = query({
  args: { runId: v.id("agent_runs") },
  handler: async (ctx, args) => ctx.db.query("reconciliation_records").withIndex("by_run", (q) => q.eq("runId", args.runId)).collect()
});

export const updateFeedbackStatus = mutation({
  args: { workspaceId: v.id("workspaces"), id: v.id("feedback_items"), status: v.union(v.literal("new"), v.literal("reviewing"), v.literal("closed")), updatedBy: v.id("users") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.id);
    if (!row || row.workspaceId !== args.workspaceId) throw new Error("Feedback not found.");
    await ctx.db.patch(args.id, { status: args.status, updatedAt: now() });
  }
});

export const addMemoryEntry = mutation({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), sessionId: v.optional(v.id("agent_sessions")), runId: v.optional(v.id("agent_runs")), scope: v.string(), type: v.string(), source: v.string(), confidence: v.string(), status: v.string(), title: v.string(), summary: v.string(), detail: v.optional(v.string()), tagsJson: v.string(), provenanceJson: v.string(), staleAfter: v.optional(v.string()), createdAt: v.string(), updatedAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("memory_entries", args); return ctx.db.get(id); }
});
export const listMemoryEntries = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), sessionId: v.optional(v.id("agent_sessions")), runId: v.optional(v.id("agent_runs")), status: v.optional(v.string()), type: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("memory_entries").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    return rows.filter((row) => (!args.systemId || row.systemId === args.systemId) && (!args.sessionId || row.sessionId === args.sessionId) && (!args.runId || row.runId === args.runId) && (!args.status || row.status === args.status) && (!args.type || row.type === args.type));
  }
});
export const patchMemoryEntry = mutation({
  args: { memoryEntryId: v.id("memory_entries"), status: v.optional(v.string()), confidence: v.optional(v.string()), updatedAt: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.memoryEntryId);
    if (!row) return;
    await ctx.db.patch(args.memoryEntryId, { status: args.status ?? row.status, confidence: args.confidence ?? row.confidence, updatedAt: args.updatedAt ?? row.updatedAt });
  }
});

export const addBuilderStrategy = mutation({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), scope: v.string(), name: v.string(), summary: v.string(), planningDirectivesJson: v.string(), batchingDirectivesJson: v.string(), reviewPosture: v.string(), confidence: v.string(), status: v.string(), createdAt: v.string(), updatedAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("builder_strategies", args); return ctx.db.get(id); }
});
export const listBuilderStrategies = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), status: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("builder_strategies").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    return rows.filter((row) => (!args.systemId || row.systemId === args.systemId) && (!args.status || row.status === args.status));
  }
});

export const addPatternArtifact = mutation({
  args: { workspaceId: v.id("workspaces"), systemId: v.id("systems"), runId: v.optional(v.id("agent_runs")), scope: v.string(), title: v.string(), summary: v.string(), intendedUse: v.string(), inputContractSummary: v.string(), outputContractSummary: v.string(), riskNotes: v.string(), tagsJson: v.string(), provenanceJson: v.string(), status: v.string(), createdAt: v.string(), updatedAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("pattern_artifacts", args); return ctx.db.get(id); }
});
export const listPatternArtifacts = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), status: v.optional(v.string()), tag: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("pattern_artifacts").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    return rows.filter((row) => (!args.systemId || row.systemId === args.systemId) && (!args.status || row.status === args.status) && (!args.tag || JSON.parse(row.tagsJson).includes(args.tag)));
  }
});

export const addReusableSubsystemPattern = mutation({
  args: { patternArtifactId: v.id("pattern_artifacts"), workspaceId: v.id("workspaces"), systemId: v.id("systems"), subsystemId: v.string(), subsystemSummary: v.string(), tagsJson: v.string(), createdAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("reusable_subsystem_patterns", args); return ctx.db.get(id); }
});
export const listReusableSubsystemPatterns = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), subsystemId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("reusable_subsystem_patterns").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    return rows.filter((row) => (!args.systemId || row.systemId === args.systemId) && (!args.subsystemId || row.subsystemId === args.subsystemId));
  }
});

export const addDecisionRecord = mutation({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), runId: v.optional(v.id("agent_runs")), category: v.string(), title: v.string(), decision: v.string(), rationale: v.string(), state: v.string(), confidence: v.string(), staleAfter: v.optional(v.string()), createdAt: v.string(), updatedAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("decision_records", args); return ctx.db.get(id); }
});
export const listDecisionRecords = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.optional(v.id("systems")), runId: v.optional(v.id("agent_runs")) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("decision_records").withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId)).collect();
    return rows.filter((row) => (!args.systemId || row.systemId === args.systemId) && (!args.runId || row.runId === args.runId));
  }
});

export const addSessionContinuationRef = mutation({
  args: { workspaceId: v.id("workspaces"), systemId: v.id("systems"), fromRunId: v.id("agent_runs"), toRunId: v.id("agent_runs"), attachedMemoryEntryIdsJson: v.string(), attachedPatternIdsJson: v.string(), attachedDecisionIdsJson: v.string(), strategyId: v.optional(v.id("builder_strategies")), summary: v.string(), createdAt: v.string() },
  handler: async (ctx, args) => { const id = await ctx.db.insert("session_continuation_refs", args); return ctx.db.get(id); }
});
export const listSessionContinuationRefs = query({
  args: { workspaceId: v.id("workspaces"), systemId: v.id("systems"), runId: v.optional(v.id("agent_runs")) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("session_continuation_refs").withIndex("by_system", (q) => q.eq("systemId", args.systemId)).collect();
    return rows.filter((row) => row.workspaceId === args.workspaceId && (!args.runId || row.toRunId === args.runId));
  }
});
