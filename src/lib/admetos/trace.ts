/**
 * W3C trace context (traceparent) for what Pipes sends to Admetos: the token
 * endpoint, the event bus, subscription calls and discovery. One trace id then
 * follows a change from here through the bus to its subscribers, and a request
 * Admetos sent here (a delivery, back-channel logout) on to the calls Pipes
 * makes back. No vendor SDK: the header is the whole contract. Web Crypto only,
 * so it runs wherever Next does.
 */

export const TRACEPARENT_HEADER = "traceparent";

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));

/** The parts of a valid traceparent (version 00, non-zero ids), or null. Anything else is ignored, never echoed. */
export function parseTraceparent(value: string | null | undefined): { traceId: string; spanId: string; flags: string } | null {
  const m = TRACEPARENT.exec((value ?? "").trim().toLowerCase());
  if (!m || /^0+$/.test(m[1]!) || /^0+$/.test(m[2]!)) return null;
  return { traceId: m[1]!, spanId: m[2]!, flags: m[3]! };
}

/** The trace id a traceparent names, for log lines ("-" when it names none). */
export function traceIdOf(value: string | null | undefined): string {
  return parseTraceparent(value)?.traceId ?? "-";
}

/** A new span: a child of `parent` when it is valid, otherwise the root of a new trace. */
export function childTraceparent(parent?: string | null): string {
  const p = parseTraceparent(parent);
  return `00-${p?.traceId ?? random(16)}-${random(8)}-${p?.flags ?? "01"}`;
}

/** The root span of one event, from its (deterministic) id, so every retry of it lands in the same trace. */
export async function traceparentFor(eventId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(eventId)));
  const traceId = hex(digest.slice(0, 16));
  const spanId = hex(digest.slice(16, 24));
  return `00-${/^0+$/.test(traceId) ? `${traceId.slice(0, 31)}1` : traceId}-${/^0+$/.test(spanId) ? `${spanId.slice(0, 15)}1` : spanId}-01`;
}

/** `fetch` whose every call is a new span of `parent`'s trace. Unchanged when `parent` is not valid. */
export function fetchInTrace(parent: string | null | undefined, f: typeof fetch = fetch): typeof fetch {
  if (!parseTraceparent(parent)) return f;
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set(TRACEPARENT_HEADER, childTraceparent(parent));
    return f(input, { ...init, headers });
  };
}
