import { NextResponse } from "next/server";

export { secondsToWindowEnd } from "@/lib/rate-window";

/**
 * The one refusal for rate (Admetos ADR 0062): 429, `Retry-After` in whole
 * seconds, never cached, and a JSON body naming `rate_limited` with the same
 * wait. A JSON-RPC request gets error code -32029 with the wait in `data`.
 */
export const RATE_LIMITED = "rate_limited";
export const RATE_LIMITED_RPC_CODE = -32029;
/** OAuth form posts are a few hundred bytes; nothing over this is read. */
export const OAUTH_BODY_CAP = 16 * 1024;
/** Failing credentials (bearers, grants) counted per bucket a minute; only failures are ever refused. */
export const CREDENTIAL_FAILURES = { limit: 60, windowSeconds: 60 } as const;

export function rateLimited(retryAfterSeconds: number, opts: { rpcId?: string | number | null; headers?: Record<string, string> } = {}) {
  const wait = Math.max(1, Math.ceil(retryAfterSeconds));
  const headers = { ...opts.headers, "Retry-After": String(wait), "Cache-Control": "no-store" };
  const body =
    opts.rpcId !== undefined
      ? { jsonrpc: "2.0", id: opts.rpcId, error: { code: RATE_LIMITED_RPC_CODE, message: "Too many requests", data: { error: RATE_LIMITED, retryAfter: wait } } }
      : { error: RATE_LIMITED, retryAfter: wait };
  return NextResponse.json(body, { status: 429, headers });
}

/** The caller's address as the platform forwards it; an IPv6 address counts by its /64. */
export function clientAddress(request: Request): string {
  const raw = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
  if (!raw) return "unknown";
  if (!raw.includes(":")) return raw;
  return `${raw.split(":").slice(0, 4).join(":")}::/64`;
}
