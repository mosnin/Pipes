// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { WIDTH, HISTORY, MIN_CALLS, period, defaults, initialize, reduceMetrics, checkpoint,
  canDeliver, metricEvent, type Sample, type Metrics, type Snapshot } from "@/domain/cloud/metrics";
import { serviceMetrics, collector, classify, replayed, traceResponse } from "@/lib/cloud/monitoring";
import { HttpError } from "@/lib/api/errors";
import { ProtocolError } from "@/lib/protocol/errors";
import { store } from "@/lib/convex/store";
import { mockOutboxStore } from "@/lib/admetos/events";
import { createMockRepositories } from "@/lib/repositories/mock";
import { parseTraceparent } from "@/lib/admetos/trace";

const t = period(Date.parse("2026-12-26T11:00:00Z"));
const ws = "wks_1";
const grant = { userId: "owner", member: "mem", level: "Admin" as const, organization: "org" };
const enabled = { ...defaults, enabled: true };
const shared = { ...enabled, share: true };
const board = (): Metrics => ({ ...initialize(), since: t, policy: shared, authority: grant, epoch: "a".repeat(32) });
const hit = (overrides: Partial<Sample> = {}): Sample =>
  ({ at: t + 2000, elapsed: 31, replayed: false, channel: "mcp", outcome: "ok", ...overrides });
const wave = (overrides: Partial<Sample> = {}) => Array.from({ length: MIN_CALLS }, () => hit(overrides));
const tick = (state: Metrics, time: number) => checkpoint(state, [], time);

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("separates server faults, conflicts, limits, invalid calls, denials and replays with bounded latency", () => {
  const state = board();
  const samples = wave();
  samples[0] = hit({ outcome: "denied", channel: "workspace" });
  samples[1] = hit({ outcome: "conflicts", replayed: true });
  samples[2] = hit({ outcome: "limited" });
  samples[3] = hit({ outcome: "invalid" });
  samples[4] = hit({ outcome: "errors", at: t + 200000, elapsed: 175000 });
  expect(checkpoint(state, samples, t + 200000).schedule).toBe(true);
  const result = tick(state, t + WIDTH);
  expect(result.events).toHaveLength(1);
  expect(state.closed[0]).toMatchObject({ calls: 20, mcp: 19, replays: 1, errors: 1, conflicts: 1, denied: 1, limited: 1,
    invalid: 1, mean: 6029, peak: 120000, p95: 50, condition: "errors" });
  expect(state.incident).toEqual({ start: t, condition: "errors" });
  expect(tick(state, t + WIDTH)).toMatchObject({ changed: false, events: [] });
  expect(classify(new HttpError(429, "busy", "try later"))).toBe("limited");
  expect(classify(new ProtocolError("PERMISSION_DENIED", "refused", 403))).toBe("denied");
  expect(classify(new Error("unavailable"))).toBe("errors");
  expect(replayed({ replayed: "yes" })).toBe(false);
});

it("does not export the enablement interval, pre-consent calls, late data, clock reversals or small groups", () => {
  const state = { ...board(), since: t + 500 };
  checkpoint(state, [hit({ elapsed: 1900 }), hit({ elapsed: NaN }), hit({ at: t + WIDTH }), ...wave()], t + 2000);
  expect(tick(state, t + WIDTH).events).toHaveLength(0);
  expect(state.closed[0]).toMatchObject({ calls: 20, partial: true, condition: "insufficient" });
  expect(checkpoint(state, wave(), t + 4000).changed).toBe(false);
  checkpoint(state, [hit(), hit({ at: t + WIDTH + 3000, outcome: "errors" })], t + WIDTH + 3000);
  expect(tick(state, t + 2 * WIDTH).events).toHaveLength(0);
  expect(state.closed[0]).toMatchObject({ calls: 1, partial: false, condition: "insufficient" });
  expect(state.incident).toBeNull();
});

it("alerts once on transition, reports recovery, and ages out unused data", () => {
  const state = board();
  for (let i = 0; i < HISTORY + 4; i++) {
    const at = t + WIDTH * i + 5000;
    const oldIncident = state.incident;
    checkpoint(state, wave({ at, elapsed: i <= 1 ? 2001 : 2000 }), at);
    tick(state, t + WIDTH * (i + 1));
    if (i === 0) expect(state.incident).toEqual({ start: t, condition: "latency" });
    if (i === 1) expect(state.incident).toEqual(oldIncident);
    if (i === 2) expect(state.incident).toEqual({ start: t + 2 * WIDTH, condition: "clear" });
  }
  expect(state.closed).toHaveLength(HISTORY);
  tick(state, t + WIDTH * 100);
  expect(state).toMatchObject({ open: null, closed: [], incident: null });
});

it("rechecks grant lifetime, organization, subject, expiry and consent before transfer", () => {
  const state = board();
  const subject = "urn:admetos:pipes:monitor:" + state.epoch + "." + t;
  const at = t + WIDTH;
  expect(canDeliver(state, grant, subject, "org", at)).toBe(true);
  expect(canDeliver(state, { ...grant, member: "new" }, subject, "org", at)).toBe(false);
  expect(canDeliver(state, grant, subject, "other", at)).toBe(false);
  expect(canDeliver(state, grant, subject, "org", at + HISTORY * WIDTH)).toBe(false);
  expect(canDeliver({ ...state, epoch: "new" }, grant, subject, "org", at)).toBe(false);
  const retired = reduceMetrics({ workspaceId: ws, update: { op: "read" } }, state, null, true, true, at);
  expect(retired.result).toMatchObject({ paused: true, closed: [] });
  expect(retired.save?.authority).toBeUndefined();
  expect(canDeliver(retired.save, grant, subject, "org", at)).toBe(false);
});

it("keeps the outgoing field list closed even when internal records gain fields", () => {
  const state = board();
  checkpoint(state, wave(), t + 2000);
  tick(state, t + WIDTH);
  const augmented = { ...state.closed[0], answer: "private", trace: "sensitive" };
  const event = metricEvent(state.epoch, augmented);
  expect(Object.keys(event.data!).sort()).toEqual(["calls", "conflicts", "denied", "errors", "invalid", "limited", "mcp", "meanMs",
    "p95UpperMs", "peakMs", "replays", "start", "windowMs"]);
  expect(JSON.stringify(event)).not.toMatch(/private|sensitive|owner|member|workspaceId|userId/i);
});

it("coalesces bursts, separates tenants and drops measurements after opt-out or provider failure", async () => {
  const c = collector();
  const send = vi.fn(async () => "active" as const);
  await Promise.all([...wave().map((s) => c.add(send, ws, s)), c.add(send, "another", hit())]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send).toHaveBeenCalledWith({ workspaceId: ws, update: { op: "batch", samples: wave() } });
  c.note(ws, "off");
  await c.add(send, ws, hit());
  expect(send).toHaveBeenCalledTimes(2);
  await c.add(async () => { throw new Error("offline"); }, "another", hit());
});

it("sends a new W3C child span and never echoes invalid input", () => {
  const trace = "0a".repeat(16);
  const reply = (traceparent: string) => traceResponse(new Request("https://fabric1.si/api/cloud", { headers: { traceparent } }), new Response());
  const r = reply("00-" + trace + "-" + "01".repeat(8) + "-01");
  expect(parseTraceparent(r.headers.get("traceparent"))?.traceId).toBe(trace);
  expect(parseTraceparent(r.headers.get("traceparent"))?.spanId).not.toBe("01".repeat(8));
  expect(reply("malformed").headers.get("traceparent")).not.toContain("malformed");
  expect(r.headers.get("cache-control")).toContain("no-store");
});

async function setup() {
  const repos = createMockRepositories();
  const ctx = await repos.users.provision({ externalId: "mock|test", name: "A", email: "member@example.test" });
  return { ctx, docs: repos.documents, repos };
}
it("keeps the previous policy when an older data service cannot count guarded commands",async()=>{
  const {ctx,docs}=await setup();
  const request={expected:"",policy:{...enabled,guardPercent:10}};
  const {guardSchema,...old}=await serviceMetrics(docs,ctx);
  expect(guardSchema).toBe(1);
  const metrics=vi.fn(async()=>old);
  await expect(serviceMetrics({...docs,metrics},ctx,request)).rejects.toMatchObject({status:409,code:"unavailable"});
  expect(metrics).toHaveBeenCalledTimes(1);
  expect(metrics).toHaveBeenCalledWith({workspaceId:ctx.workspaceId,update:{op:"read"}});
  expect((await serviceMetrics(docs,ctx)).policy).toEqual(defaults);
  const current=await serviceMetrics(docs,ctx,request);
  expect(current.policy.guardPercent).toBe(10);
  expect(current.guardSchema).toBe(1);
});
it("requires an actual human admin, a current settings version and a configured bus before sharing", async () => {
  const { ctx, docs } = await setup();
  const before = await serviceMetrics(docs, ctx);
  expect(before.policy).toEqual(defaults);
  expect(store.readDb().documents.filter((d) => d.kind === "cloud_service_metrics")).toHaveLength(0);
  const update = { expected: "", policy: enabled };
  await expect(serviceMetrics(docs, { ...ctx, actorType: "agent" }, update)).rejects.toMatchObject({ code: "not_allowed" });
  await expect(serviceMetrics(docs, { ...ctx, role: "Editor" }, update)).rejects.toMatchObject({ code: "not_allowed" });
  await expect(serviceMetrics(docs, ctx, { ...update, policy: shared })).rejects.toMatchObject({ status: 409 });
  await expect(serviceMetrics(docs, ctx, { ...update, policy: { ...enabled, trace: "bad" } })).rejects.toMatchObject({ status: 422 });
  const saved = await serviceMetrics(docs, ctx, update);
  expect(saved.epoch).toHaveLength(32);
  await expect(serviceMetrics(docs, ctx, update)).rejects.toMatchObject({ status: 409 });
  expect(store.readDb().audits.filter((item) => item.action === "monitor.configure")).toHaveLength(1);
});

it.each(["membership", "consent", "org", "unchanged"])("checks queued reports on %s before a real store claim", async (reason) => {
  const { ctx, docs } = await setup();
  const workspaceId = ctx.workspaceId;
  vi.stubEnv("ADMETOS_EVENTS_URL", "https://events.example.test");
  vi.stubEnv("ADMETOS_ISSUER", "https://accounts.example.test");
  vi.stubEnv("ADMETOS_CLIENT_ID", "pipes");
  vi.stubEnv("ADMETOS_CLIENT_SECRET", "synthetic");
  const db = store.readDb();
  db.workspaces.find((w) => w.id === workspaceId)!.admetosOrgId = "org";
  store.writeDb(db);
  vi.useFakeTimers({ now: t });
  const settings = await serviceMetrics(docs, ctx, { expected: "", policy: shared });
  vi.setSystemTime(t + 2000);
  await docs.metrics!({ workspaceId, update: { op: "batch", samples: wave() } });
  vi.setSystemTime(t + WIDTH);
  await docs.metrics!({ workspaceId, update: { op: "checkpoint", epoch: settings.epoch, start: t } });
  expect(store.readDb().admetosOutbox).toHaveLength(1);
  if (reason === "consent") await serviceMetrics(docs, ctx, { expected: settings.epoch, policy: defaults });
  if (reason === "membership" || reason === "org") {
    const live = store.readDb();
    if (reason === "membership") live.memberships = live.memberships.filter((m) => m.userId !== ctx.userId);
    if (reason === "org") live.workspaces.find((w) => w.id === workspaceId)!.admetosOrgId = "other";
    store.writeDb(live);
    const view = await docs.metrics!({ workspaceId, update: { op: "read" } }) as Snapshot;
    expect(view.paused).toBe(true);
  }
  expect(await mockOutboxStore().claim(t + WIDTH, 5)).toHaveLength(reason === "unchanged" ? 1 : 0);
});

it("publishes one workspace notification on service degradation and retracts it on opt-out", async () => {
  const { ctx, docs, repos } = await setup();
  const { activity } = await import("@/domain/cloud/overview");
  vi.useFakeTimers({ now: t });
  const saved = await serviceMetrics(docs, ctx, { expected: "", policy: enabled });
  vi.setSystemTime(t + 2000);
  await docs.metrics!({ workspaceId: ctx.workspaceId, update: { op: "batch", samples: wave({ outcome: "errors" }) } });
  vi.setSystemTime(t + WIDTH);
  await serviceMetrics(docs, ctx);
  const rows = await activity(repos, ctx);
  expect(rows.filter((r) => r.id.startsWith("service."))).toMatchObject([{ topic: "issue", at: t + WIDTH }]);
  expect((await activity(repos, { ...ctx, workspaceId: "unrelated" })).some((r) => r.id.startsWith("service."))).toBe(false);
  await serviceMetrics(docs, ctx, { expected: saved.epoch, policy: defaults });
  expect((await activity(repos, ctx)).some((r) => r.id.startsWith("service."))).toBe(false);
});

it.runIf(process.env.FABRIC1_LOAD === "local")("commits observation batches concurrently on local Convex", async () => {
  if (process.env.CONVEX_URL !== "http://127.0.0.1:3210") throw new Error("Use a disposable loopback Convex server.");
  const { createConvexRepositories } = await import("@/lib/repositories/convex");
  const repos = createConvexRepositories();
  const docs = repos.documents;
  const externalId = "metrics-" + crypto.randomUUID();
  const ctx = await repos.users.provision({ externalId, email: externalId + "@example.test", name: "Measurements" });
  const workspaceId = ctx.workspaceId;
  const saved = await serviceMetrics(docs, ctx, { expected: "", policy: enabled });
  const now = Date.now();
  const updates = Array.from({ length: 5 }, (_, batch) => docs.metrics!({ workspaceId, update: {
    op: "batch", samples: wave({ at: now, elapsed: 0, replayed: batch === 0 })
  } }));
  expect(await Promise.all(updates)).toEqual(Array(5).fill("active"));
  const view = await serviceMetrics(docs, ctx);
  expect([view.current, ...view.closed].filter(Boolean)[0]).toMatchObject({ calls: 100, replays: 20 });
  const off = await serviceMetrics(docs, ctx, { expected: saved.epoch, policy: defaults });
  expect(off.current).toBeNull();
  expect(await docs.metrics!({ workspaceId, update: { op: "batch", samples: wave({ at: now }) } })).toBe("off");
}, 30000);
