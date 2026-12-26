// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { EVENT_KIND, PROJECT_KIND, RECEIPT_KIND } from "@/domain/cloud/kinds";
import { CLOUD_LIMITS, examples, type PlanInput } from "@/domain/cloud/plan";
import { createRunService } from "@/domain/runs/service";
import { correctionRepos, person, refundFlow } from "../support/run-corrections";
import * as transport from "@/lib/convex/httpClient";
import { createConvexRepositories } from "@/lib/repositories/convex";
import { convexWorld } from "../support/convex-world";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const width = CLOUD_LIMITS.concurrency;
const ids = Array.from({ length: width }, (_, i) => i);
const plan: PlanInput = {
  name: "Regional checks", goal: "Read, summarize, validate, and combine independent samples",
  tasks: Array.from({ length: CLOUD_LIMITS.tasks }, (_, i) => ({
    id: "t" + i, title: "Check " + i, role: "Reviewer", failureRate: 0, costMicros: 10,
    needs: i < width ? [] : ["t" + (i - width)]
  })),
  policy: { parallelism: width, attempts: 2, budgetMicros: 1280 }
};

// Explicit opt-in against an empty, disposable local deployment only. Never use a hosted project.
async function localProvider() {
  if (process.env.CONVEX_URL !== "http://127.0.0.1:3210") throw new Error("Use a disposable loopback Convex server.");
  const repos = createConvexRepositories();
  const externalId = "synthetic-" + crypto.randomUUID();
  const user = await repos.users.provision({ externalId, email: externalId + "@example.test", name: "Load fixture" });
  return { repos, owner: { ...user, plan: "Builder" as const } };
}

for (const adapter of ["memory", "convex", "local"]) {
  it.skipIf(adapter === "local" ? process.env.FABRIC1_LOAD !== "local" : adapter === "convex" && !process.env.FABRIC1_LOAD)("completes 128 tasks over 32 concurrent worker identities on " + adapter, async () => {
    const { repos, owner } = adapter === "local" ? await localProvider() : adapter === "convex" ? await convexWorld() : { ...correctionRepos(refundFlow), owner: person };
    const runtime = { repos, runs: createRunService(repos), now: Date.now };
    const library = catalog(runtime);
    const draft = await library.draft(owner, { plan });
    const report = await library.evaluateVersion(owner, draft.id, { trials: 48, rounds: 1 });
    await library.review(owner, draft.id, "publish", report.id);
    const jobs = projects(runtime);
    const { id } = await jobs.start(owner, draft.id, "Synthetic", "start");
    let collisions = 0;
    let commits = 0;
    const save = repos.documents.commit.bind(repos.documents);
    repos.documents.commit = async (input) => {
      // Model a network turn between reading and committing a revision, even on the fast adapter.
      if (adapter === "memory") await new Promise<void>((resolve) => setImmediate(resolve));
      const result = await save(input);
      if (input.put.kind === PROJECT_KIND) {
        if (!result.ok) collisions++;
        commits++;
      }
      return result;
    };
    // Keep provisioning separate from the measured 32-way burst. A fresh local
    // instance has a one-second function budget when compiling its initial token writes.
    const workers = [];
    for (const i of ids) {
      const capabilities = ["runs:read", "runs:write"];
      const actorId = adapter !== "memory" ? (await repos.agentTokens.create({ workspaceId: owner.workspaceId, createdByUserId: owner.userId,
        name: "Reviewer " + i, capabilities, tokenHash: "simulated-" + crypto.randomUUID(), tokenPreview: "test" })).id : "worker-" + i;
      workers.push({ ...owner, actorType: "agent" as const, actorId, capabilities });
    }
    function meter() {
      const client = transport.getConvexHttpClient();
      vi.spyOn(transport, "getConvexHttpClient").mockReturnValue(client);
      const calls = vi.spyOn(client, "mutation");
      return () => calls.mock.calls.flatMap(([, args]) => "items" in args && Array.isArray(args.items) ? [args.items.length] : []);
    }
    const batches = adapter === "memory" ? () => [] : meter();
    const begin = performance.now();
    const samples: number[] = [];
    const taskIds = new Set<string>();
    let failures = 0;
    let round = 0;
    while (taskIds.size < CLOUD_LIMITS.tasks && ++round <= 20) {
      const activity = await Promise.all(workers.map(async (agent) => {
        const start = performance.now();
        try {
          const message = await projects(runtime).execute(agent, id, { op: "claim", role: "Reviewer" }, "claim-" + round);
          return { work: message.work, agent };
        } catch (error) {
          if (!(error instanceof Error) || !error.message.includes("Dispatch is busy")) throw error;
          failures++;
          return { agent, work: undefined };
        } finally { samples.push(performance.now() - start); }
      }));
      const live = activity.filter((a) => !!a.work);
      if (process.env.FABRIC1_LOAD) console.log(adapter, { round, acquired: live.length, failures, commits, collisions });
      const status = await jobs.detail(owner, id);
      expect(status.info.active).toBe(live.length);
      expect(status.info.remaining).toBeGreaterThanOrEqual(0);
      await Promise.all(live.map(async ({ agent, work }) => {
        const { taskId, attempt } = work!;
        expect(taskIds.has(taskId)).toBe(false);
        taskIds.add(taskId);
        const start = performance.now();
        const command = { op: "report", taskId, attempt, success: true, costMicros: 7,
          result: "ok-" + taskId, usage: { inputTokens: 12, outputTokens: 3 } };
        for (let retry = 0; ; retry++) {
          try {
            await projects(runtime).execute(agent, id, command, "result-" + taskId);
            break;
          } catch (error) {
            if (retry > 4 || !(error instanceof Error) || !error.message.includes("Dispatch is busy")) throw error;
            failures++;
          }
        }
        samples.push(performance.now() - start);
      }));
    }
    const elapsed = Math.round(performance.now() - begin);
    const p95 = Math.round(samples.sort((a, b) => a - b)[Math.floor(0.95 * samples.length)]);
    const sizes = batches();
    const commands = sizes.reduce((sum, value) => sum + value, 0);
    if (process.env.FABRIC1_LOAD) console.log(JSON.stringify({ adapter, elapsed, p95, round, commands, batches: sizes.length, commits, collisions, failures, done: taskIds.size }));
    const final = await jobs.detail(owner, id);
    expect(final.info).toMatchObject({ state: "completed", completed: 128, active: 0, spent: 896, rev: 256 });
    expect(await repos.documents.list(EVENT_KIND, { workspaceId: owner.workspaceId, refId: id })).toHaveLength(257);
    expect(await repos.documents.list(RECEIPT_KIND, { workspaceId: owner.workspaceId, refId: id })).toHaveLength(256);
    if (adapter !== "memory") {
      expect(commands).toBe(256);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(8);
    }
    expect(failures).toBe(0);
    expect(round).toBe(4);
  }, 90000);
}

it.skipIf(process.env.FABRIC1_LOAD !== "local")("routes once on an upstream result across concurrent retries on local Convex", async () => {
  const { repos, owner } = await localProvider();
  const runtime = { repos, runs: createRunService(repos), now: Date.now };
  const library = catalog(runtime);
  const source = examples["Invoice policy"];
  const [threshold, ...tasks] = source.tasks;
  const draft = await library.draft(owner, { plan: { ...source, tasks: [
    { id: "extract", title: "Extract whole dollars", role: "Reader", failureRate: 0 },
    { ...threshold, needs: ["extract"], rule: { ...threshold.rule, source: "extract" } },
    ...tasks
  ] } });
  const report = await library.evaluateVersion(owner, draft.id, { trials: 64, rounds: 1 });
  await library.review(owner, draft.id, "publish", report.id);
  const jobs = projects(runtime);
  for (const [input, branch] of [['{"amount":1000}', "review"], ['{"amount":999}', "standard"], ['{"amount":"999"}', ""]]) {
    const { id } = await jobs.start(owner, draft.id, "Synthetic input", "field-" + (branch || "stop"));
    const { work } = await jobs.execute(owner, id, { op: "claim", role: "Reader" }, "first");
    const done = { op: "report", taskId: "extract", attempt: work!.attempt, result: input, costMicros: 10, success: true };
    const receipts = await Promise.all(Array.from({ length: 8 }, () => jobs.execute(owner, id, done, "report")));
    expect(receipts.filter((r) => !r.replayed)).toHaveLength(1);
    for (const receipt of receipts) expect(receipt).toEqual({ ...receipts[0], replayed: receipt.replayed });
    const { info, project } = await jobs.detail(owner, id);
    expect(info).toMatchObject({ state: branch ? "running" : "failed", rev: 2, spent: 10, ready: branch ? [branch] : [] });
    expect(project.work.threshold).toMatchObject({ phase: branch ? "done" : "failed", charged: 0, attempt: 0 });
    expect(project.work.threshold.route).toBe(branch || undefined);
    const logs = await repos.documents.list(EVENT_KIND, { workspaceId: owner.workspaceId, refId: id });
    expect(logs).toHaveLength(3);
    expect(JSON.stringify(logs)).not.toContain("amount");
    const records = await repos.documents.list(RECEIPT_KIND, { workspaceId: owner.workspaceId, refId: id });
    expect(records).toHaveLength(2);
  }
}, 45000);
