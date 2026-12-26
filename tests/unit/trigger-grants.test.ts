// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { convexWorld } from "../support/convex-world";
import { createTriggerService, signPayload, TRIGGERS_KIND } from "@/domain/triggers/service";
import { createMockRepositories } from "@/lib/repositories/mock";
import { isSafeOutboundUrl, publicTarget } from "@/domain/triggers/delivery";
import { createRunService } from "@/domain/runs/service";
import { triggerContext } from "@/lib/api/trigger-context";
import type { WorkflowRun } from "@/domain/runs/types";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("guards a launch against access and key rotation in the Convex transaction", async () => {
  const { repos, owner, t, systemId } = await convexWorld();
  const { workspaceId, userId } = owner;
  const triggers = createTriggerService(repos);
  const key = await triggers.rotateWebhookKey(workspaceId, systemId, userId);
  const guard = await triggers.webhookGuard(systemId, key);
  expect(guard?.authority?.userId).toBe(userId);
  const start = (id: string, check: NonNullable<typeof guard>) => repos.documents.commit({
    put: { kind: "grant_test", workspaceId, id, expectedRev: -1, data: { rev: 1 } }, guard: check
  });
  expect((await start("current", guard!)).ok).toBe(true);
  const next = await triggers.rotateWebhookKey(workspaceId, systemId, userId);
  expect((await start("old", guard!)).ok).toBe(false);
  expect(await triggers.verifyWebhookKey(systemId, key)).toBe(false);
  const approval = (await triggers.webhookGuard(systemId, next))!;
  await t.run(async (ctx) => {
    const w = ctx.db.normalizeId("workspaces", workspaceId)!;
    await ctx.db.patch(w, { admetosEndedAt: Date.now() });
  });
  expect((await start("ended", approval)).ok).toBe(false);
  expect(await triggers.verifyWebhookKey(systemId, next)).toBe(false);
  expect(await triggers.view(systemId)).toMatchObject({ webhookBlocked: true });
  expect(await repos.documents.get("grant_test", "ended")).toBeNull();
});

async function world() {
  const repos = createMockRepositories();
  const owner = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
  const { workspaceId } = owner;
  const systemId = (await repos.systems.list(workspaceId))[0].id;
  const manager = "usr_operator";
  await repos.memberships.add(workspaceId, manager, "Editor");
  const triggers = createTriggerService(repos);
  const runs = createRunService(repos);
  return { owner, repos, manager, workspaceId, systemId, triggers, runs };
}

it("records delivery only after success, retries the same minute and preserves concurrent trigger edits", async () => {
  const { repos, systemId, workspaceId, manager, triggers, runs } = await world();
  const entry = await triggers.addSchedule(workspaceId, systemId, { cron: "* * * * *" }, manager);
  const check = new Date(Date.now() + 125000);
  const [a] = await triggers.collectDue(check);
  const [b] = await triggers.collectDue(new Date(check.getTime() + 60_000));
  expect(a.fireAt).toBe(b.fireAt);
  expect(a.schedule.id).toBe(entry.id);
  const ctx = await triggerContext(repos, workspaceId, "schedule:" + entry.id);
  const guard = await triggers.scheduleGuard(a);
  const start = () => runs.start(ctx, { systemId, trigger: "schedule", triggerGuard: guard, idempotencyKey: "sched:" + systemId + ":" + entry.id + ":" + a.fireAt });
  const [one, two] = await Promise.all([start(), start()]);
  expect(one.id).toBe(two.id);
  await triggers.acknowledge([a]);
  expect(await triggers.collectDue(check)).toHaveLength(0);
  const [item] = await triggers.collectDue(new Date(check.getTime() + 60_000));
  const stale = await triggers.scheduleGuard(item);
  await triggers.updateSchedule(workspaceId, systemId, entry.id, { enabled: false });
  await expect(runs.start(ctx, { systemId, trigger: "schedule", triggerGuard: stale })).rejects.toMatchObject({ code: "conflict" });
  await triggers.acknowledge([item]);
  expect((await triggers.read(systemId)).schedules[0]).toMatchObject({ enabled: false, lastFiredAt: a.checkedAt });
});

it("holds old grants after removal and re-invite, keeps keys out of storage and checks before signing", async () => {
  const { repos, owner, systemId, workspaceId, manager, triggers } = await world();
  const send = vi.fn(async (..._args: [string, RequestInit]) => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", send);
  const url = "https://hooks.example.test/delivery";
  const key = await triggers.rotateWebhookKey(workspaceId, systemId, manager);
  const { secret } = await triggers.setOutbound(workspaceId, systemId, { url }, manager);
  const schedule = await triggers.addSchedule(workspaceId, systemId, { cron: "0 9 1 * *" }, manager);
  const persisted = JSON.stringify(await repos.documents.get(TRIGGERS_KIND, systemId));
  expect(secret).toBeTruthy();
  expect(persisted).not.toContain(secret);
  expect(persisted).not.toContain(key);
  const run = { workspaceId, systemId, id: "sample" } as WorkflowRun;
  await triggers.deliver("run.started", run);
  const [, options] = send.mock.calls[0];
  const headers = new Headers(options.headers);
  expect(headers.get("x-pipes-signature")).toBe("sha256=" + signPayload(secret!, String(options.body), headers.get("x-pipes-timestamp")!));
  expect(options.redirect).toBe("error");
  await repos.memberships.remove(workspaceId, manager);
  await repos.memberships.add(workspaceId, manager, "Admin");
  await triggers.deliver("run.started", run);
  expect(send).toHaveBeenCalledTimes(1);
  expect(await triggers.verifyWebhookKey(systemId, key)).toBe(false);
  const item = (await triggers.collectDue(new Date(Date.now() + 40 * 86400000)))[0];
  await expect(triggers.scheduleGuard(item)).rejects.toMatchObject({ code: "not_allowed" });
  const view = await triggers.view(systemId);
  expect(view).toMatchObject({ outboundBlocked: true, webhookBlocked: true, schedules: [{ blocked: true }] });
  expect(JSON.stringify(view)).not.toContain(manager);
  await triggers.updateSchedule(workspaceId, systemId, schedule.id, { enabled: true }, owner.userId);
  expect((await triggers.view(systemId)).schedules[0].blocked).toBe(false);
  const changed = await triggers.setOutbound(workspaceId, systemId, { url }, owner.userId);
  expect(changed.secret).toBeTruthy();
  expect(changed.secret).not.toEqual(secret);
  await triggers.deliver("run.started", run);
  expect(send).toHaveBeenCalledTimes(2);
});

it("limits production delivery to public HTTPS destinations", () => {
  vi.stubEnv("NODE_ENV", "production");
  for (const host of ["127.0.0.1", "192.168.2.1", "10.4.5.6", "169.254.1.1", "100.64.0.1", "fe80::1", "::1", "::ffff:127.0.0.1", "2001:db8::1"]) {
    expect(publicTarget(host), host).toBe(false);
  }
  expect(publicTarget("8.8.8.8")).toBe(true);
  expect(publicTarget("2606:4700:4700::1111")).toBe(true);
  expect(isSafeOutboundUrl("https://hooks.example.com/on-run")).toBe(true);
  for (const url of ["https://localhost", "https://service.local", "https://[::1]/", "http://hooks.example.com", "https://a:b@hooks.example.com/"]) {
    expect(isSafeOutboundUrl(url)).toBe(false);
  }
});
