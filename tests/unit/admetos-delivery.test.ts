import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusTokenCache, admetosBusConfig, publishVerdict } from "@/lib/admetos/bus";
import { mockOutboxStore } from "@/lib/admetos/events";
import { OUTBOX_BASE_DELAY_MS, OUTBOX_LEASE_MS, OUTBOX_MAX_ATTEMPTS, OUTBOX_MAX_DELAY_MS, drainOutbox, retryDelay } from "@/lib/admetos/outbox";
import { store } from "@/lib/convex/store";
import { createMockRepositories } from "@/lib/repositories/mock";
import {
  DEFAULT_DELIVERY_POLICY,
  DELIVERY_RULES,
  checkDelivery,
  publishVerdict as platformVerdict,
  retryDelayMs,
  type FakePlatform,
  type PublisherUnderTest
} from "../support/admetos-conformance/index.js";

// Admetos ADR 0060: Pipes's outbox, checked by the conformance kit's delivery rules. The publisher
// is the real path: a system is created through the repositories, which write the change and its
// outbox row together; the first attempt and every recovery are drainOutbox over the store, as the
// request (`drainSoon`) and the cron run it; dead letters are the store's own list and redrive, the
// rules convex/admetosOutbox.ts runs too. Only the clock and `fetch` are stood in for.

const BUS_ENV = { ADMETOS_EVENTS_URL: "https://events.test", ADMETOS_ISSUER: "https://accounts.test", ADMETOS_CLIENT_ID: "pipes-web", ADMETOS_CLIENT_SECRET: "client-secret-placeholder" };
const ORG = "org_abcdefgh12";
const START = Date.UTC(2026, 11, 8, 12);
const cfg = admetosBusConfig(BUS_ENV)!;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  for (const [key, value] of Object.entries(BUS_ENV)) vi.stubEnv(key, value);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function pipesPublisher(): PublisherUnderTest {
  // Each scenario starts on the seeded store, with the workspace mirroring an org.
  fs.rmSync(process.env.PIPES_MOCK_DB_FILE!, { force: true });
  const db = store.readDb();
  db.workspaces.find((w) => w.id === "wks_1")!.admetosOrgId = ORG;
  store.writeDb(db);
  const cache = new BusTokenCache();
  const drain = (platform: FakePlatform) => drainOutbox(mockOutboxStore(), cfg, { fetch: platform.fetch, now: Date.now, cache });
  return {
    async change(platform) {
      vi.setSystemTime(START);
      await createMockRepositories().systems.create({ workspaceId: "wks_1", userId: "usr_1", name: "Support triage", description: "" });
      // The first attempt, as `drainSoon` runs it after the response.
      await drain(platform);
    },
    async recover(platform, now) {
      vi.setSystemTime(now);
      await drain(platform);
    },
    deadLetters: () => mockOutboxStore().deadLetters(),
    async redrive(eventId, now) {
      await mockOutboxStore().redrive(eventId, now);
    }
  };
}

describe("Pipes's outbox (Admetos ADR 0060)", () => {
  it("passes every delivery rule of the conformance kit", async () => {
    const results = await checkDelivery({ app: "pipes", issuer: BUS_ENV.ADMETOS_ISSUER, eventsUrl: BUS_ENV.ADMETOS_EVENTS_URL, fresh: pipesPublisher, now: START });
    expect(results.map((r) => r.id)).toEqual([...DELIVERY_RULES]);
    expect(results.filter((r) => !r.ok)).toEqual([]);
  });

  it("lists a dead letter without the event's data and puts it back once", async () => {
    pipesPublisher();
    await createMockRepositories().systems.create({ workspaceId: "wks_1", userId: "usr_1", name: "Private name", description: "" });
    const refuse = (async (url: string) =>
      String(url).endsWith("/oauth2/token") ? Response.json({ access_token: "machine", expires_in: 300 }) : Response.json({ code: "cycle", detail: "Private name" }, { status: 422 })) as typeof fetch;
    await drainOutbox(mockOutboxStore(), cfg, { fetch: refuse, now: Date.now, cache: new BusTokenCache() });
    const letters = await mockOutboxStore().deadLetters();
    expect(letters).toEqual([expect.objectContaining({ orgid: ORG, attempts: 1, error: "bus HTTP 422 cycle", failedAt: START })]);
    expect(JSON.stringify(letters)).not.toContain("Private name");
    expect(await mockOutboxStore().redrive(letters[0]!.eventId, START + 1)).toBe(true);
    expect(await mockOutboxStore().redrive(letters[0]!.eventId, START + 2)).toBe(false);
    expect(store.readDb().admetosOutbox[0]).toMatchObject({ status: "pending", attempts: 0, nextAttemptAt: START + 1, redrivenAt: START + 1 });
    expect(await mockOutboxStore().deadLetters()).toEqual([]);
  });
});

describe("the delivery contract", () => {
  it("has the platform's policy", () => {
    expect({ maxAttempts: OUTBOX_MAX_ATTEMPTS, baseDelayMs: OUTBOX_BASE_DELAY_MS, maxDelayMs: OUTBOX_MAX_DELAY_MS, leaseMs: OUTBOX_LEASE_MS }).toEqual({
      maxAttempts: DEFAULT_DELIVERY_POLICY.maxAttempts,
      baseDelayMs: DEFAULT_DELIVERY_POLICY.baseDelayMs,
      maxDelayMs: DEFAULT_DELIVERY_POLICY.maxDelayMs,
      leaseMs: DEFAULT_DELIVERY_POLICY.leaseMs
    });
    for (let n = 1; n <= 12; n++) expect(retryDelay(n)).toBe(retryDelayMs(n));
  });

  it("reads every bus answer as the platform does", () => {
    const bodies = [undefined, {}, { code: "unlinked_budget" }, { code: "cycle" }];
    for (const status of [null, 200, 202, 299, 400, 401, 403, 404, 408, 409, 422, 425, 429, 500, 502, 503]) {
      for (const body of bodies) expect(publishVerdict(status, body)).toBe(platformVerdict(status, body));
    }
  });
});
