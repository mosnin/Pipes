// @ts-nocheck
import { authorityFor } from "../src/lib/convex/authority";
/**
 * Every Pipes Convex function is reachable only by the Pipes server.
 *
 * Convex functions are public endpoints and the deployment URL is not a
 * secret, so each query and mutation requires a `serverKey` argument that
 * must equal PIPES_CONVEX_SERVER_KEY set on the Convex deployment
 * (`npx convex env set PIPES_CONVEX_SERVER_KEY ...`; the older names
 * PIPES_CONVEX_SECRET and ADMETOS_CONVEX_SECRET are read as aliases, see
 * src/lib/convex/serverSecret.ts). The Next.js server holds the same value
 * and adds it to every call. The key is checked before the handler runs and
 * stripped, so handlers never see or store it. Without a key of 32+
 * characters on the deployment, every call is refused: it fails closed.
 */
import { mutation as rawMutation, query as rawQuery } from "./_generated/server";
import { v } from "convex/values";
import { isServerCall } from "../src/lib/convex/serverSecret";

export function requireServerKey(serverKey: unknown) {
  if (!isServerCall(serverKey, process.env)) throw new Error("forbidden");
}

type Definition = { args?: Record<string, unknown>; handler: (ctx: any, args: any) => any };

function guarded(definition: Definition) {
  return async (ctx, { serverKey, ...args }) => {
    requireServerKey(serverKey);
    return definition.handler(ctx, args);
  };
}

export function query(definition: Definition) {
  return rawQuery({ args: { ...(definition.args ?? {}), serverKey: v.string() }, handler: guarded(definition) });
}

export function mutation(definition: Definition) {
  return rawMutation({ args: { ...(definition.args ?? {}), serverKey: v.string() }, handler: guarded(definition) });
}

export async function currentAuthority(ctx, workspaceId, level, userId?) {
  const w = ctx.db.normalizeId("workspaces", workspaceId);
  const workspace = w && await ctx.db.get(w);
  if (!workspace || workspace.admetosEndedAt != null) return null;
  const u = ctx.db.normalizeId("users", userId ?? workspace.ownerId);
  if (!u) return null;
  const member = await ctx.db.query("workspace_members").withIndex("by_workspace_user", (q) =>
    q.eq("workspaceId", w).eq("userId", u)).first();
  return authorityFor(workspace, member && { id: member._id, role: member.role, userId: u }, level, userId);
}
