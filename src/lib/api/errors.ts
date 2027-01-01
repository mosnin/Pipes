import { ProtocolError } from "@/lib/protocol/errors";
import { RequestIssue } from "@/domain/request-issue";
import { ZodError } from "zod";
import { NextResponse } from "next/server";
import { AccessDenied } from "@/domain/permissions";

/**
 * An error that knows its HTTP status. Thrown where a request cannot go on
 * (not signed in, blocked by the workspace's security policy) and turned
 * into a response by `apiError`, whatever route it happens in.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/** Unclassified errors can include stack traces, provider bodies, URLs or user input.
 * Disclose application-authored messages only. Never serialize a cause or validation payload.
 */
export function publicFailure(error: unknown, fallback?: number) {
  if (error instanceof ProtocolError && error.status < 500) {
    // Older writes use 400 for an unavailable target. Reads opt into 404.
    const status = error.code === "NOT_FOUND" ? fallback ?? 400 : error.status;
    return { status, code: error.code.toLowerCase(), message: error.message };
  }
  if (error instanceof RequestIssue) {
    const status = error.status ?? fallback ?? 400;
    return { status, code: status === 403 ? "forbidden" : status === 404 ? "not_found" : status === 409 ? "conflict" :
      status >= 500 ? "unavailable" : "bad_request", message: error.message.slice(0, 500) };
  }
  if (error instanceof ZodError) return { status: 400, code: "bad_request", message: "Check the required fields and their formats." };
  if (error instanceof SyntaxError) return { status: 400, code: "invalid_json", message: "Send a valid JSON request." };
  if (fallback === 404) return { status: 404, code: "not_found", message: "That record is unavailable." };
  if (fallback === 403) return { status: 403, code: "forbidden", message: "You do not have access to this resource." };
  return { status: 500, code: "service_error", message: "The request could not be completed. Check the current state before retrying." };
}

export function apiError(error: unknown, fallback?: number) {
  if (error instanceof HttpError) return NextResponse.json({ ok: false, error: error.message, code: error.code, ...error.extra }, { status: error.status });
  if (error instanceof AccessDenied) return NextResponse.json({ ok: false, error: error.message, code: error.code, permission: error.permission }, { status: 403 });
  const { status, code, message } = publicFailure(error, fallback);
  return NextResponse.json({ ok: false, error: message, code }, { status });
}

/** Set by src/proxy.ts on every /api request, so server code can tell an API call from a page render. */
export const API_SURFACE_HEADER = "x-pipes-surface";
