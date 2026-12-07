import { ConvexHttpClient } from "convex/browser";
import { serverSecretFrom } from "@/lib/convex/serverSecret";

/**
 * Server-only Convex client. Every call carries PIPES_CONVEX_SECRET, which each
 * public Convex function requires (`convex/_server.ts`); without it Convex
 * refuses the call, so this refuses to build a client at all.
 */
export type ServerConvexClient = {
  query(fn: unknown, args?: Record<string, unknown>): Promise<any>;
  mutation(fn: unknown, args?: Record<string, unknown>): Promise<any>;
};

type EnvSource = Record<string, string | undefined>;

export function getConvexHttpClient(source: EnvSource = process.env): ServerConvexClient {
  const url = source.CONVEX_URL;
  if (!url) throw new Error("Convex URL is required in real integration mode.");
  const secret = serverSecretFrom(source);
  if (!secret) throw new Error("PIPES_CONVEX_SECRET (32+ characters) is required in real integration mode.");
  const client = new ConvexHttpClient(url);
  return {
    query: (fn, args = {}) => client.query(fn as never, { ...args, secret } as never),
    mutation: (fn, args = {}) => client.mutation(fn as never, { ...args, secret } as never)
  };
}
