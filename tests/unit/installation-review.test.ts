// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { configuration } from "@/lib/admin/configuration";
import { installationFacts } from "@/lib/admin/installation";
import { admetosSessionDeps } from "@/lib/admetos/server";
import { admetosBusConfig } from "@/lib/admetos/bus";
import { ADMETOS_EVENTS_PATH } from "@/lib/admetos/config";
import { CONSUMED_EVENT_TYPES, sealSecret, secretAad } from "@/lib/admetos/inbound";

const key = new Uint8Array(32).fill(13);
const fixture = {
  NODE_ENV: "production",
  NEXT_PUBLIC_APP_URL: "https://fabric.internal.example",
  PIPES_USE_MOCKS: "false",
  CONVEX_URL: "https://storage.internal.example",
  PIPES_CONVEX_SERVER_KEY: "S".repeat(40),
  ADMETOS_SESSION_SECRET: "Z".repeat(40),
  ADMETOS_CLIENT_ID: "private-client-fixture",
  ADMETOS_CLIENT_SECRET: "Y".repeat(40),
  ADMETOS_ISSUER: "https://issuer.internal.example",
  ADMETOS_EVENTS_URL: "https://events.internal.example",
  ADMETOS_WEBHOOK_SECRET_KEY: Buffer.from(key).toString("base64"),
  CRON_SECRET: "Q".repeat(32)
};

describe("operator deployment review", () => {
  it("distinguishes local toolkit settings from live organization approval",()=>{
    const inspect=(url?:string)=>configuration({...fixture,ADMETOS_CONNECTIONS_URL:url}).rows.find(row=>row.key==="toolkits");
    expect(inspect()?.status).toBe("off");
    expect(inspect("http://localhost:3210")?.status).toBe("incomplete");
    expect(inspect("https://links.example/v1")?.status).toBe("incomplete");
    const checked=inspect("https://links.example");
    expect(checked).toMatchObject({area:"feature",status:"configured"});
    expect(checked?.note).toContain("connections:read");
    expect(JSON.stringify(checked)).not.toContain("links.example");
  });
  it("keeps legacy sign-in and local fallback out of production readiness", () => {
    for (const source of [{}, { AUTH0_DOMAIN: "legacy.example" }, { ...fixture, PIPES_USE_MOCKS: "true" }, { ...fixture, ADMETOS_SESSION_SECRET: "short" }]) {
      expect(configuration(source)).toMatchObject({ accessConfigured: false, organizationConfigured: false, providerReadiness: { authConfigured: false } });
    }
    const report = configuration(fixture);
    expect(report).toMatchObject({ accessConfigured: true, organizationConfigured: true });
    expect(report.rows.find((item) => item.key === "graph")?.status).toBe("off");
    for (const value of Object.values(fixture).filter((s) => s.length > 10)) expect(JSON.stringify(report)).not.toContain(value);
    expect(configuration({ ...fixture, CRON_SECRET: "" })).toMatchObject({ accessConfigured: true, organizationConfigured: false });
    expect(configuration({ ...fixture, ADMETOS_SESSION_SECRET: fixture.PIPES_CONVEX_SERVER_KEY }).accessConfigured).toBe(false);
    expect(configuration({ ...fixture, ADMETOS_WEBHOOK_SECRET_KEY: "bad" }).organizationConfigured).toBe(false);
    expect(configuration({ ...fixture, ADMETOS_MCP_BASE_URL: "https://gateway.test/?query" }).organizationConfigured).toBe(false);
    expect(configuration({ ...fixture, CREEM_API_KEY: "some" }).providerReadiness.billingConfigured).toBe(false);
  });

  it("refuses ambiguous public addresses before any exchange", () => {
    for (const url of ["https://host.test/example", "https://invalid@host.test", "https://host.test/#", "http://host.test", "https://host.test/?a=1"]) {
      const source = { ...fixture, NEXT_PUBLIC_APP_URL: url };
      expect(admetosSessionDeps(source)).toMatchObject({ status: "unavailable", reason: "secure_origin_required" });
      expect(configuration(source).accessConfigured).toBe(false);
    }
    for (const url of ["https://invalid@host.test", "http://localhost:7000", "https://host.test/?a=1"]) {
      expect(admetosBusConfig({ ...fixture, ADMETOS_EVENTS_URL: url })).toBeNull();
    }
    expect(admetosBusConfig({ ...fixture, NODE_ENV: "development", ADMETOS_EVENTS_URL: "http://localhost:7000" })).not.toBeNull();
  });

  it("checks readable subscription coverage for this organization, endpoint and key only", async () => {
    const orgId = "org-private-fixture";
    const rows = await Promise.all(CONSUMED_EVENT_TYPES.map(async (filter, index) => {
      const subscriptionId = "subscription-" + index;
      return {
        filter, subscriptionId, orgId, createdAt: 1, endpoint: fixture.NEXT_PUBLIC_APP_URL + ADMETOS_EVENTS_PATH,
        sealedSecret: await sealSecret(key, "sensitive-value", secretAad(orgId, subscriptionId))
      };
    }));
    const subscriptions = vi.fn().mockResolvedValue(rows);
    const store = { orgOfWorkspace: vi.fn().mockResolvedValue(orgId), subscriptions };
    const documents = { eventsReady: vi.fn().mockResolvedValue(true) };
    const read = (source = fixture) => installationFacts("local-workspace-id", store, documents, source);
    const full = await read();
    expect(full).toEqual({
      organization: "linked", publisher: "configured", subscriptions: "complete",
      expected: CONSUMED_EVENT_TYPES.length, readable: CONSUMED_EVENT_TYPES.length
    });
    expect(store.orgOfWorkspace).toHaveBeenCalledWith("local-workspace-id");
    expect(subscriptions).toHaveBeenCalledWith(orgId);
    expect(JSON.stringify(full)).not.toMatch(/sensitive|org-private|internal|subscription-/);
    const rotated = await read({ ...fixture, ADMETOS_WEBHOOK_SECRET_KEY: Buffer.alloc(32).toString("base64") });
    expect(rotated).toMatchObject({ readable: 0, subscriptions: "incomplete" });
    const wrong = structuredClone(rows);
    wrong[0].endpoint += "/old";
    wrong[1].orgId = "someone-else";
    wrong[2].sealedSecret = rows[1].sealedSecret;
    wrong.push(rows[3]);
    subscriptions.mockResolvedValueOnce(wrong);
    expect(await read()).toMatchObject({ readable: rows.length - 4, subscriptions: "incomplete" });
    documents.eventsReady.mockRejectedValueOnce(new Error("private provider error"));
    subscriptions.mockRejectedValueOnce(new Error("private provider error"));
    expect(await read()).toMatchObject({ publisher: "unknown", subscriptions: "unknown", readable: 0 });
  });

  it("does not ask for subscriptions when running locally or without an organization", async () => {
    const store = { orgOfWorkspace: vi.fn().mockResolvedValue(null), subscriptions: vi.fn() };
    const docs = { eventsReady: vi.fn().mockResolvedValue(false) };
    expect(await installationFacts("w", store, docs, {})).toMatchObject({ organization: "local", publisher: "local" });
    expect(docs.eventsReady).not.toHaveBeenCalled();
    expect(await installationFacts("w", store, docs, fixture)).toMatchObject({ organization: "missing", publisher: "missing" });
    expect(store.subscriptions).not.toHaveBeenCalled();
  });
});
