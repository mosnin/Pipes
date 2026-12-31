// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { PROJECT_KIND } from "@/domain/cloud/kinds";
import { projects } from "@/domain/cloud/projects";
import { RUN_EVENT_KIND } from "@/domain/rails/journal";
import { createRunService, RUN_KIND } from "@/domain/runs/service";
import { FREE_MONTHLY_RUNS, runFits, startWindow, USAGE_KIND } from "@/domain/usage/admission";
import { createUsageService, type UsageCharge, type UsageEvent } from "@/domain/usage/service";
import type { AppContext, DocumentsRepository, RepositorySet } from "@/lib/repositories/contracts";
import { createMockRepositories } from "@/lib/repositories/mock";
import { internal } from "../../convex/_generated/api";
import { countReceipt, emptyCounters, mergeCounters, SHARDS, START_SHARDS, usageShard, usageTotals } from "@/domain/usage/counters";
import { convexWorld, localProvider } from "../support/convex-world";
import { correctionRepos, person, refundFlow } from "../support/run-corrections";

const when = "2026-12-31T23:59:59.999Z";
const after = "2027-01-01T00:00:00.000Z";
const month = when.slice(0, 7);
const command = { systemId: "sys", trigger: "manual" as const, idempotencyKey: "launch" };
type Batch = Parameters<DocumentsRepository["commit"]>[0];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function failAtMeter(repos: RepositorySet, fault: "before" | "after") {
  const commit = repos.documents.commit.bind(repos.documents);
  const batches: Batch[] = [];
  repos.documents.commit = async input => {
    if (!input.inserts?.some(row => row.kind === USAGE_KIND)) return commit(input);
    batches.push(input);
    if (batches.length === 1 && fault === "before") throw new Error("not committed");
    const result = await commit(input);
    if (batches.length === 1 && fault === "after") throw new Error("reply unavailable");
    return result;
  };
  return batches;
}

async function system(repos: RepositorySet, embedded = false, owner: AppContext = person) {
  const runs = createRunService(repos);
  const versions = catalog({ repos, runs, now: Date.now });
  const tasks = embedded
    ? [{ id: "job", title: "Refund", kind: "workflow" as const, workflowId: "sys", costMicros: 10, failureRate: 0 }]
    : [{ id: "job", title: "Classify", costMicros: 10, failureRate: 0 }];
  const draft = await versions.draft(owner, { plan: { name: "Delivery", goal: "Read the result", tasks } });
  const evaluation = await versions.evaluateVersion(owner, draft.id);
  await versions.review(owner, draft.id, "publish", evaluation.id);
  return { jobs: projects({ repos, runs, now: Date.now }), id: draft.id };
}

describe("usage belongs to the transition", () => {
  for (const fault of ["before", "after"] as const) {
    it("replays one project and one meter when the connection fails " + fault + " the commit", async () => {
      const { repos, docs } = correctionRepos(refundFlow);
      const { jobs, id } = await system(repos);
      const batches = failAtMeter(repos, fault);
      const entries = (kind: string) => [...docs.values()].filter(row => row.kind === kind);
      const submit = () => jobs.start(person, id, "private packet", "job-1");
      await expect(submit()).rejects.toThrow(fault === "before" ? "not committed" : "reply unavailable");
      expect(entries(PROJECT_KIND)).toHaveLength(fault === "before" ? 0 : 1);
      expect(entries(USAGE_KIND)).toHaveLength(entries(PROJECT_KIND).length);
      const saved = await submit();
      expect((await submit()).id).toBe(saved.id);
      expect(batches).toHaveLength(fault === "before" ? 2 : 1);
      expect(entries(PROJECT_KIND)).toHaveLength(1);
      expect(entries(USAGE_KIND)).toMatchObject([{ id: "use_start_" + saved.id,
        data: { metric: "run_started", actorType: "user", quantity: 1 } }]);
      expect(JSON.stringify(entries(USAGE_KIND))).not.toContain("private packet");
      expect(batches[0].events).toHaveLength(1);
      expect(batches[0].put.kind).toBe(PROJECT_KIND);
      await expect(jobs.start(person, id, "a different request", "job-1")).rejects.toMatchObject({ code: "conflict" });
      expect(entries(USAGE_KIND)).toHaveLength(1);
    });
  }

  it("includes a child start in the parent claim, including when its reply is lost", async () => {
    const { repos, docs } = correctionRepos(refundFlow);
    const { jobs, id } = await system(repos, true);
    const project = await jobs.start(person, id, "", "p");
    const batches = failAtMeter(repos, "after");
    const claim = () => jobs.execute(person, project.id, { op: "claim" }, "claim-1");
    await expect(claim()).rejects.toThrow("reply unavailable");
    const child = (await claim()).work!.runId!;
    expect(child).toBeTruthy();
    expect(batches).toHaveLength(1);
    expect(batches[0].put.kind).toBe(PROJECT_KIND);
    expect(batches[0].inserts?.map(row => row.kind)).toEqual(expect.arrayContaining([RUN_KIND, RUN_EVENT_KIND, USAGE_KIND]));
    expect([...docs.values()].filter(row => row.kind === USAGE_KIND).map(row => row.id).sort())
      .toEqual(["use_start_" + child, "use_start_" + project.id].sort());
  });

  it("meters both workflow start paths and a completed step despite a failing reporter", async () => {
    const { repos } = correctionRepos(refundFlow);
    const report = vi.fn(async () => { throw new Error("reporter offline"); });
    const runs = createRunService(repos, { reporter: { report } });
    const put = vi.spyOn(repos.documents, "put");
    const started = await runs.start(person, command);
    expect((await runs.start(person, command)).id).toBe(started.id);
    const input = { nodeId: "in", outcome: "success", idempotencyKey: "done-1" };
    const step = await runs.complete(person, started.id, input);
    expect((await runs.complete(person, started.id, input)).rev).toBe(step.rev);
    const another = await runs.start(person, { ...command, idempotencyKey: undefined });
    expect(another.id).not.toBe(started.id);
    const events = await repos.documents.list<UsageEvent>(USAGE_KIND, { workspaceId: person.workspaceId });
    expect(events.map(x => x.id).sort()).toEqual([
      "use_start_" + started.id, "use_start_" + another.id, "use_step_" + started.id + "_" + step.rev
    ].sort());
    expect(events.every(x => x.refId === person.workspaceId + ":" + x.data.at.slice(0, 7))).toBe(true);
    expect(report).toHaveBeenCalledTimes(3);
    expect(put.mock.calls.some(([doc]) => doc.kind === USAGE_KIND)).toBe(false);
  });

  it("rejects a missing, mixed or malformed allowance record and counts legacy quantities", async () => {
    const { repos } = correctionRepos(refundFlow);
    const { row } = await createUsageService(repos).prepareStart("wks", "Builder", "agent", "z", when);
    expect(startWindow("wks", [row])).toBe("wks:2026-12");
    for (const rows of [[], [row, row], [{ ...row, workspaceId: "elsewhere" }],
      [{ ...row, refId: "wks:2027-01" }], [{ ...row, data: { ...row.data, quantity: -1 } }]]) {
      expect(() => startWindow("wks", rows)).toThrow("invalid_run_meter");
    }
    expect(runFits([{ data: { quantity: FREE_MONTHLY_RUNS - 1 } }])).toBe(true);
    for (const quantity of [0, NaN, -2, 0.25, 100, 1000]) expect(runFits([{ data: { quantity } }])).toBe(false);
  });
});

async function contend(repos: RepositorySet, workspaceId: string, workers: number) {
  const usage = createUsageService(repos);
  const launch = (id: string, charge: UsageCharge) => usage.commit({
    put: { kind: "meter_fixture", workspaceId, id, expectedRev: -1, data: { rev: 0 } }
  }, charge);
  const prepare = (id: string, at = when) => usage.prepareStart(workspaceId, "Free", "agent", id, at);
  const base = "test_" + crypto.randomUUID();
  const { row } = await prepare(base);
  await repos.documents.put({ ...row, data: { ...row.data, quantity: FREE_MONTHLY_RUNS - 1 } });
  await repos.documents.put({ ...row, id: "call_" + base, data: { ...row.data, metric: "api_call", quantity: 900 } });
  const charges = await Promise.all(Array.from({ length: workers }, (_, n) => prepare(base + n)));
  expect(charges.every(x => x.freeStart)).toBe(true);
  const results = await Promise.allSettled(charges.map((charge, n) => launch(base + n, charge)));
  const winner = results.findIndex(x => x.status === "fulfilled");
  expect(winner).toBeGreaterThanOrEqual(0);
  expect(results[winner]).toMatchObject({ status: "fulfilled", value: { ok: true } });
  for (const [n, status] of results.entries()) {
    if (n === winner) continue;
    expect(status).toMatchObject({ status: "rejected", reason: { code: "quota_exceeded" } });
    expect(await repos.documents.get(USAGE_KIND, charges[n].row.id)).toBeNull();
  }
  // A duplicate must be recognizable even once the allowance has run out.
  expect(await launch(base + winner, charges[winner])).toMatchObject({ ok: false, currentRev: 0 });
  // A different parent cannot repurpose a confirmed receipt. Only an
  // explicit correction at the storage layer can change it.
  const clash = await usage.prepareStart(workspaceId, "Pro", "agent", base + winner, when);
  await expect(launch(base + "conflict", clash)).rejects.toThrow();
  expect(await repos.documents.get("meter_fixture", base + "conflict")).toBeNull();
  const list = await repos.documents.list("meter_fixture", { workspaceId });
  expect(list).toHaveLength(1);
  const end = await usage.summary(workspaceId, "Free", month);
  expect(end.totals).toEqual({ runs: FREE_MONTHLY_RUNS, steps: 0, calls: 900 });
  expect(end.overageCents).toBe(0);
  expect((await launch(base + "next", await prepare(base + "next", after))).ok).toBe(true);
  expect((await usage.summary(workspaceId, "Free", after.slice(0, 7))).totals.runs).toBe(1);
  const paid = await usage.prepareStart(workspaceId, "Pro", "agent", base + "pro", when);
  expect(paid.freeStart).toBeUndefined();
  expect((await launch(base + "pro", paid)).ok).toBe(true);
  expect((await usage.summary(workspaceId, "Pro", month)).totals.runs).toBe(FREE_MONTHLY_RUNS + 1);
}

it("serializes final-slot contention in the disposable local store", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fabric1-run-"));
  try {
    vi.stubEnv("PIPES_MOCK_DB_FILE", join(dir, "store.json"));
    const repos = createMockRepositories();
    await contend(repos, "wks_1", 16);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 30000);

it("serializes final-slot contention against Convex's index", async () => {
  const { repos, owner } = await convexWorld();
  await contend(repos, owner.workspaceId, 8);
}, 30000);

it.skipIf(process.env.FABRIC1_LOAD !== "local")("admits one final start on an isolated Convex server", async () => {
  const { repos, owner } = await localProvider();
  await contend(repos, owner.workspaceId, 2);
}, 90000);

// Tests that write unmarked records deliberately model data from older releases.
it("counts old receipts once, including interrupted indexing, corrections and scoped deletion", async () => {
  const { t, owner, other, repos } = await convexWorld();
  const workspaceId = owner.workspaceId;
  const refId = workspaceId + ":" + month;
  const usage = createUsageService(repos);
  const entry = (metric: UsageEvent["metric"], quantity = 1): UsageEvent => ({ metric, quantity, at: when, month });
  await t.run(async ctx => {
    for (let n = 0; n < 49; n++) {
      const data = n === 0 ? entry("run_started", 98) : entry("step_completed", 2);
      await ctx.db.insert("documents", { kind: USAGE_KIND, refId, workspaceId, docId: "legacy_" + n,
        createdAt: when, updatedAt: when, data });
    }
  });
  const record = (id: string, data: UsageEvent, target = workspaceId) =>
    repos.documents.put({ kind: USAGE_KIND, id, data, workspaceId: target, refId: target + ":" + data.month });
  await record("other", entry("run_started", 1000), other.workspaceId);
  const costly = { ...entry("decision_fast", 7), costMicros: 98, runId: "private-run" };
  await record("review", costly);
  const read = () => usage.summary(workspaceId, "Free", month);
  const baseline = await read();
  expect(baseline.totals).toEqual({ runs: 98, calls: 0, steps: 96 });
  expect(baseline.decisions).toEqual({ fast: 7, deliberate: 0, costMicros: 98 });
  expect(await t.mutation(internal.documents.reindexUsage, {})).toEqual({ indexed: 32, more: true });
  expect(await read()).toEqual(baseline);
  const start = await usage.prepareStart(workspaceId, "Free", "agent", "new_run", when);
  const write = (id: string, charge: UsageCharge) => usage.commit({
    put: { kind: "sample", id, workspaceId, expectedRev: -1, data: { rev: 0 } }
  }, charge);
  expect((await write("new", start)).ok).toBe(true);
  expect(await t.mutation(internal.documents.reindexUsage, {})).toEqual({ indexed: 17, more: false });
  expect(await t.mutation(internal.documents.reindexUsage, {})).toEqual({ indexed: 0, more: false });
  expect((await read()).totals.runs).toBe(99);
  await record("legacy_0", entry("run_started", 99));
  expect((await read()).totals.runs).toBe(100);
  await expect(write("held", await usage.prepareStart(workspaceId, "Free", "agent", "denied", when)))
    .rejects.toMatchObject({ code: "quota_exceeded" });
  await repos.documents.remove(USAGE_KIND, "legacy_0");
  expect((await read()).totals.runs).toBe(1);
  await record("review", { ...costly, metric: "decision_deliberate", costMicros: 78 });
  expect((await read()).decisions).toEqual({ fast: 0, deliberate: 7, costMicros: 78 });
  await record("review", { ...entry("api_call", 25), month: "2027-01", at: after });
  expect((await read()).decisions).toEqual({ fast: 0, deliberate: 0, costMicros: 0 });
  expect((await usage.summary(workspaceId, "Free", "2027-01")).totals.calls).toBe(25);
  expect((await usage.summary(other.workspaceId, "Pro", month)).totals.runs).toBe(1000);
  const rows = await t.run(ctx => ctx.db.query("usage_totals").collect());
  expect(JSON.stringify(rows)).not.toContain("private-run");
  expect(rows.every(row => !Object.hasOwn(row.counts, "runId"))).toBe(true);
  // Roll back the old shard subtraction if the replacement is invalid.
  await expect(record("review", { ...entry("step_completed", -1), month: "2027-01", at: after })).rejects.toThrow();
  expect((await usage.summary(workspaceId, "Free", "2027-01")).totals.calls).toBe(25);
}, 60000);

it("never reports a partial month when the legacy window is too large", async () => {
  const { t, owner: { workspaceId }, repos } = await convexWorld();
  const refId = workspaceId + ":" + month;
  const usage = createUsageService(repos);
  await t.run(async ctx => {
    for (let i = 0; i < 513; i++) {
      await ctx.db.insert("documents", {
        kind: USAGE_KIND, docId: "old-" + i, workspaceId, refId, createdAt: when, updatedAt: when,
        data: { metric: "mcp_call", quantity: 1, month, at: when }
      });
    }
  });
  expect(await repos.documents.monthlyUsage!(workspaceId, month)).toBeNull();
  const full = vi.spyOn(repos.documents, "list");
  expect((await usage.summary(workspaceId, "Builder", month)).totals.calls).toBe(513);
  expect(full).toHaveBeenCalledTimes(1);
  await t.mutation(internal.documents.reindexUsage, {});
  expect((await usage.summary(workspaceId, "Builder", month)).totals.calls).toBe(513);
  expect(full).toHaveBeenCalledTimes(1);
}, 60000);

it("submits one standalone meter and one external notification for simultaneous retries", async () => {
  const { owner, repos } = await convexWorld();
  const report = vi.fn(async () => undefined);
  const usage = createUsageService(repos, { report });
  await Promise.all(Array.from({ length: 12 }, () =>
    usage.record(owner.workspaceId, "mcp_call", { id: "same-call", quantity: 3 })));
  const records = await repos.documents.list<UsageEvent>(USAGE_KIND, { workspaceId: owner.workspaceId });
  expect(records).toHaveLength(1);
  expect(report).toHaveBeenCalledTimes(1);
  expect((await usage.summary(owner.workspaceId, "Builder", records[0].data.month)).totals.calls).toBe(3);
}, 30000);

it("matches an independent monthly count across all shards and many simultaneous teams", () => {
  const blocks = Array.from({ length: SHARDS }, emptyCounters);
  const methods: UsageEvent["metric"][] = ["api_call", "mcp_call", "decision_fast", "run_started",
    "step_completed", "decision_deliberate", "webhook_received"];
  for (let n = 0; n < 70000; n++) {
    const metric = methods[n % methods.length];
    const at = "2026-12-" + String(1 + (n % 31)).padStart(2, "0") + "T00:00:00.000Z";
    const lane = usageShard("receipt-" + n, metric);
    expectShard(lane, metric);
    countReceipt(blocks[lane], { metric, quantity: n % 2 + 1, at, month, costMicros: 5 });
  }
  expect(blocks.filter(x => x.daily.length)).toHaveLength(SHARDS);
  const result = emptyCounters();
  for (const block of blocks.reverse()) mergeCounters(result, block);
  const { totals, decisions, daily } = usageTotals(result);
  expect(totals).toEqual({ runs: 15000, calls: 45000, steps: 15000 });
  expect(decisions).toEqual({ fast: 15000, deliberate: 15000, costMicros: 100000 });
  expect(daily).toHaveLength(31);
  for (const key of ["runs", "steps", "calls"] as const) {
    expect(daily.reduce((s, d) => s + d[key], 0)).toBe(totals[key]);
  }
  expect(() => countReceipt(result, { at: when, month, metric: "api_call", quantity: Number.MAX_SAFE_INTEGER }))
    .toThrow("invalid_usage_count");
}, 30000);

function expectShard(shard: number, metric: UsageEvent["metric"]) {
  if (shard < 0 || shard >= SHARDS || (metric === "run_started") !== (shard < START_SHARDS))
    throw new Error("meter shard out of range");
}

it("lets one of two projects start at 99 units and replays it after the allowance is exhausted", async () => {
  const { repos, owner } = await convexWorld();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(when));
  const caller = { ...owner, plan: "Free" as const };
  const { id, jobs } = await system(repos, false, caller);
  const usage = createUsageService(repos);
  const workspaceId = caller.workspaceId;
  const { row } = await usage.prepareStart(workspaceId, "Free", "user", "prior", when);
  await repos.documents.put({ ...row, data: { ...row.data, quantity: 99 } });
  const attempt = (key: string) => jobs.start(caller, id, "item", key);
  const starts = await Promise.allSettled([attempt("one"), attempt("two")]);
  const first = starts.findIndex(x => x.status === "fulfilled");
  expect(first).toBeGreaterThanOrEqual(0);
  expect(starts[1 - first]).toMatchObject({ status: "rejected", reason: { code: "quota_exceeded" } });
  const repeated = await attempt(first === 0 ? "one" : "two");
  expect(starts[first]).toMatchObject({ status: "fulfilled", value: { id: repeated.id } });
  expect(await repos.documents.list(PROJECT_KIND, { workspaceId })).toHaveLength(1);
  expect((await usage.summary(workspaceId, "Free", when.slice(0, 7))).totals.runs).toBe(100);
}, 60000);
