import { after } from "next/server";
import { appOrigin, ADMETOS_EVENTS_PATH } from "./config";
import { BusTokenCache, machineToken, timedFetch, type PublishDeps } from "./bus";
import { childTraceparent, traceIdOf } from "./trace";
import { CONSUMED_EVENT_TYPES, admetosConsumerConfig, sealSecret, secretAad, type AdmetosConsumerConfig } from "./inbound";
import { logAdmetos } from "./server";
import type { AdmetosStore } from "./store";

/**
 * Registering Pipes' webhook subscriptions with the Admetos event bus
 * (docs/admetos.md, "Leaving an org").
 *
 * The bus delivers only to subscriptions created through its API
 * (`POST /v1/subscriptions`, a machine token with `events:subscribe`), per org;
 * the manifest's `events.subscribes` declares them. So for each org a
 * workspace mirrors, Pipes creates one subscription per consumed type and
 * keeps the signing secret the bus returns once, sealed.
 *
 * `ensureSubscriptions` is idempotent: it keeps a subscription whose secret it
 * holds at the current endpoint, removes one it cannot verify (secret lost,
 * endpoint moved, a duplicate), creates what is missing and forgets rows the
 * bus no longer lists. Every Admetos sign-in runs it, after the response, for
 * an org that lacks a full set.
 */

const tokens = new BusTokenCache();

type EnvSource = Record<string, string | undefined>;

/** Where the bus delivers: the app's own origin. */
export function webhookEndpoint(source: EnvSource = process.env): string {
  return `${appOrigin(source)}${ADMETOS_EVENTS_PATH}`;
}

type Remote = { id: string; filter: string; endpoint: string; status?: string };
export type EnsureResult = { ok: false; reason: string } | { ok: true; kept: string[]; created: string[]; removed: string[] };

/** One subscriptions API call, as a span of `trace` (timedFetch: deadline, traceparent, log line). */
async function call(deps: PublishDeps, cfg: AdmetosConsumerConfig, token: string, trace: string, method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<Response> {
  return await timedFetch(
    deps.fetch,
    `${cfg.eventsUrl}${path}`,
    {
      method,
      redirect: "error",
      headers: { authorization: `Bearer ${token}`, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    },
    trace
  );
}

export async function ensureSubscriptions(
  orgId: string,
  opts: { cfg: AdmetosConsumerConfig; store: AdmetosStore; endpoint: string; deps?: PublishDeps }
): Promise<EnsureResult> {
  const { cfg, store, endpoint } = opts;
  const deps = opts.deps ?? { fetch, now: Date.now, cache: tokens };
  // One run, one trace: the token mint and every subscriptions call share its id, and so does a failure reason.
  const trace = childTraceparent();
  const failed = (reason: string): EnsureResult => ({ ok: false, reason: `${reason} (trace=${traceIdOf(trace)})` });
  const tok = await machineToken(cfg, orgId, deps, "events:subscribe", trace);
  if (!tok.ok) return failed(tok.outcome.kind === "published" ? "no token" : tok.outcome.reason);
  try {
    const listed = await call(deps, cfg, tok.token, trace, "GET", "/v1/subscriptions");
    if (!listed.ok) return failed(`list: HTTP ${listed.status}`);
    const remote = (((await listed.json().catch(() => ({}))) as { subscriptions?: Remote[] }).subscriptions ?? []).filter((s) => (CONSUMED_EVENT_TYPES as readonly string[]).includes(s.filter));
    const held = await store.subscriptions(orgId);
    const kept: string[] = [];
    const created: string[] = [];
    const removed: string[] = [];
    for (const filter of CONSUMED_EVENT_TYPES) {
      let have = false;
      for (const sub of remote.filter((s) => s.filter === filter)) {
        if (!have && held.some((h) => h.subscriptionId === sub.id) && sub.endpoint === endpoint && sub.status !== "disabled") {
          have = true;
          kept.push(sub.id);
          continue;
        }
        // A subscription whose secret Pipes does not hold delivers events it can only refuse.
        const del = await call(deps, cfg, tok.token, trace, "DELETE", `/v1/subscriptions/${encodeURIComponent(sub.id)}`);
        if (!del.ok && del.status !== 404) return failed(`delete ${filter}: HTTP ${del.status}`);
        removed.push(sub.id);
        await store.forgetSubscription(orgId, sub.id);
      }
      if (have) continue;
      const res = await call(deps, cfg, tok.token, trace, "POST", "/v1/subscriptions", { filter, endpoint });
      if (!res.ok) return failed(`create ${filter}: HTTP ${res.status}`);
      const made = (await res.json().catch(() => ({}))) as { id?: unknown; secret?: unknown };
      if (typeof made.id !== "string" || typeof made.secret !== "string" || !made.id || !made.secret) return failed(`create ${filter}: no id or secret`);
      const id = made.id.slice(0, 128);
      await store.saveSubscription({ orgId, subscriptionId: id, filter, endpoint, sealedSecret: await sealSecret(cfg.secretKey, made.secret, secretAad(orgId, id)) });
      created.push(id);
    }
    const live = new Set([...kept, ...created]);
    for (const h of held) {
      if (!live.has(h.subscriptionId) && !removed.includes(h.subscriptionId)) {
        await store.forgetSubscription(orgId, h.subscriptionId);
        removed.push(h.subscriptionId);
      }
    }
    return { ok: true, kept, created, removed };
  } catch (e) {
    return failed(`subscriptions: ${e instanceof Error ? e.name : "error"}`);
  }
}

/** After an Admetos sign-in: subscribe the org when it lacks a full set. Never throws, never delays the response. */
export function ensureSubscriptionsAfterSignIn(orgId: string, store: AdmetosStore, source: EnvSource = process.env): void {
  const cfg = admetosConsumerConfig(source);
  if (!cfg) return;
  const work = async () => {
    try {
      const held = await store.subscriptions(orgId);
      if (CONSUMED_EVENT_TYPES.every((t) => held.some((h) => h.filter === t))) return;
      const result = await ensureSubscriptions(orgId, { cfg, store, endpoint: webhookEndpoint(source) });
      if (!result.ok) logAdmetos("subscriptions", result.reason);
    } catch (error) {
      logAdmetos("subscriptions", error instanceof Error ? error.name : "error");
    }
  };
  try {
    after(work);
  } catch {
    void work();
  }
}
