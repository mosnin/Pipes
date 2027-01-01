/**
 * Publishing to the Admetos event bus: a client-credentials machine token per org installation,
 * a CloudEvents POST, and a short memory of refusals. Every network call goes through an injected
 * fetch, so the whole path runs offline in a test. `./events.ts` decides whether to publish at all.
 *
 * Inert unless ADMETOS_EVENTS_URL, ADMETOS_ISSUER, ADMETOS_CLIENT_ID and ADMETOS_CLIENT_SECRET are
 * all set, and then only for workspaces that mirror an Admetos org.
 */
import { EVENTS_AUDIENCE, type AdmetosEnvelope } from "./events-contract";
import { childTraceparent, TRACEPARENT_HEADER, traceIdOf, traceparentFor } from "./trace";

export type AdmetosBusConfig = { eventsUrl: string; issuer: string; clientId: string; clientSecret: string };

type EnvSource = Record<string, string | undefined>;

const trimSlash = (s: string) => s.replace(/\/+$/, "");

/** https, or http on this machine (a local bus in development). */
export function acceptableUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.username || u.password || /[\\\s?#]/.test(raw)) return false;
    if (u.protocol === "https:") return true;
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

/** Null (inert) unless every variable is set and the URLs are usable. */
export function admetosBusConfig(source: EnvSource = process.env): AdmetosBusConfig | null {
  const eventsUrl = source.ADMETOS_EVENTS_URL?.trim();
  const issuer = source.ADMETOS_ISSUER?.trim();
  const clientId = source.ADMETOS_CLIENT_ID?.trim();
  const clientSecret = source.ADMETOS_CLIENT_SECRET;
  if (!eventsUrl || !issuer || !clientId || !clientSecret) return null;
  if (!acceptableUrl(eventsUrl) || !acceptableUrl(issuer)) return null;
  if ((source.NODE_ENV === "production" || source.VERCEL_ENV === "production") &&
    (!issuer.startsWith("https://") || !eventsUrl.startsWith("https://"))) return null;
  return { eventsUrl: trimSlash(eventsUrl), issuer: trimSlash(issuer), clientId, clientSecret };
}

// ── Machine token + publish ──────────────────────────────────────────────

export type PublishOutcome =
  | { kind: "published" }
  /** Permanent: log it and stop. Never retried. */
  | { kind: "dropped"; reason: string }
  /** Transient: worth another attempt later. */
  | { kind: "retry"; reason: string };

type CachedToken = { token: string; expiresAt: number };

/** Refresh this long before a token expires, so one never dies mid-request. */
export const TOKEN_REFRESH_MARGIN_MS = 30_000;
/** How long an installation refusal is remembered before asking again. */
export const REFUSAL_TTL_MS = 5 * 60_000;
const TIMEOUT_MS = 10_000;

/**
 * Per-org machine tokens, kept until 30s before expiry, plus recent
 * installation refusals so a burst of events from an uninstalled org costs
 * the token endpoint one request, not one per event. In-memory: it lives as
 * long as the isolate does, which is all a cache needs to promise.
 */
export class BusTokenCache {
  private tokens = new Map<string, CachedToken>();
  private refused = new Map<string, number>();

  get(key: string, now: number): string | null {
    const hit = this.tokens.get(key);
    if (!hit) return null;
    if (now >= hit.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
      this.tokens.delete(key);
      return null;
    }
    return hit.token;
  }
  set(key: string, token: string, expiresAt: number): void {
    this.tokens.set(key, { token, expiresAt });
  }
  evict(key: string): void {
    this.tokens.delete(key);
  }
  refuse(key: string, now: number): void {
    this.refused.set(key, now + REFUSAL_TTL_MS);
  }
  isRefused(key: string, now: number): boolean {
    const until = this.refused.get(key);
    if (until === undefined) return false;
    if (now >= until) {
      this.refused.delete(key);
      return false;
    }
    return true;
  }
}

export type PublishDeps = {
  fetch: typeof fetch;
  now: () => number;
  cache: BusTokenCache;
};

/**
 * Every call to Admetos: a deadline, a traceparent (a new span of `trace`, or of a new trace), and one log line
 * naming the call, its trace and its answer, so a failure here can be found on the Admetos side.
 */
export async function timedFetch(doFetch: typeof fetch, url: string, init: RequestInit, trace?: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const traceparent = childTraceparent(trace);
  const headers = new Headers(init.headers);
  headers.set(TRACEPARENT_HEADER, traceparent);
  const line = `[admetos] ${init.method ?? "GET"} ${new URL(url).pathname} trace=${traceIdOf(traceparent)}`;
  try {
    const res = await doFetch(url, { ...init, headers, signal: controller.signal });
    console.log(`${line} -> ${res.status}`);
    return res;
  } catch (err) {
    console.log(`${line} -> failed`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** RFC 6749 2.3.1: form-encode each part before Basic encoding. */
export function basicAuth(clientId: string, clientSecret: string): string {
  const enc = (v: string) => encodeURIComponent(v).replace(/%20/g, "+");
  return `Basic ${btoa(`${enc(clientId)}:${enc(clientSecret)}`)}`;
}

function transient(status: number): boolean {
  return status === 429 || status >= 500;
}

export type TokenResult = { ok: true; token: string } | { ok: false; outcome: PublishOutcome };

/** Cache key for one org's bus token with one scope. */
export function busTokenKey(cfg: AdmetosBusConfig, orgId: string, scope: string): string {
  return `${cfg.issuer}|${cfg.clientId}|${orgId}|${scope}`;
}

/**
 * A machine token for the bus in one org, with one scope: `events:publish`
 * to publish, `events:subscribe` to manage webhook subscriptions, `events:read`
 * to read the Graph (ADR 0067).
 */
export async function machineToken(
  cfg: AdmetosBusConfig,
  orgId: string,
  deps: PublishDeps,
  scope: "events:publish" | "events:subscribe" | "events:read" = "events:publish",
  trace?: string
): Promise<TokenResult> {
  const key = busTokenKey(cfg, orgId, scope);
  const now = deps.now();
  if (deps.cache.isRefused(key, now)) {
    return {
      ok: false,
      outcome: { kind: "dropped", reason: "installation refused (cached)" }
    };
  }
  const cached = deps.cache.get(key, now);
  if (cached) return { ok: true, token: cached };

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    org: orgId,
    resource: EVENTS_AUDIENCE,
    scope
  });
  let res: Response;
  try {
    res = await timedFetch(deps.fetch, `${cfg.issuer}/oauth2/token`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
        authorization: basicAuth(cfg.clientId, cfg.clientSecret)
      },
      body: body.toString()
    }, trace);
  } catch (err) {
    return {
      ok: false,
      outcome: {
        kind: "retry",
        reason: `token endpoint unreachable: ${err instanceof Error ? err.message : String(err)}`
      }
    };
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && typeof json.access_token === "string" && json.access_token) {
    const ttl = typeof json.expires_in === "number" && json.expires_in > 0 ? json.expires_in * 1000 : 5 * 60_000;
    deps.cache.set(key, json.access_token, deps.now() + ttl);
    return { ok: true, token: json.access_token };
  }
  if (transient(res.status)) {
    return {
      ok: false,
      outcome: { kind: "retry", reason: `token endpoint HTTP ${res.status}` }
    };
  }
  // invalid_grant (no installation), invalid_client, invalid_scope,
  // invalid_target, unauthorized_client: an answer, not an outage. Remember
  // it briefly and drop the event; asking again now would get the same no.
  deps.cache.refuse(key, deps.now());
  const code = typeof json.error === "string" ? json.error : `http_${res.status}`;
  return {
    ok: false,
    outcome: { kind: "dropped", reason: `installation refused: ${code}` }
  };
}

/**
 * One attempt. The caller owns retry scheduling (src/lib/admetos/outbox.ts). Every attempt at one event runs in one
 * trace, the one stored with it in the outbox (by default derived from its id), and the bus carries it on to
 * subscribers, so the token mint, the publish and a dead-letter line share an id.
 */
export async function publishToBus(envelope: AdmetosEnvelope, cfg: AdmetosBusConfig, deps: PublishDeps, traceparent?: string): Promise<PublishOutcome> {
  const trace = traceparent ?? (await traceparentFor(envelope.id));
  const tok = await machineToken(cfg, envelope.orgid, deps, "events:publish", trace);
  if (!tok.ok) return tok.outcome;

  let res: Response;
  try {
    res = await timedFetch(deps.fetch, `${cfg.eventsUrl}/v1/events`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${tok.token}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ events: [envelope] })
    }, trace);
  } catch (err) {
    return {
      kind: "retry",
      reason: `bus unreachable: ${err instanceof Error ? err.message : String(err)}`
    };
  }
  if (res.ok) return { kind: "published" };
  const body: unknown = await res.json().catch(() => undefined);
  // Expired or revoked under us: mint a fresh one next attempt.
  if (res.status === 401) deps.cache.evict(busTokenKey(cfg, envelope.orgid, "events:publish"));
  // The status and the bus's error code, never the body: it can echo the event.
  const code = body && typeof body === "object" && typeof (body as { code?: unknown }).code === "string" ? ` ${(body as { code: string }).code.slice(0, 64)}` : "";
  const reason = `bus HTTP ${res.status}${code}`;
  const verdict = publishVerdict(res.status, body);
  return verdict === "published" ? { kind: "published" } : verdict === "retry" ? { kind: "retry", reason } : { kind: "dropped", reason };
}

/**
 * How the platform reads the bus's answer to `POST /v1/events` (`publishVerdict` in
 * `@admetos/contracts`, Admetos ADR 0060; `status` null for a network failure). 2xx is published;
 * 400, 403, 404, 422 and the 429 `unlinked_budget` are final; a timeout, 401, 408, 409, 425, any
 * other 429 and every 5xx are worth another attempt. tests/unit/admetos-delivery.test.ts holds this
 * copy to the vendored kit's.
 */
export function publishVerdict(status: number | null, body?: unknown): "published" | "retry" | "dead" {
  if (status === null) return "retry";
  if (status >= 200 && status < 300) return "published";
  const code = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
  if (status === 429) return code === "unlinked_budget" ? "dead" : "retry";
  if (status === 401 || status === 408 || status === 409 || status === 425 || status >= 500) return "retry";
  return "dead";
}
