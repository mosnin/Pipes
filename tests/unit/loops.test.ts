import { afterEach, describe, expect, it, vi } from "vitest";
import { createMockRepositories } from "@/lib/repositories/mock";
import { createBoundedServices } from "@/domain/services/bounded";
import { createWorkflowServices } from "@/domain/workflow";
import { loopResults } from "@/domain/loops/measure";
import { dispatchLoops, dueMinute } from "@/domain/loops/timers";
import { LOOP_RUN_KIND } from "@/domain/loops/kinds";
import { effectiveRails } from "@/domain/rails/effective";
import { gateComplete } from "@/domain/rails/gate";
import { normalizeLoopVersion } from "@/domain/loops/normalize";
import { LOOP_VERSION_KIND } from "@/domain/loops/service";
import { snapshotVersionId } from "@/domain/runs/version";
import { store } from "@/lib/convex/store";
import type { AppContext } from "@/lib/repositories/contracts";

// The drain would publish over the network; these tests only read what was written to the outbox.
vi.mock("@/lib/admetos/events", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admetos/events")>()), drainSoon: () => undefined }));

const VERSION = {
  objective: "Answer every new support ticket within an hour",
  measures: [{ id: "open_tickets", label: "Open tickets", source: { tool: "list_tickets", args: { status: "open" }, path: "$.count" }, direction: "down", horizon: "P7D" }],
  triggers: [{ type: "manual" }, { type: "schedule", cron: "0 9 * * 1-5", tz: "Europe/Paris" }],
  autonomy: "propose"
};

async function world() {
  const repos = createMockRepositories();
  const services = createBoundedServices(repos);
  const seeded = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  await repos.entitlements.upsertPlanState({ workspaceId: seeded.workspaceId, plan: "Builder", status: "active" });
  const owner: AppContext = { ...seeded, plan: "Builder" };
  const editor: AppContext = { ...owner, userId: "usr_editor", actorId: "usr_editor", role: "Editor" };
  // An Admetos agent token acts as the workspace Owner, so the refusal must not rest on the role.
  const agent: AppContext = { ...owner, actorType: "agent", actorId: "admetos:agt_1", capabilities: ["systems:read", "systems:write", "runs:write"] };
  const systemId = (await repos.systems.list(owner.workspaceId))[0]!.id;
  const workflow = createWorkflowServices(repos);
  return { repos, services, owner, editor, agent, systemId, loops: workflow.loops, runs: workflow.runs };
}

async function refusal(promise: Promise<unknown>) {
  return promise.then(() => null, (error: Error & { code?: string }) => ({ code: error.code, message: error.message }));
}

afterEach(() => vi.unstubAllEnvs());

describe("normalizeLoopVersion", () => {
  const pinned = { workflowId: "sys_1", versionId: `wfv_${"a".repeat(32)}`, contentHash: "b".repeat(64) };
  const valid = { ...VERSION, workflow: pinned };

  it("accepts a well formed version and keeps only what it understood", () => {
    const result = normalizeLoopVersion(valid);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toMatchObject({ objective: VERSION.objective, autonomy: "propose", skills: [], triggers: VERSION.triggers });
  });

  it.each([
    ["objective", { objective: "" }, /objective/],
    ["objective", { objective: "x".repeat(501) }, /objective/],
    ["measures", { measures: Array.from({ length: 6 }, (_, i) => ({ ...VERSION.measures[0], id: `m${i}` })) }, /at most 5 measures/],
    ["measures", { measures: [{ ...VERSION.measures[0], id: "Bad Id" }] }, /measures\[0\]\.id/],
    ["measures", { measures: [{ ...VERSION.measures[0], direction: "sideways" }] }, /direction/],
    ["measures", { measures: [{ ...VERSION.measures[0], horizon: "7 days" }] }, /horizon/],
    ["measures", { measures: [{ ...VERSION.measures[0], target: Number.NaN }] }, /target/],
    ["measures", { measures: [VERSION.measures[0], VERSION.measures[0]] }, /Each measure id/],
    ["triggers", { triggers: [] }, /triggers must list/],
    ["triggers", { triggers: Array.from({ length: 11 }, () => ({ type: "manual" })) }, /triggers must list/],
    ["triggers", { triggers: [{ type: "event", eventType: "com.admetos.operate.task.created" }] }, /event triggers are not available/],
    ["triggers", { triggers: [{ type: "condition", measureId: "open_tickets", comparison: ">", threshold: 5 }] }, /condition triggers are not available/],
    ["triggers", { triggers: [{ type: "schedule", cron: "every day", tz: "Europe/Paris" }] }, /triggers\[0\]\.cron/],
    ["triggers", { triggers: [{ type: "schedule", cron: "0 9 * * *", tz: "Mars/Olympus" }] }, /tz/],
    ["triggers", { triggers: [{ type: "manual" }, { type: "manual" }] }, /one manual trigger/],
    ["autonomy", { autonomy: "act" }, /act is not available/],
    ["autonomy", { autonomy: "anything" }, /autonomy must be/],
    ["workflow", { workflow: { ...pinned, versionId: "v3" } }, /workflow\.versionId/],
    ["workflow", { workflow: { ...pinned, contentHash: "short" } }, /contentHash/],
    ["rails", { rails: { budgets: { maxSteps: -1 } } }, /rails/],
    ["skills", { skills: ["no-such-skill"] }, /not a skill/],
    ["unknown fields", { owner: "someone" }, /owner is not part of a loop version/]
  ])("refuses a malformed %s instead of repairing it", (_field, patch, problem) => {
    const result = normalizeLoopVersion({ ...valid, ...patch });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(" ")).toMatch(problem);
  });
});

describe("loops", () => {
  it("creates a draft pinned to the workflow as it stands, and names versions by content", async () => {
    const { owner, systemId, loops, runs } = await world();
    const { loop, version } = await loops.create(owner, { systemId, name: "Ticket response", version: VERSION });
    expect(loop.state).toBe("draft");
    expect(loop.objective).toBe(VERSION.objective);
    expect(version.id).toMatch(/^lv_[0-9a-f]{32}$/);
    const frozen = await runs.snapshot(systemId);
    expect(version.content.workflow).toMatchObject({ workflowId: systemId, versionId: frozen.versionId });

    // The same content is the same version: nothing new is written.
    const again = await loops.publishVersion(owner, loop.id, VERSION);
    expect(again).toMatchObject({ created: false, version: { id: version.id } });
    expect((await loops.get(owner, loop.id)).versionCount).toBe(1);

    // Different content is a new version; the old one is unchanged.
    const before = JSON.stringify(await loops.version(owner, loop.id, version.id));
    const next = await loops.publishVersion(owner, loop.id, { ...VERSION, autonomy: "act_with_approval" });
    expect(next.created).toBe(true);
    expect(next.version.id).not.toBe(version.id);
    expect(next.version.seq).toBe(2);
    expect(JSON.stringify(await loops.version(owner, loop.id, version.id))).toBe(before);
    expect((await loops.history(owner, loop.id)).map((v) => v.id)).toEqual([version.id, next.version.id]);
    expect((await loops.get(owner, loop.id)).latestVersionId).toBe(next.version.id);
  });

  it("refuses a new objective: that is a new loop", async () => {
    const { owner, systemId, loops } = await world();
    const { loop } = await loops.create(owner, { systemId, name: "Ticket response", version: VERSION });
    expect(await refusal(loops.publishVersion(owner, loop.id, { ...VERSION, objective: "Close every ticket" }))).toMatchObject({ message: expect.stringMatching(/different objective is a different loop/) });
  });

  it("lets an agent create and propose, never activate, pause or archive", async () => {
    const { owner, agent, editor, systemId, loops } = await world();
    const { loop } = await loops.create(agent, { systemId, name: "Agent's loop", version: VERSION });
    const proposal = await loops.publishVersion(agent, loop.id, { ...VERSION, autonomy: "act_with_approval" });
    expect((await loops.get(owner, loop.id)).state).toBe("draft");

    for (const ctx of [agent, editor]) {
      expect(await refusal(loops.activate(ctx, loop.id, proposal.version.id)), ctx.actorId).toMatchObject({ code: "not_allowed" });
    }
    expect(await refusal(loops.pause(agent, loop.id))).toMatchObject({ code: "not_allowed" });
    expect(await refusal(loops.archive(agent, loop.id))).toMatchObject({ code: "not_allowed" });
    expect((await loops.get(owner, loop.id)).state).toBe("draft");

    const active = await loops.activate(owner, loop.id, proposal.version.id);
    expect(active).toMatchObject({ state: "active", activeVersionId: proposal.version.id, activatedBy: { type: "user" } });
  });

  it("runs the pinned workflow version, not the live design, and records both versions", async () => {
    const { owner, services, systemId, loops, runs } = await world();
    const { loop, version } = await loops.create(owner, { systemId, name: "Ticket response", version: VERSION });
    expect(await refusal(loops.startRun(owner, loop.id, { trigger: "manual" }))).toMatchObject({ code: "not_active" });
    await loops.activate(owner, loop.id);

    await services.graph.mutate(owner, { action: "addNode", systemId, type: "Agent", title: "Added after pinning", x: 0, y: 0 });
    const run = await loops.startRun(owner, loop.id, { trigger: "manual" });
    expect(run).toMatchObject({ loopId: loop.id, loopVersionId: version.id, versionId: version.content.workflow.versionId });
    expect(await snapshotVersionId(run.snapshot)).toBe(version.content.workflow.versionId);
    expect(run.snapshot.nodes.some((n) => n.title === "Added after pinning")).toBe(false);

    // A plain run takes the live design, so it is another version.
    const plain = await runs.start(owner, { systemId, trigger: "manual" });
    expect(plain.versionId).not.toBe(run.versionId);
    expect(plain.loopId).toBeUndefined();

    await loops.pause(owner, loop.id);
    expect(await refusal(loops.startRun(owner, loop.id, { trigger: "manual" }))).toMatchObject({ code: "not_active" });
  });

  it("refuses to run a pinned workflow version whose content no longer matches its hash", async () => {
    const { owner, systemId, loops } = await world();
    const { loop, version } = await loops.create(owner, { systemId, name: "Ticket response", version: VERSION });
    await loops.activate(owner, loop.id);
    const db = store.readDb();
    const doc = db.documents.find((d) => d.kind === "workflow_version" && d.id === `${systemId}/${version.content.workflow.versionId}`)!;
    (doc.data as { snapshot: { nodes: unknown[] } }).snapshot.nodes = [];
    store.writeDb(db);
    expect(await refusal(loops.startRun(owner, loop.id, { trigger: "manual" }))).toMatchObject({ code: "conflict" });
  });

  it("pins a workflow version by id only when Pipes has it or the workflow is at it now", async () => {
    const { owner, systemId, loops, runs } = await world();
    const now = await runs.snapshot(systemId);
    const { version } = await loops.create(owner, { systemId, name: "Pinned", version: { ...VERSION, workflow: { versionId: now.versionId } } });
    expect(version.content.workflow.versionId).toBe(now.versionId);
    expect(await refusal(loops.create(owner, { systemId, name: "Unknown", version: { ...VERSION, workflow: { versionId: `wfv_${"0".repeat(32)}` } } }))).toMatchObject({ code: "not_found" });
    expect(await refusal(loops.create(owner, { systemId, name: "Other workflow", version: { ...VERSION, workflow: { workflowId: "sys_other" } } }))).toMatchObject({ code: "bad_request" });
  });

  it("keeps every loop inside its workspace", async () => {
    const { repos, owner, systemId, loops } = await world();
    const { loop, version } = await loops.create(owner, { systemId, name: "Ticket response", version: VERSION });
    const intruder = await repos.users.provision({ externalId: "mock|intruder", email: "intruder@other.example", name: "Other Owner" });
    expect(intruder.workspaceId).not.toBe(owner.workspaceId);
    for (const attempt of [loops.get(intruder, loop.id), loops.history(intruder, loop.id), loops.publishVersion(intruder, loop.id, VERSION), loops.activate(intruder, loop.id), loops.startRun(intruder, loop.id, { trigger: "manual" })]) {
      expect(await refusal(attempt)).toMatchObject({ code: "not_found", message: "Loop not found." });
    }
    expect(await loops.findVersion(intruder, version.id)).toBeNull();
    expect(await loops.list(intruder)).toEqual([]);
    expect(await refusal(loops.create(intruder, { systemId, name: "Theirs", version: VERSION }))).toMatchObject({ code: "system_not_found" });
    expect(store.readDb().documents.filter((d) => d.kind === LOOP_VERSION_KIND)).toHaveLength(1);
  });

  it("publishes loop.created, loop.version_published and loop.activated through the outbox, ids and title only", async () => {
    for (const [key, value] of Object.entries({ ADMETOS_EVENTS_URL: "https://events.test", ADMETOS_ISSUER: "https://accounts.test", ADMETOS_CLIENT_ID: "pipes-web", ADMETOS_CLIENT_SECRET: "client-secret-placeholder" })) vi.stubEnv(key, value);
    const { owner, systemId, loops } = await world();
    const db = store.readDb();
    db.workspaces.find((w) => w.id === owner.workspaceId)!.admetosOrgId = "org_loops";
    store.writeDb(db);

    const { loop, version } = await loops.create(owner, { systemId, name: "Ticket response", version: VERSION });
    const next = await loops.publishVersion(owner, loop.id, { ...VERSION, autonomy: "act_with_approval" });
    await loops.publishVersion(owner, loop.id, { ...VERSION, autonomy: "act_with_approval" });
    await loops.activate(owner, loop.id, next.version.id);

    const rows = store.readDb().admetosOutbox;
    expect(rows.map((r) => r.envelope.type)).toEqual(["com.admetos.pipes.loop.created", "com.admetos.pipes.loop.version_published", "com.admetos.pipes.loop.activated"]);
    for (const row of rows) expect(row.envelope).toMatchObject({ subject: `urn:admetos:pipes:loop:${loop.id}`, orgid: "org_loops", data: { object: { is: "document", title: "Ticket response" } } });
    expect(rows.map((r) => r.envelope.data.links?.[0]?.urn)).toEqual([version.id, next.version.id, next.version.id].map((id) => `urn:admetos:pipes:loop_version:${id}`));
    const text = JSON.stringify(rows);
    expect(text).not.toContain(VERSION.objective);
    expect(text).not.toContain("list_tickets");
  });
});

describe("operating a loop", () => {
  it("deduplicates the repeated local hour and skips nonexistent and pre-activation minutes", () => {
    const tick = (iso: string, when = "30 1 * * *", start = "2026-01-01Z") => dueMinute(
      [{ type: "schedule", cron: when, tz: "America/New_York" }], start, new Date(iso));
    expect(tick("2026-11-01T05:30:00Z")).toBe("America/New_York:2026-11-01T01:30");
    expect(tick("2026-11-01T06:30:00Z")).toBe(tick("2026-11-01T05:30:00Z"));
    expect(tick("2026-03-08T07:30:00Z", "30 2 * * *")).toBeUndefined();
    expect(tick("2026-11-01T05:32:00Z", "30 1 * * *", "2026-11-01T05:30:40Z")).toBeUndefined();
    expect(tick("2026-11-01T05:36:00Z")).toBeUndefined();
  });

  it("requires a manager to opt in, starts one run per minute, and stops on pause", async () => {
    const { loops, repos, owner, agent, systemId } = await world();
    const version = { ...VERSION, triggers: [{ type: "schedule", cron: "* * * * *", tz: "UTC" }] };
    const { loop } = await loops.create(owner, { name: "Dispatch", systemId, version });
    await loops.activate(owner, loop.id);
    const tick = new Date(Date.now() + 70_000);
    expect(await dispatchLoops(repos, loops, tick)).toEqual([]);
    await expect(loops.activate(agent, loop.id, loop.latestVersionId, { schedules: true })).rejects.toMatchObject({ code: "not_allowed" });
    await loops.activate(owner, loop.id, loop.latestVersionId, { schedules: true });
    const results = (await Promise.all([dispatchLoops(repos, loops, tick), dispatchLoops(repos, loops, tick)])).flat();
    expect(results[0]?.error).toBeUndefined();
    expect(results[0]?.runId).toBeTruthy();
    expect(new Set(results.map((item) => item.runId)).size).toBe(1);
    expect(await dispatchLoops(repos, loops, tick)).toEqual([]);
    expect(await repos.documents.list(LOOP_RUN_KIND, { workspaceId: owner.workspaceId, refId: loop.latestVersionId })).toHaveLength(1);
    await loops.pause(owner, loop.id);
    expect(await dispatchLoops(repos, loops, new Date(tick.getTime() + 60_000))).toEqual([]);
  });

  it("refuses a run if the activation changed during dispatch, with or without a retry key", async () => {
    const { loops, runs, owner, systemId } = await world();
    const { loop } = await loops.create(owner, { name: "Concurrent", systemId, version: VERSION });
    const start = runs.start.bind(runs);
    const dispatch = vi.spyOn(runs, "start");
    for (const idempotencyKey of ["job-one", undefined]) {
      await loops.activate(owner, loop.id);
      dispatch.mockImplementationOnce(async (ctx, input) => {
        await loops.pause(owner, loop.id);
        return start(ctx, input);
      });
      await expect(loops.startRun(owner, loop.id, { trigger: "manual", idempotencyKey })).rejects.toMatchObject({ code: "conflict" });
    }
    dispatch.mockRestore();
  });

  it("can only tighten a frozen workflow budget", async () => {
    const { loops, owner, systemId } = await world();
    const version = { ...VERSION, rails: { budgets: { maxCostMicros: 5, maxDurationMs: 120_000 } } };
    const { loop } = await loops.create(owner, { name: "Budget", systemId, version });
    await loops.activate(owner, loop.id);
    const run = await loops.startRun(owner, loop.id, { trigger: "manual" });
    expect(gateComplete(run, { costMicros: 6, outcome: "success" }, [])).toMatchObject({ allow: false, code: "budget_cost" });
    expect(effectiveRails({ budgets: { maxCostMicros: 1, maxSteps: 2 } }, version.rails)?.budgets).toMatchObject({
      maxCostMicros: 1, maxDurationMs: 120_000, maxSteps: 2
    });
    expect(await snapshotVersionId(run.snapshot)).toBe(run.versionId);
  });
});

it("measures the exact loop version and does not execute arbitrary sources or accept clipped windows", async () => {
  const { loops, owner, systemId, runs } = await world();
  const rate = { id: "completion", label: "Completion", source: { tool: "measure_loop", path: "$.metrics.completionRate", args: {} },
    direction: "at_least", horizon: "P7D", target: 0.9 };
  const { loop, version } = await loops.create(owner, { name: "Measured", systemId, version: { ...VERSION, measures: [rate, ...VERSION.measures] } });
  await loops.activate(owner, loop.id);
  const start = { trigger: "manual" as const, idempotencyKey: "measure-1", input: "Private question" };
  const run = await loops.startRun(owner, loop.id, start);
  expect((await loops.startRun(owner, loop.id, start)).id).toBe(run.id);
  await expect(loops.startRun(owner, loop.id, { ...start, input: "Another topic" })).rejects.toMatchObject({ code: "idempotency_conflict" });
  const initial = await loops.measure(owner, loop.id);
  expect(initial.metrics.open).toBe(1);
  expect(initial.observations.map((o) => o.state)).toEqual(["pending", "external"]);
  expect(JSON.stringify(initial)).not.toContain("Private question");
  await runs.cancel(owner, run.id);
  const done = await loops.measure(owner, loop.id);
  expect(done.metrics.canceled).toBe(1);
  const closed = { ...done.runs[0], status: "completed" as const, costMicros: 773 };
  const inputs = [closed, { ...closed, version: "foreign" }];
  const okay = loopResults(version, inputs, Date.now());
  expect(okay.count).toBe(1);
  expect(okay.observations[0]).toMatchObject({ state: "met", benchmark: 0.9, observed: 1 });
  expect(loopResults(version, inputs, Date.now(), true).observations[0].state).toBe("partial");
});

it("stops timer dispatch when a sponsor loses admin rights, leaves or rejoins", async () => {
  const { repos, owner, loops, systemId } = await world();
  const version = { ...VERSION, triggers: [{ type: "schedule", cron: "* * * * *", tz: "UTC" }] };
  const { loop } = await loops.create(owner, { name: "Approval lifetime", systemId, version });
  const admin = { ...owner, userId: "usr_sponsor", actorId: "usr_sponsor", role: "Admin" as const };
  await repos.memberships.add(owner.workspaceId, admin.userId, admin.role);
  await loops.activate(admin, loop.id, loop.latestVersionId, { schedules: true });
  const due = new Date(Date.now() + 120_000);
  await repos.memberships.updateRole(owner.workspaceId, admin.userId, "Editor");
  expect(await dispatchLoops(repos, loops, due)).toEqual([{ loopId: loop.id, error: "not_allowed" }]);
  expect((await loops.get(owner, loop.id)).scheduleBlocked).toBe(true);
  await repos.memberships.remove(owner.workspaceId, admin.userId);
  await repos.memberships.add(owner.workspaceId, admin.userId, "Admin");
  expect(await dispatchLoops(repos, loops, due)).toEqual([{ loopId: loop.id, error: "not_allowed" }]);
  expect(await repos.documents.list(LOOP_RUN_KIND, { workspaceId: owner.workspaceId })).toHaveLength(0);
  await loops.activate(owner, loop.id, loop.latestVersionId, { schedules: true });
  expect((await dispatchLoops(repos, loops, due))[0].runId).toBeTruthy();
});
