import { afterEach, describe, expect, it, vi } from "vitest";
import { admetosConfig, requiresAdmetos } from "@/lib/admetos/config";
import { openFlow } from "@/lib/admetos/cookies";
import { startSignIn } from "@/lib/admetos/flow";
import { admetosSessionDeps } from "@/lib/admetos/server";

const issuer = "https://accounts.example.org";
const secret = "a".repeat(36);
const credentials = { ADMETOS_ISSUER: issuer, ADMETOS_CLIENT_ID: "pipes", ADMETOS_CLIENT_SECRET: secret, ADMETOS_SESSION_SECRET: secret, NEXT_PUBLIC_APP_URL: "https://fabric1.si" };

afterEach(() => vi.unstubAllEnvs());

describe("workspace identity", () => {
  it("requires an issuer on production and on partial rollouts", async () => {
    expect(requiresAdmetos({ NODE_ENV: "production" })).toBe(true);
    expect(requiresAdmetos({ ADMETOS_CLIENT_ID: "pipes" })).toBe(true);
    expect(requiresAdmetos({ NODE_ENV: "development" })).toBe(false);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("PIPES_USE_MOCKS", "true");
    vi.stubEnv("BETTER_AUTH_SECRET", secret);
    vi.stubEnv("ADMETOS_CLIENT_ID", "");
    expect((await import("@/lib/auth")).resolveAuthMode()).toBe("unconfigured");
  });

  it("refuses production fallback storage even with a valid issuer", () => {
    expect(admetosSessionDeps({ ...credentials, NODE_ENV: "production" })).toEqual({ status: "unavailable", reason: "durable_store_required" });
    const provider = { ...credentials, NODE_ENV: "production", PIPES_USE_MOCKS: "false", CONVEX_URL: "https://store.example.org", PIPES_CONVEX_SERVER_KEY: secret };
    expect(admetosSessionDeps(provider).status).toBe("ready");
    expect(admetosSessionDeps({ ...provider, NEXT_PUBLIC_APP_URL: "http://insecure.test" }).status).toBe("unavailable");
  });

  it("asks the issuer to pick an org and drops old object paths only when switching", async () => {
    const options = { config: admetosConfig(credentials)!, discovery: { issuer, authorization_endpoint: issuer + "/authorize", token_endpoint: issuer + "/token", jwks_uri: issuer + "/keys" }, secret, returnTo: "/systems/private" };
    for (const selectWorkspace of [true, false]) {
      const { url, flowCookie } = await startSignIn({ ...options, selectWorkspace });
      expect(new URL(url).searchParams.get("prompt")).toBe(selectWorkspace ? "select_account" : null);
      expect(new URL(url).searchParams.get("resource")).toBe("urn:admetos:app:pipes");
      expect((await openFlow(flowCookie, secret))?.returnTo).toBe(selectWorkspace ? "/dashboard" : "/systems/private");
    }
  });
});
