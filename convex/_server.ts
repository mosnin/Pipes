// @ts-nocheck
import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { isServerCall } from "../src/lib/convex/serverSecret";

// Every public function in this deployment is for the Next.js server only. These
// wrappers add a required `secret` argument, check it against PIPES_CONVEX_SECRET
// (or its alias ADMETOS_CONVEX_SECRET) before the handler runs, and strip it so
// handlers never see or store it.

export function requireServerSecret(secret: unknown) {
  if (!isServerCall(secret, process.env)) throw new Error("forbidden");
}

function guarded(handler) {
  return async (ctx, { secret, ...args }) => {
    requireServerSecret(secret);
    return handler(ctx, args);
  };
}

export function serverMutation({ args = {}, handler }) {
  return mutation({ args: { ...args, secret: v.string() }, handler: guarded(handler) });
}

export function serverQuery({ args = {}, handler }) {
  return query({ args: { ...args, secret: v.string() }, handler: guarded(handler) });
}
