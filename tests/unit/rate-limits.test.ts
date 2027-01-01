import crypto from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createOAuthService } from "@/domain/oauth/service";
import { createSwitchService } from "@/domain/rails/switches";

// Admetos ADR 0062 at Pipes: every 429 carries Retry-After and the `rate_limited` body (JSON-RPC -32029 on
// /api/mcp), failing bearers count per address and failing grants per client, and only failures are ever
// refused: a valid credential is served whatever its address or client has spent.

// This checks a single fixed window. Running across a real minute boundary
// used to start the next window between the setup and the last assertion.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T12:00:15.000Z"));
});
afterEach(() => { vi.useRealTimers(); });

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const s256 = (v: string) => crypto.createHash("sha256").update(v).digest("base64url");

async function oauthClient() {
  const repos = createMockRepositories();
  const ctx = await repos.users.provision({ externalId: `mock|rl_${crypto.randomUUID()}`, email: `rl-${crypto.randomUUID()}@pipes.local`, name: "Rate Limits" });
  await repos.entitlements.upsertPlanState({ workspaceId: ctx.workspaceId, plan: "Builder", status: "active" });
  const oauth = createOAuthService(repos);
  const client = await oauth.register({ client_name: "Probe", redirect_uris: [REDIRECT] });
  const verifier = crypto.randomBytes(32).toString("base64url");
  const code = await oauth.issueCode({ clientId: client.clientId, redirectUri: REDIRECT, codeChallenge: s256(verifier), scope: "workflows:read", workspaceId: ctx.workspaceId, userId: ctx.userId });
  return { repos, ctx, client, code, verifier };
}

const grant = (fields: Record<string, string>) =>
  new Request("https://pipes.admetos.org/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.30" }, body: new URLSearchParams(fields).toString() });

const rpc = (token: string, ip: string, id: number | string = 1) =>
  new Request("https://pipes.admetos.org/api/mcp", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": ip }, body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/list" }) });

async function expectRefusal(res: Response, rpcShape: boolean) {
  expect(res.status).toBe(429);
  const wait = Number(res.headers.get("retry-after"));
  expect(Number.isInteger(wait) && wait >= 1 && wait <= 60).toBe(true);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const body = await res.json();
  if (rpcShape) expect(body.error).toMatchObject({ code: -32029, data: { error: "rate_limited", retryAfter: wait } });
  else expect(body).toEqual({ error: "rate_limited", retryAfter: wait });
}

describe("/api/oauth/token", () => {
  it("answers a client's failing grants past the limit with the wait, and still exchanges a valid code", async () => {
    const { client, code, verifier } = await oauthClient();
    const { POST } = await import("@/app/api/oauth/token/route");
    const bad = (i: number) => POST(grant({ grant_type: "authorization_code", code: `nope-${i}`, client_id: client.clientId, redirect_uri: REDIRECT, code_verifier: verifier }));
    for (let i = 0; i < 60; i++) expect((await bad(i)).status).toBe(400);
    await expectRefusal(await bad(60), false);
    const valid = await POST(grant({ grant_type: "authorization_code", code, client_id: client.clientId, redirect_uri: REDIRECT, code_verifier: verifier }));
    expect(valid.status).toBe(200);
    expect((await valid.json()).access_token).toEqual(expect.any(String));
  });

  it("reads no body over 16 KiB", async () => {
    const { POST } = await import("@/app/api/oauth/token/route");
    const res = await POST(new Request("https://pipes.admetos.org/api/oauth/token", { method: "POST", headers: { "content-length": String(16 * 1024 + 1) }, body: "a".repeat(16 * 1024 + 1) }));
    expect(res.status).toBe(413);
  });
});

describe("/api/mcp", () => {
  // Compiling the complete MCP tool graph on the first import is setup.
  // Keep that variable cost outside the clock for the 62-request exercise.
  beforeAll(async () => { await import("@/app/api/mcp/route"); });
  it("answers failing bearers from an address past the limit with a JSON-RPC refusal, and serves a valid token from it", async () => {
    const { client, code, verifier } = await oauthClient();
    const token = await (await (await import("@/app/api/oauth/token/route")).POST(grant({ grant_type: "authorization_code", code, client_id: client.clientId, redirect_uri: REDIRECT, code_verifier: verifier }))).json();
    const { POST } = await import("@/app/api/mcp/route");
    for (let i = 0; i < 60; i++) expect((await POST(rpc(`pat_wrong_${i}`, "198.51.100.31"))).status).toBe(401);
    await expectRefusal(await POST(rpc("pat_wrong_again", "198.51.100.31")), true);
    // One address shared by many callers (an office, a carrier NAT): the valid ones keep working.
    const okr = await POST(rpc(token.access_token, "198.51.100.31"));
    expect(okr.status).toBe(200);
  });

  it("answers a token over its own per-minute limit with Retry-After and the contract body", async () => {
    const { repos, ctx, client, code, verifier } = await oauthClient();
    await createSwitchService(repos).saveSettings(ctx.workspaceId, { tokenLimits: { perMinute: 1, writesPerMinute: 1, startsPerHour: 1 } });
    const token = await (await (await import("@/app/api/oauth/token/route")).POST(grant({ grant_type: "authorization_code", code, client_id: client.clientId, redirect_uri: REDIRECT, code_verifier: verifier }))).json();
    const { POST } = await import("@/app/api/mcp/route");
    const ok2 = await POST(rpc(token.access_token, "198.51.100.32"));
    expect(ok2.status).toBe(200);
    await expectRefusal(await POST(rpc(token.access_token, "198.51.100.32")), true);
  });
});
