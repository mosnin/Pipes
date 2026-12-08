// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import * as admetosFunctions from "../../convex/admetos";
import * as appFunctions from "../../convex/app";
import * as documentFunctions from "../../convex/documents";
import { seal } from "@/lib/admetos/cookies";
import { openSessionUser, sealSessionUser, sessionSecretFrom } from "@/lib/auth/sessionCookie";
import { getConvexHttpClient } from "@/lib/convex/httpClient";
import { isServerCall, secretsMatch, serverSecretFrom } from "@/lib/convex/serverSecret";

const SECRET = "s".repeat(40);
const WRONG = "w".repeat(40);

/** A registered Convex function: the handler the server runs, and its argument validator. */
type Fn = { isPublic?: boolean; exportArgs: () => string; _handler: (ctx: unknown, args: Record<string, unknown>) => Promise<unknown> };
const functions = Object.entries({ ...appFunctions, ...admetosFunctions, ...documentFunctions } as Record<string, unknown>).filter(
  (entry): entry is [string, Fn] => typeof entry[1] === "function" && (entry[1] as unknown as Fn).isPublic === true
);

/** Convex's registered-function types hide `args` and `handler`, which these tests call directly. */
const app = appFunctions as unknown as Record<string, Fn>;

/** A ctx whose every database touch fails the test: a refused call must not reach it. */
const untouchable = new Proxy({}, { get: () => { throw new Error("database reached"); } });

function fakeMembershipCtx() {
  const patches: Array<[string, Record<string, unknown>]> = [];
  const db = {
    query: () => ({ withIndex: () => ({ first: async () => ({ _id: "mem_1", role: "Viewer" }) }) }),
    patch: async (id: string, value: Record<string, unknown>) => {
      patches.push([id, value]);
    }
  };
  return { ctx: { db }, patches };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Convex answers only the Next.js server", () => {
  it("every public function requires the server key argument", () => {
    expect(functions.length).toBeGreaterThan(90);
    for (const [name, fn] of functions) expect(JSON.parse(fn.exportArgs()).value, name).toHaveProperty("serverKey");
  });

  it("refuses calls without the secret or with a wrong one, before touching data", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    for (const [name, fn] of functions) {
      await expect(fn._handler(untouchable, {}), name).rejects.toThrow("forbidden");
      await expect(fn._handler(untouchable, { serverKey: WRONG }), name).rejects.toThrow("forbidden");
      await expect(fn._handler(untouchable, { serverKey: SECRET.slice(0, -1) }), name).rejects.toThrow("forbidden");
    }
  });

  it("fails closed when Convex has no key configured", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", "");
    vi.stubEnv("PIPES_CONVEX_SECRET", "");
    vi.stubEnv("ADMETOS_CONVEX_SECRET", "");
    await expect(app.updateMemberRole._handler(untouchable, { serverKey: "", workspaceId: "w", userId: "u", role: "Owner" })).rejects.toThrow("forbidden");
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", "short");
    await expect(app.updateMemberRole._handler(untouchable, { serverKey: "short", workspaceId: "w", userId: "u", role: "Owner" })).rejects.toThrow("forbidden");
  });

  it("accepts the right secret and never hands it to the handler", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", SECRET);
    const { ctx, patches } = fakeMembershipCtx();
    await app.updateMemberRole._handler(ctx, { serverKey: SECRET, workspaceId: "w", userId: "u", role: "Owner" });
    expect(patches).toHaveLength(1);
    expect(patches[0][1]).toMatchObject({ role: "Owner" });
    expect(JSON.stringify(patches)).not.toContain(SECRET);
  });

  it("keeps PIPES_CONVEX_SECRET and ADMETOS_CONVEX_SECRET working as aliases", async () => {
    vi.stubEnv("PIPES_CONVEX_SERVER_KEY", "");
    vi.stubEnv("PIPES_CONVEX_SECRET", SECRET);
    const first = fakeMembershipCtx();
    await app.updateMemberRole._handler(first.ctx, { serverKey: SECRET, workspaceId: "w", userId: "u", role: "Admin" });
    expect(first.patches).toHaveLength(1);
    vi.stubEnv("PIPES_CONVEX_SECRET", "");
    vi.stubEnv("ADMETOS_CONVEX_SECRET", SECRET);
    const { ctx, patches } = fakeMembershipCtx();
    await app.updateMemberRole._handler(ctx, { serverKey: SECRET, workspaceId: "w", userId: "u", role: "Admin" });
    expect(patches).toHaveLength(1);
  });

  it("compares secrets exactly", () => {
    expect(secretsMatch(SECRET, SECRET)).toBe(true);
    expect(secretsMatch(SECRET, `${SECRET}x`)).toBe(false);
    expect(secretsMatch("", SECRET)).toBe(false);
    expect(isServerCall(SECRET, {})).toBe(false);
    expect(isServerCall(undefined, { PIPES_CONVEX_SECRET: SECRET })).toBe(false);
    expect(serverSecretFrom({ PIPES_CONVEX_SECRET: SECRET, ADMETOS_CONVEX_SECRET: WRONG })).toBe(SECRET);
    expect(serverSecretFrom({ PIPES_CONVEX_SERVER_KEY: SECRET, PIPES_CONVEX_SECRET: WRONG })).toBe(SECRET);
  });

  it("the server client refuses to run without the key", () => {
    expect(() => getConvexHttpClient({ CONVEX_URL: "https://convex.test" })).toThrow(/PIPES_CONVEX_SERVER_KEY/);
    expect(getConvexHttpClient({ CONVEX_URL: "https://convex.test", PIPES_CONVEX_SERVER_KEY: SECRET })).toHaveProperty("mutation");
    expect(getConvexHttpClient({ CONVEX_URL: "https://convex.test", PIPES_CONVEX_SECRET: SECRET })).toHaveProperty("mutation");
  });
});

describe("Auth0 session cookie", () => {
  const user = { externalId: "auth0|abc", email: "person@example.test", emailVerified: true, name: "Person" };

  it("opens a cookie it sealed", async () => {
    expect(await openSessionUser(await sealSessionUser(user, SECRET), SECRET)).toEqual(user);
  });

  it("reads a cookie sealed before email_verified was recorded as unverified", async () => {
    const before = await seal("user", { externalId: user.externalId, email: user.email, name: user.name }, SECRET, 60);
    expect(await openSessionUser(before, SECRET)).toEqual({ ...user, emailVerified: false });
  });

  it("refuses the old unsigned base64 JSON cookie, i.e. a forged one", async () => {
    const forged = Buffer.from(JSON.stringify({ ...user, externalId: "auth0|victim" })).toString("base64url");
    expect(await openSessionUser(forged, SECRET)).toBeNull();
  });

  it("refuses tampered, foreign, expired and wrong-kind cookies, and reads nothing without a secret", async () => {
    const sealed = await sealSessionUser(user, SECRET);
    const [iv, body] = sealed.split(".");
    const flipped = `${iv}.${body.slice(0, -2)}${body.at(-2) === "A" ? "B" : "A"}${body.slice(-1)}`;
    expect(await openSessionUser(flipped, SECRET)).toBeNull();
    expect(await openSessionUser(await sealSessionUser(user, WRONG), SECRET)).toBeNull();
    expect(await openSessionUser(await sealSessionUser(user, SECRET, Date.now() - 8 * 24 * 3600 * 1000), SECRET)).toBeNull();
    expect(await openSessionUser(await seal("session", { sessionId: "x" }, SECRET, 60), SECRET)).toBeNull();
    expect(await openSessionUser(sealed, null)).toBeNull();
    expect(sessionSecretFrom({ PIPES_SESSION_SECRET: "short" })).toBeNull();
  });
});
