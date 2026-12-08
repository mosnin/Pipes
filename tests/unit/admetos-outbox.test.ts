import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BusTokenCache, admetosBusConfig } from "@/lib/admetos/bus";
import { mockOutboxStore } from "@/lib/admetos/events";
import {
  OUTBOX_LEASE_MS,
  OUTBOX_MAX_ATTEMPTS,
  OUTBOX_SENT_RETENTION_MS,
  drainOutbox,
  retryDelay,
  rowsOutboxStore,
  systemOutboxRow,
  type OutboxRow,
  type OutboxStore
} from "@/lib/admetos/outbox";
import { parseTraceparent } from "@/lib/admetos/trace";
import { store } from "@/lib/convex/store";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";

const BUS_ENV = { ADMETOS_EVENTS_URL: "https://events.test", ADMETOS_ISSUER: "https://accounts.test", ADMETOS_CLIENT_ID: "pipes-web", ADMETOS_CLIENT_SECRET: "client-secret-placeholder" };
const ORG = "org_abcdefgh12";
const cfg = admetosBusConfig(BUS_ENV)!;

/** A bus that answers each publish with the next status (202 when none are left) and records what it was sent. */
function fakeBus(statuses: number[] = []) {
  const published: Array<{ id: string; type: string; subject: string; traceparent: string }> = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith("/oauth2/token")) return Response.json({ access_token: "machine", expires_in: 300 });
    // Yield, so two drains running at once genuinely interleave.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const event = JSON.parse(String(init?.body)).events[0];
    published.push({ id: event.id, type: event.type, subject: event.subject, traceparent: new Headers(init?.headers).get("traceparent")! });
    return new Response(null, { status: statuses.shift() ?? 202 });
  }) as typeof globalThis.fetch;
  return { fetch, published };
}

const outboxRows = () => store.readDb().admetosOutbox;

/** The seeded workspace, mirroring an Admetos org. */
function mirrorOrg() {
  const db = store.readDb();
  db.workspaces.find((w) => w.id === "wks_1")!.admetosOrgId = ORG;
  store.writeDb(db);
}

function memoryStore(initial: OutboxRow[]) {
  let rows = initial;
  return { outbox: rowsOutboxStore(() => rows, (next) => { rows = next; }), rows: () => rows };
}

beforeEach(() => {
  for (const [key, value] of Object.entries(BUS_ENV)) vi.stubEnv(key, value);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Admetos outbox: written with the change", () => {
  it("records a system's event in the same write as the system, and nothing when the workspace mirrors no org", async () => {
    const repos = createMockRepositories();
    await repos.systems.create({ workspaceId: "wks_1", userId: "usr_1", name: "Unmirrored", description: "" });
    expect(outboxRows()).toHaveLength(0);

    mirrorOrg();
    const id = await repos.systems.create({ workspaceId: "wks_1", userId: "usr_1", name: "Support triage", description: "secret detail" });
    await repos.systems.archive(id);
    const rows = outboxRows();
    expect(rows.map((r) => [r.envelope.type, r.status, r.attempts])).toEqual([
      ["com.admetos.pipes.system.created", "pending", 0],
      ["com.admetos.pipes.system.archived", "pending", 0]
    ]);
    expect(rows[0]!.envelope).toMatchObject({ id: rows[0]!.eventId, subject: `urn:admetos:pipes:system:${id}`, orgid: ORG, data: { object: { is: "document", title: "Support triage" } } });
    expect(JSON.stringify(rows)).not.toContain("secret detail");
  });

  it("writes nothing when the bus is not configured", async () => {
    vi.stubEnv("ADMETOS_EVENTS_URL", "");
    mirrorOrg();
    await createMockRepositories().systems.create({ workspaceId: "wks_1", userId: "usr_1", name: "Quiet", description: "" });
    expect(outboxRows()).toHaveLength(0);
  });
});

describe("Admetos outbox: recovery", () => {
  it("publishes an event whose process died after the commit, on the next drain, exactly once", async () => {
    mirrorOrg();
    const spy = vi.spyOn(globalThis, "fetch");
    // The repository commits the change and its event; the process dies before anything publishes.
    const id = await createMockRepositories().systems.create({ workspaceId: "wks_1", userId: "usr_1", name: "Survivor", description: "" });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    expect(outboxRows()[0]!.status).toBe("pending");

    // A fresh process (new token cache) drains on its schedule.
    const bus = fakeBus();
    expect(await drainOutbox(mockOutboxStore(), cfg, { fetch: bus.fetch, now: Date.now, cache: new BusTokenCache() })).toMatchObject({ claimed: 1, sent: 1 });
    expect(bus.published).toEqual([expect.objectContaining({ id: outboxRows()[0]!.eventId, subject: `urn:admetos:pipes:system:${id}` })]);
    expect(outboxRows()[0]).toMatchObject({ status: "sent", attempts: 1 });
    expect(await drainOutbox(mockOutboxStore(), cfg, { fetch: bus.fetch, now: Date.now, cache: new BusTokenCache() })).toMatchObject({ claimed: 0 });
    expect(bus.published).toHaveLength(1);
  });

  it("resends, as the same event in the same trace, a row whose drain died after publishing and before recording it", async () => {
    let now = 1_700_000_000_000;
    const row = await systemOutboxRow({ change: "system.created", system: { id: "sys_1", workspaceId: "wks_1", name: "S" }, orgId: ORG, at: now });
    const { outbox, rows } = memoryStore([row]);
    const crashing: OutboxStore = { ...outbox, settle: async () => { throw new Error("process died"); } };
    const bus = fakeBus();
    const deps = () => ({ fetch: bus.fetch, now: () => now, cache: new BusTokenCache() });

    await expect(drainOutbox(crashing, cfg, deps())).rejects.toThrow("process died");
    // Still leased: a drain inside the lease takes nothing.
    now += OUTBOX_LEASE_MS - 1;
    expect(await drainOutbox(outbox, cfg, deps())).toMatchObject({ claimed: 0 });
    now += 2;
    expect(await drainOutbox(outbox, cfg, deps())).toMatchObject({ claimed: 1, sent: 1 });

    expect(bus.published.map((p) => p.id)).toEqual([row.eventId, row.eventId]);
    const traces = bus.published.map((p) => parseTraceparent(p.traceparent)!);
    expect(traces.map((t) => t.traceId)).toEqual([parseTraceparent(row.traceparent)!.traceId, parseTraceparent(row.traceparent)!.traceId]);
    expect(traces[0]!.spanId).not.toBe(traces[1]!.spanId);
    expect(rows()[0]!.status).toBe("sent");
  });

  it("drains from a request after the response, through the services", async () => {
    mirrorOrg();
    const bus = fakeBus();
    vi.stubGlobal("fetch", bus.fetch);
    const repos = createMockRepositories();
    const owner = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
    await createBoundedServices(repos).systems.create(owner, { name: "Announced" });
    await vi.waitFor(() => expect(outboxRows()[0]?.status).toBe("sent"));
    expect(bus.published).toHaveLength(1);
  });
});

describe("Admetos outbox: claims", () => {
  it("sends each row once when two drains run at the same time", async () => {
    mirrorOrg();
    const repos = createMockRepositories();
    for (const name of ["A", "B", "C"]) await repos.systems.create({ workspaceId: "wks_1", userId: "usr_1", name, description: "" });
    const bus = fakeBus();
    const deps = { fetch: bus.fetch, now: Date.now, cache: new BusTokenCache() };
    const [first, second] = await Promise.all([drainOutbox(mockOutboxStore(), cfg, deps), drainOutbox(mockOutboxStore(), cfg, deps)]);
    expect(first.claimed + second.claimed).toBe(3);
    expect(bus.published).toHaveLength(3);
    expect(new Set(bus.published.map((p) => p.id)).size).toBe(3);
    expect(outboxRows().every((r) => r.status === "sent")).toBe(true);
  });

  it("does not let a drain whose lease lapsed settle a row another drain has claimed", async () => {
    const now = 1_700_000_000_000;
    const { outbox, rows } = memoryStore([await systemOutboxRow({ change: "system.created", system: { id: "sys_1", workspaceId: "wks_1", name: "S" }, orgId: ORG, at: now })]);
    const [slow] = await outbox.claim(now, 10);
    const [fresh] = await outbox.claim(now + OUTBOX_LEASE_MS, 10);
    expect(fresh!.claimId).not.toBe(slow!.claimId);
    expect(await outbox.settle(slow!.eventId, slow!.claimId, { status: "dead", attempts: 1, error: "late", at: 0 })).toBe(false);
    expect(await outbox.settle(fresh!.eventId, fresh!.claimId, { status: "sent", attempts: 1, at: now })).toBe(true);
    expect(await outbox.settle(fresh!.eventId, fresh!.claimId, { status: "dead", attempts: 2, error: "again", at: 0 })).toBe(false);
    expect(rows()[0]).toMatchObject({ status: "sent", attempts: 1 });
  });
});

describe("Admetos outbox: retries and dead letters", () => {
  it("backs off exponentially, then keeps a row that never succeeds as a dead letter", async () => {
    let now = 1_700_000_000_000;
    const row = await systemOutboxRow({ change: "system.created", system: { id: "sys_1", workspaceId: "wks_1", name: "S" }, orgId: ORG, at: now });
    const { outbox, rows } = memoryStore([row]);
    const bus = fakeBus(Array(50).fill(503));
    const deps = { fetch: bus.fetch, now: () => now, cache: new BusTokenCache() };
    const delays: number[] = [];
    for (let attempt = 1; attempt <= OUTBOX_MAX_ATTEMPTS; attempt++) {
      const result = await drainOutbox(outbox, cfg, deps);
      expect(result.claimed).toBe(1);
      if (attempt < OUTBOX_MAX_ATTEMPTS) {
        delays.push(rows()[0]!.nextAttemptAt - now);
        now = rows()[0]!.nextAttemptAt;
      } else expect(result.dead).toBe(1);
    }
    expect(delays).toEqual(Array.from({ length: OUTBOX_MAX_ATTEMPTS - 1 }, (_, i) => retryDelay(i + 1)));
    expect(delays.every((d, i) => i === 0 || d > delays[i - 1]!)).toBe(true);
    expect(rows()[0]).toMatchObject({ status: "dead", attempts: OUTBOX_MAX_ATTEMPTS, lastError: "bus HTTP 503" });
    // A dead letter is kept, and never claimed again.
    now += 365 * 24 * 60 * 60_000;
    expect(await drainOutbox(outbox, cfg, deps)).toMatchObject({ claimed: 0 });
    expect(await outbox.prune(now)).toBe(0);
    expect(bus.published.map((p) => p.id)).toEqual(Array(OUTBOX_MAX_ATTEMPTS).fill(row.eventId));
  });

  it("dead-letters a permanent refusal at once", async () => {
    const now = 1_700_000_000_000;
    const { outbox, rows } = memoryStore([await systemOutboxRow({ change: "system.created", system: { id: "sys_1", workspaceId: "wks_1", name: "S" }, orgId: ORG, at: now })]);
    expect(await drainOutbox(outbox, cfg, { fetch: fakeBus([400]).fetch, now: () => now, cache: new BusTokenCache() })).toMatchObject({ dead: 1 });
    expect(rows()[0]).toMatchObject({ status: "dead", attempts: 1 });
  });

  it("prunes sent rows after seven days and keeps everything else", async () => {
    const now = 1_700_000_000_000;
    const make = async (id: string) => systemOutboxRow({ change: "system.created", system: { id, workspaceId: "wks_1", name: id }, orgId: ORG, at: now - 30 * 24 * 60 * 60_000 });
    const old = { ...(await make("sys_old")), status: "sent" as const, sentAt: now - OUTBOX_SENT_RETENTION_MS - 1 };
    const recent = { ...(await make("sys_recent")), status: "sent" as const, sentAt: now - 24 * 60 * 60_000 };
    const dead = { ...(await make("sys_dead")), status: "dead" as const };
    const pending = await make("sys_pending");
    const { outbox, rows } = memoryStore([old, recent, dead, pending]);
    expect(await outbox.prune(now)).toBe(1);
    expect(rows().map((r) => r.envelope.subject.split(":").pop())).toEqual(["sys_recent", "sys_dead", "sys_pending"]);
  });
});

describe("Admetos outbox: a stable key", () => {
  it("gives one change one event id and traceparent, however often it is written or sent", async () => {
    const input = { change: "system.archived" as const, system: { id: "sys_1", workspaceId: "wks_1", name: "S" }, orgId: ORG, at: 1_700_000_000_000, version: "2026-12-07T00:00:00.000Z" };
    const a = await systemOutboxRow(input);
    const b = await systemOutboxRow(input);
    expect(a.eventId).toBe(b.eventId);
    expect(a.envelope.id).toBe(a.eventId);
    expect(a.traceparent).toBe(b.traceparent);
    expect((await systemOutboxRow({ ...input, version: "2026-12-08T00:00:00.000Z" })).eventId).not.toBe(a.eventId);
    const carried = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    expect((await systemOutboxRow({ ...input, traceparent: carried })).traceparent).toBe(carried);
  });
});
