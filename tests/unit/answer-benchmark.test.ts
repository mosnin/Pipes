// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { convexWorld, localProvider } from "../support/convex-world";
import { assignment, matches, pairedTail, validateBenchmark, type BenchmarkSpec } from "@/domain/cloud/benchmark";
import { benchmarks } from "@/domain/cloud/benchmarks";
import { catalog } from "@/domain/cloud/catalog";
import { compareDecision, evidence, overview, queue } from "@/domain/cloud/overview";
import { projects } from "@/domain/cloud/projects";
import { createRunService } from "@/domain/runs/service";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("fixed reference grading", () => {
  it.each([
    ["text", " a ", "a", true], ["text", "A", "a", false], ["label", "Á", "a\u0301", true],
    ["number", "1.50", "1.5", true], ["number", "0xff", "255", false], ["number", "1e500", "0", false],
    ["number", "1e-999", "0", false], ["number", "9007199254740993", "9007199254740992", false],
    ["json", '{"b":[1,"x"],"a":null}', '{"a":null, "b":[1,"x"]}', true],
    ["json", '{"b":2,"b":1}', '{"b":1}', false], ["json", '{"url":"https://x/"}', '{"url": "https://x/"}', true],
    ["json", "null", "broken", false], ["json", "[1,2]", "[2,1]", false],
    ["json", "[1e999]", "[null]", false], ["json", "[".repeat(40) + "]".repeat(40), "[]", false]
  ] as const)("%s compares %s against %s", (grader, a, b, pass) => {
    expect(matches({ grader }, a, b)).toBe(pass);
  });
  it("uses an absolute tolerance and an exact two-sided comparison", () => {
    expect(matches({ grader: "number", tolerance: 0.5 }, "0.5", "1")).toBe(true);
    expect(matches({ grader: "number", tolerance: 0.5 }, "1001", "1000")).toBe(false);
    expect(pairedTail(0, 0)).toBe(1);
    expect(pairedTail(0, 6)).toBeCloseTo(0.03125);
    expect(pairedTail(4, 1)).toBeCloseTo(0.375);
  });
  it("prevents duplicate inputs, incomplete pairs, unlimited trials and malformed reference answers", () => {
    const spec = { name: "Trial", version: "bp_" + "a".repeat(32), grader: "number", output: "t", repetitions: 1, cases: [{ input: "a", expected: "1" }] };
    expect(() => validateBenchmark({ ...spec, cases: [...spec.cases, ...spec.cases] })).toThrow(/distinct/);
    expect(() => validateBenchmark({ ...spec, baseline: "bp_" + "b".repeat(32) })).toThrow(/baseline/);
    expect(() => validateBenchmark({ ...spec, repetitions: 5, cases: Array.from({ length: 25 }, (_, i) => ({ input: String(i), expected: "1" })) })).toThrow(/120/);
    expect(() => validateBenchmark({ ...spec, cases: [{ input: "a", expected: "" + Infinity }] })).toThrow(/invalid/);
    expect(() => validateBenchmark({ ...spec, grader: "text", tolerance: 0 })).toThrow(/numeric/);
  });
});

async function setup(provider = false) {
  const { repos, owner, other } = provider ? await localProvider() : await convexWorld();
  let clock = Date.now();
  const runtime = { repos, runs: createRunService(repos), now: () => clock++ };
  const library = catalog(runtime);
  const jobs = projects(runtime);
  const tests = benchmarks(runtime);
  async function publish(title: string, effect = "read", publish = true) {
    const draft = await library.draft(owner, { plan: { name: title, goal: "Classify input",
      tasks: [...(effect === "external" ? [{ id: "review", kind: "approval", title: "Check", costMicros: 0, failureRate: 0 }] : []),
        { id: "decide", title, effect, needs: effect === "external" ? ["review"] : [], costMicros: 120, failureRate: 0 }] } });
    if (publish) {
      const simulation = await library.evaluateVersion(owner, draft.id);
      await library.review(owner, draft.id, "publish", simulation.id);
    }
    return draft.id;
  }
  const version = await publish("Revised");
  const spec: BenchmarkSpec = { name: "Case review", version, output: "decide", grader: "label",
    cases: [{ input: "x", expected: "Sensitive reference" }, { input: "y", expected: "No" }], repetitions: 2 };
  async function reviewer() {
    const capabilities = ["systems:design", "systems:read", "runs:read"];
    const mcpTools = ["refine_system", "get_benchmark", "get_system"];
    const token = await repos.agentTokens.create({ workspaceId: owner.workspaceId, createdByUserId: owner.userId,
      name: "Decision reviewer", capabilities: [], mcp: {tools: mcpTools, capabilities},
      tokenHash: "review-" + crypto.randomUUID(), tokenPreview: "review" });
    return { ...owner, actorType: "agent" as const, actorId: token.id, mcpTools, mcpTool: "refine_system", capabilities };
  }
  return { repos, owner, other, library, jobs, tests, publish, spec, reviewer, advance: (ms: number) => { clock += ms; } };
}

it("grades immutable paired trials on the actual Convex write path, excludes trials from live metrics and keeps references private", async () => {
  const { repos, owner, other, jobs, tests, publish, spec } = await setup();
  const input = { ...spec, baseline: await publish("Earlier"), baselineOutput: "decide" };
  const info = await tests.register(owner, input, "suite");
  expect(info).toMatchObject({ cases: 2, repetitions: 2, trials: 8, maxCostMicros: 1920 });
  expect(JSON.stringify(info)).not.toContain("Sensitive reference");
  expect(await tests.register(owner, input, "suite")).toEqual(info);
  await expect(tests.register(owner, { ...input, name: "Other" }, "suite")).rejects.toThrow(/different/);
  expect(await tests.list(other)).toEqual([]);
  await expect(tests.result(other, info.id)).rejects.toThrow(/unavailable/);
  const batch = { benchmark: info.id, start: 0, count: 4, maxCostMicros: info.maxCostMicros };
  await expect(tests.launch(other, batch)).rejects.toThrow(/unavailable/);
  await expect(tests.launch(owner, { ...batch, maxCostMicros: 1 })).rejects.toThrow(/cost/);
  await expect(tests.launch(owner, { ...batch, start: 6 })).rejects.toThrow(/range/);
  const token = await repos.agentTokens.create({ workspaceId: owner.workspaceId, createdByUserId: owner.userId,
    name: "Trial worker", capabilities: ["runs:write", "runs:read"], tokenHash: "trial-test", tokenPreview: "trial" });
  const worker = { ...owner, actorType: "agent" as const, actorId: token.id, capabilities: ["runs:write", "runs:read"] };
  await expect(tests.launch(worker, batch)).rejects.toThrow(/systems:read/);
  await expect(tests.result(worker, info.id)).rejects.toThrow(/systems:read/);
  const dispatcher = { ...worker, capabilities: [...worker.capabilities, "systems:read"] };
  const [a, b] = await Promise.all([tests.launch(dispatcher, batch), tests.launch(owner, batch)]);
  expect(a).toEqual(b);
  expect((await queue(repos, owner, Date.now())).ready).toHaveLength(4);
  expect((await overview(repos, owner)).projects).toHaveLength(4);
  expect((await tests.result(owner, info.id)).trials).toHaveLength(8);
  const c = await tests.launch(owner, { ...batch, start: 4 });
  for (const { slot, project } of [...a.items, ...c.items]) {
    const { baseline, index, repetition } = assignment(info, slot);
    if (slot === 7) {
      await jobs.execute(owner, project, { op: "cancel" }, "stop");
      continue;
    }
    const { work } = await jobs.execute(worker, project, { op: "claim", readOnly: true }, "claim");
    expect(work!.input).toEqual(input.cases[index].input);
    expect(JSON.stringify(work)).not.toContain("Sensitive reference");
    const pass = baseline ? index === 1 : index === 0 || repetition === 1;
    const result = pass ? input.cases[index].expected.toUpperCase() : "incorrect";
    await jobs.execute(worker, project, { op: "report", taskId: work!.taskId, attempt: work!.attempt, success: true,
      result, costMicros: 50, usage: { inputTokens: 8, cachedTokens: 2, outputTokens: 5 } }, "finish");
    if (slot === 1) {
      const partial = await tests.result(owner, info.id);
      expect(partial).toMatchObject({ complete: false, started: 8, closed: 2, candidate: null, comparison: null });
      expect(partial.trials[0]).not.toHaveProperty("pass");
    }
  }
  const result = await tests.result(owner, info.id);
  expect(JSON.stringify(result)).not.toMatch(/Sensitive reference|incorrect/i);
  expect(result).toMatchObject({ complete: true, started: 8, closed: 8, costMicros: 350,
    candidate: { passed: 3, consistent: 1, executionFailures: 1, passAll: { estimate: 0.5 }, counts: [2, 1],
      usage: { receipts: 3, inputTokens: 24, outputTokens: 15, cachedTokens: 6 } },
    baseline: { passed: 2, consistent: 1, counts: [0, 2] }, comparison: { gains: 1, losses: 1, change: 0, p: 1 } });
  expect((await evidence(repos, owner, spec.version)).projects).toBe(0);
  expect((await overview(repos, owner)).projects).toHaveLength(0);
  expect((await queue(repos, owner, Date.now())).ready).toHaveLength(0);
}, 30_000);

it("refuses drafts and external work, and rechecks retirement before every slot", async () => {
  const { owner, tests, publish, spec, library } = await setup();
  for (const version of [await publish("External", "external"), await publish("Private", "read", false)]) {
    await expect(tests.register(owner, { ...spec, version }, "refused")).rejects.toThrow(/published/);
  }
  await expect(tests.register(owner, { ...spec, output: "bogus" }, "bad")).rejects.toThrow(/task/);
  const info = await tests.register(owner, spec, "new");
  const batch = { benchmark: info.id, start: 0, count: 1, maxCostMicros: info.maxCostMicros };
  const before = await tests.launch(owner, batch);
  await library.review(owner, spec.version, "retire");
  expect(await tests.launch(owner, batch)).toEqual(before);
  await expect(tests.launch(owner, { ...batch, start: 1 })).rejects.toThrow(/publish/);
}, 10_000);

it("scores the chosen route, keeps the key private and separates execution failures", async () => {
  const { owner, library, tests, jobs } = await setup();
  const { examples } = await import("@/domain/cloud/plan");
  const draft = await library.draft(owner, { plan: examples["Support routing"] });
  const simulation = await library.evaluateVersion(owner, draft.id);
  await library.review(owner, draft.id, "publish", simulation.id);
  const spec = { name: "Decisions", version: draft.id, grader: "route", output: "triage", repetitions: 1,
    cases: [{ input: "One", expected: "billing" }, { input: "Two", expected: "technical" }, { input: "Three", expected: "unclear" }] };
  await expect(tests.register(owner, { ...spec, output: "reply" }, "invalid")).rejects.toThrow(/decision/);
  await expect(tests.register(owner, { ...spec, output: "policy", grader: "text" }, "skipped")).rejects.toThrow(/every path/);
  await expect(tests.register(owner, { ...spec, cases: [{ input: "One", expected: "unknown" }] }, "invalid")).rejects.toThrow(/declared/);
  const info = await tests.register(owner, spec, "routed");
  const { items } = await tests.launch(owner, { benchmark: info.id, start: 0, count: 3, maxCostMicros: info.maxCostMicros });
  for (const { project, slot } of items) {
    const interim = await tests.result(owner, info.id);
    expect(interim.candidate).toBeNull();
    expect(interim.trials.every((t) => !("pass" in t))).toBe(true);
    if (slot === 2) {
      await jobs.execute(owner, project, { op: "cancel" }, "cancel");
      continue;
    }
    for (let step = 0; step < 3; step++) {
      const { work } = await jobs.execute(owner, project, { op: "claim", readOnly: true }, "claim-" + step);
      expect(work).toBeDefined();
      await jobs.execute(owner, project, { op: "report", success: true, attempt: 1, taskId: work!.taskId, costMicros: 1,
        result: "technical", ...(step === 0 && { route: "billing" }) }, "report-" + step);
    }
  }
  const result = await tests.result(owner, info.id);
  expect(result.candidate).toMatchObject({ passed: 1, executionFailures: 1,
    routes: [{ route: "billing", selected: 2, correct: 1, precision: 0.5, meanCostMicros: 3 }] });
  expect(JSON.stringify(result)).not.toMatch(/technical|unclear|expected|Two|Three/);
}, 30000);

it("replays frozen route answers on Convex and saves the same new draft on every retry", async () => {
  const { owner, other, library, tests, jobs, reviewer } = await setup();
  const original = await library.draft(owner, { plan: { name: "Intake", goal: "Classify", tasks: [
    { id: "route", title: "Choose", routes: ["billing", "support"], costMicros: 12, failureRate: 0 },
    { id: "a", title: "A", needs: ["route"], when: { task: "route", route: "billing" }, failureRate: 0 },
    { id: "b", title: "B", needs: ["route"], when: { task: "route", route: "support" }, failureRate: 0 }
  ] } });
  const simulation = await library.evaluateVersion(owner, original.id);
  await library.review(owner, original.id, "publish", simulation.id);
  const cases = Array.from({ length: 12 }, (_, i) => ({ input: "confidential-case-" + i, expected: i % 2 ? "support" : "billing" }));
  const info = await tests.register(owner, {
    name: "Decisions", version: original.id, grader: "route", output: "route", repetitions: 3, cases
  }, "vote-3");
  await expect(tests.proposePanel(owner, info.id)).rejects.toThrow(/does not support/);
  const batch = { benchmark: info.id, count: 4, maxCostMicros: info.maxCostMicros };
  for (let start = 0; start < info.trials; start += 4) {
    const { items } = await tests.launch(owner, { ...batch, start });
    for (const { project, slot } of items) {
      const { index, repetition } = assignment(info, slot);
      const correct = repetition > 1 || index >= 6;
      const route = (index % 2 === 0) === correct ? "billing" : "support";
      for (let i = 0; i < 2; i++) {
        const { work } = await jobs.execute(owner, project, { op: "claim", readOnly: true }, "claim:" + i);
        expect(work).not.toHaveProperty("expected");
        await jobs.execute(owner, project, {
          op: "report", success: true, taskId: work!.taskId, attempt: 1, result: "Record", costMicros: i ? 2 : 7,
          ...(i === 0 ? { route, usage: { inputTokens: 15, outputTokens: 5 } } : {})
        }, "report:" + i);
      }
    }
  }
  const result = await tests.result(owner, info.id);
  expect(result.voting?.origin).toEqual({ method: "route-votes.v1", task: "route", benchmark: info.id, limit: 3 });
  expect(result.voting?.confirmation?.[1]).toMatchObject({ correct: 6, gains: 3, losses: 0, calls: 15, saved: 3, spend: 105, tokens: 300 });
  expect(JSON.stringify(result)).not.toContain("confidential-case");
  await expect(tests.proposePanel(other, info.id)).rejects.toThrow();
  await expect(tests.proposePanel({ ...owner, actorType: "agent", capabilities: ["systems:write"] }, info.id)).rejects.toThrow(/explicit/);
  const agent = await reviewer();
  await expect(tests.proposePanel({ ...agent, actorId:owner.userId }, info.id)).rejects.toThrow(/access changed/);
  await expect(tests.proposePanel({ ...agent, mcpTool:"get_benchmark" }, info.id)).rejects.toThrow(/access changed/);
  const next = await tests.proposePanel(agent, info.id);
  expect(next.version).toMatchObject({ state: "draft", parent: original.id, voting: result.voting?.origin });
  expect((await tests.proposePanel(owner, info.id)).version.id).toBe(next.version.id);
  expect(next.evaluation.trials).toBe(256);
  expect((await library.version(owner, original.id)).plan.tasks[0].voteLimit).toBeUndefined();
  await expect(jobs.start(owner, next.version.id, "new request", "blocked")).rejects.toThrow(/publish/);
  await library.review(owner, next.version.id, "publish", next.evaluation.id);
  const check = { name: "Compare routes", output: "route", grader: "route", version: next.version.id, baseline: original.id,
    baselineOutput: "route", repetitions: 1, cases: [{ input: "  CONFIDENTIAL-case-２", expected: "billing" }] };
  const reused = await tests.register(owner, check, "repeated");
  expect(reused).not.toHaveProperty("retest");
  expect(await tests.register(owner, check, "repeated")).toEqual(reused);
  const followUp = await tests.result(owner, reused.id);
  expect(followUp.review).toMatchObject({ source: info.id, repeated: 1, duplicates: 0, signal: "overlap" });
  expect(JSON.stringify(followUp)).not.toMatch(/confidential/i);
  await expect(tests.result(other, reused.id)).rejects.toThrow();
  const fresh = await tests.register(owner, { ...check, cases: [{ input: "Different", expected: "billing" }] }, "fresh");
  expect((await tests.result(owner, fresh.id)).review).toMatchObject({ source: info.id, repeated: 0, signal: "pending" });
  const live = await jobs.start(owner, next.version.id, "new request", "approved");
  for (const attempt of [1, 2]) {
    const { work } = await jobs.execute(owner, live.id, { op: "claim", readOnly: true }, "claim" + attempt);
    expect(work).toMatchObject({ taskId: "route", attempt, voteLimit: 3 });
    expect(work).not.toHaveProperty("votes");
    const cmd = { op: "report", taskId: "route", attempt, success: true, result: "All good", costMicros: 9, route: "billing" };
    const ack = await jobs.execute(owner, live.id, cmd, "ack" + attempt);
    expect(ack.change.type).toBe(attempt === 1 ? "vote_recorded" : "completed");
    expect((await jobs.execute(owner, live.id, cmd, "ack" + attempt)).replayed).toBe(true);
  }
  const chosen = await jobs.execute(owner, live.id, { op: "claim" }, "branch");
  expect(chosen.work?.taskId).toBe("a");
}, 60000);

it("lets a person bound test traffic without opening normal work and fences a withdrawn permission", async () => {
  const { owner, other, library, jobs, tests, publish, spec, advance } = await setup();
  const version = await publish("Laboratory", "read", false);
  const report = await library.evaluateVersion(owner, version);
  const grant = { revision: 0, projects: 4 };
  const allow = () => library.review(owner, version, "test", report.id, grant);
  const agent = { ...owner, actorType: "agent" as const, capabilities: ["systems:write", "runs:write", "systems:read", "runs:read"] };
  await expect(library.review(agent, version, "test", report.id, grant)).rejects.toThrow(/person/);
  await expect(library.review(other, version, "test", report.id, grant)).rejects.toThrow();
  await expect(library.review(owner, version, "test", report.id, { ...grant, projects: 121 })).rejects.toThrow(/120/);
  await expect(library.review(owner, version, "test", undefined, grant)).rejects.toThrow(/evaluation/);
  const external = await publish("Effect", "external", false);
  const bad = await library.evaluateVersion(owner, external);
  await expect(library.review(owner, external, "test", bad.id, grant)).rejects.toThrow(/read-only/);
  const v = await allow();
  expect(v).toMatchObject({ state: "testing", testing: { revision: 1, started: 0, limit: 4 } });
  await expect(jobs.start(owner, version, "do work", "outside")).rejects.toThrow(/publish/);
  await expect(tests.register(owner, { ...spec, baseline: version, baselineOutput: "decide" }, "wrong-arm")).rejects.toThrow(/baseline/);
  await expect(tests.register(owner, { ...spec, version, repetitions: 3 }, "too-many")).rejects.toThrow(/allowance/);
  const info = await tests.register(owner, { ...spec, version }, "try");
  expect(info.testing?.revision).toBe(1);
  expect(await tests.register(owner, { ...spec, version }, "try")).toEqual(info);
  expect(info.maxCostMicros).toBe(v.testing!.maxCostMicros);
  await expect(jobs.start(owner, version, "other input", "invalid", { benchmark: info.id, slot: 0, window: 1 })).rejects.toThrow(/registered/);
  const first = { benchmark: info.id, start: 0, count: 1, maxCostMicros: info.maxCostMicros };
  const deliveries = await Promise.all([tests.launch(owner, first), tests.launch(owner, first)]);
  expect(deliveries[0]).toEqual(deliveries[1]);
  expect((await allow()).testing?.started).toBe(1);
  await library.review(owner, version, "retire");
  await expect(tests.launch(owner, { ...first, start: 1 })).rejects.toThrow(/publish/);
  await expect(allow()).rejects.toThrow(/changed/);
  const current = await library.version(owner, version);
  const again = await library.review(owner, version, "test", report.id, { revision: current.rev, projects: 4 });
  expect(again.testing!.revision).toBeGreaterThan(1);
  await expect(tests.launch(owner, { ...first, start: 1 })).rejects.toThrow(/publish/);
  const fresh = await tests.register(owner, { ...spec, version }, "new");
  advance(86_400_000);
  await expect(tests.launch(owner, { ...first, benchmark: fresh.id })).rejects.toThrow(/expired/);
  await expect(tests.register(owner, { ...spec, version }, "late")).rejects.toThrow(/time/);
  expect((await library.version(owner, version)).testing?.started).toBe(0);
  await library.review(owner, version, "publish", report.id);
  await expect(tests.launch(owner, { ...first, benchmark: fresh.id })).rejects.toThrow(/publish/);
  expect((await jobs.start(owner, version, "normal", "normal")).state).toBe("running");
});

it("bounds concurrent trials across tests on the same approval and charges each new slot once", async () => {
  const { owner, library, tests, publish, spec } = await setup();
  const version = await publish("Racing tests", "read", false);
  const evaluation = await library.evaluateVersion(owner, version);
  await library.review(owner, version, "test", evaluation.id, { revision: 0, projects: 2 });
  const suites = await Promise.all(["one", "two"].map((key) => tests.register(owner, { ...spec, version, repetitions: 1 }, key)));
  const launch = (b: typeof suites[0], start: number) => tests.launch(owner, { benchmark: b.id, start, count: 1, maxCostMicros: b.maxCostMicros });
  const calls = suites.flatMap((b) => [0, 1].map((slot) => () => launch(b, slot)));
  await Promise.allSettled(calls.map((run) => run()));
  const second = await Promise.allSettled(calls.map((run) => run()));
  const finished = await Promise.allSettled(calls.map((run) => run()));
  expect(second.filter((r) => r.status === "fulfilled").length).toBeLessThanOrEqual(2);
  expect(finished.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  expect((await library.version(owner, version)).testing?.started).toBe(2);
  expect((await tests.result(owner, suites[0].id)).started + (await tests.result(owner, suites[1].id)).started).toBe(2);
});

for (const mode of ["convex", "local"]) it.skipIf(mode === "local" && process.env.FABRIC1_LOAD !== "local")(
  "derives only a draft from a registered threshold test, compares parent decisions and checks overlap / " + mode, async () => {
  const { invoicePlan, invoiceCases, invoiceThresholds, invoiceChoice } = await import("@/app/preview/invoice-fixture");
  const { repos, owner, other, library, tests, jobs, reviewer } = await setup(mode === "local");
  const v = await library.draft(owner, { plan: invoicePlan });
  await library.review(owner, v.id, "publish", (await library.evaluateVersion(owner, v.id)).id);
  const spec = { name: "Amount checks", version: v.id, grader: "route", output: "threshold", repetitions: 1,
    thresholds: invoiceThresholds, cases: invoiceCases.map((row) => ({ ...row,
      input: JSON.stringify({ ...JSON.parse(row.input), reference: "private ticket" }) })) };
  const info = await tests.register(owner, spec, "amount-1");
  expect(await tests.register(owner, spec, "amount-1")).toEqual(info);
  await expect(tests.register(owner, { ...spec, thresholds: { ...invoiceThresholds, values: [1000] } }, "amount-1")).rejects.toThrow(/different/);
  await expect(tests.proposeDecision(owner, info.id)).rejects.toThrow(/does not support/);
  for (let start = 0; start < info.trials; start += 4) {
    const { items } = await tests.launch(owner, { benchmark: info.id, count: 4, maxCostMicros: info.maxCostMicros, start });
    for (const { project } of items) {
      for (let i = 0; i < 3; i++) {
        const { work } = await jobs.execute(owner, project, { op: "claim", readOnly: true }, "claim:" + i);
        expect(work).toBeDefined();
        if (i === 1) expect(work!.inputs).toEqual([]);
        await jobs.execute(owner, project, {
          op: "report", success: true, taskId: work!.taskId, attempt: 1, result: "Record", costMicros: i ? 2 : 7,
          ...(i === 0 ? { route: invoiceChoice(work!.input), usage: { inputTokens: 15, outputTokens: 5 } } : {})
        }, "report:" + i);
      }
    }
  }
  const analysis = await tests.result(owner, info.id);
  expect(analysis.threshold?.decision).toEqual({ calls: 24, costMicros: 168, tokens: 480 });
  expect(JSON.stringify(analysis)).not.toContain("private ticket");
  const agent = await reviewer();
  await expect(tests.proposeDecision(other, info.id)).rejects.toThrow();
  await expect(tests.proposeDecision({ ...agent, capabilities: ["systems:write", "runs:read"] }, info.id)).rejects.toThrow(/explicit/);
  const next = await tests.proposeDecision(agent, info.id);
  expect(next.version).toMatchObject({ state: "draft", parent: v.id, threshold: analysis.threshold?.origin });
  expect(next.evaluation.trials).toBe(256);
  expect((await tests.proposeDecision(owner, info.id)).version.id).toBe(next.version.id);
  expect((await library.version(owner, v.id)).plan.tasks[0].kind).toBe("agent");
  expect(await compareDecision(repos, { ...agent, mcpTool: "get_system" }, next.version.id)).toMatchObject({ scanned: 0, compared: 0 });
  await expect(compareDecision(repos, other, next.version.id)).rejects.toThrow(/unavailable/);
  await expect(compareDecision(repos, { ...agent, capabilities: ["runs:read", "systems:write"] }, next.version.id)).rejects.toThrow();
  for (let i = 0; i < 3; i++) {
    const request = JSON.stringify({ reference: "sensitive", amount: [998, 1011, undefined][i] });
    const parent = await jobs.start(owner, v.id, request, "parent-" + i);
    for (let step = 0; step < 3; step++) {
      const { work } = await jobs.execute(owner, parent.id, { op: "claim", readOnly: true }, "claim-" + step);
      await jobs.execute(owner, parent.id, { op: "report", taskId: work!.taskId, attempt: 1, success: true,
        costMicros: 10, result: "restricted", ...(step ? {} : { route: invoiceChoice(request) }) }, "report-" + step);
    }
  }
  const snapshot = await compareDecision(repos, owner, next.version.id);
  expect(snapshot).toMatchObject({ same: 1, changed: 1, stopped: 1, scanned: 3, compared: 3, newer: 3, costMicros: 30 });
  expect(snapshot.exceptions).toHaveLength(2);
  expect(JSON.stringify(snapshot)).not.toMatch(/sensitive|restricted|"input":/);
  expect(await compareDecision(repos, owner, next.version.id)).toEqual(snapshot);
  await expect(jobs.start(owner, next.version.id, '{"amount":900}', "pending")).rejects.toThrow(/publish/);
  await library.review(owner, next.version.id, "publish", next.evaluation.id);
  const repeat = await tests.register(owner, { name: "Retest", version: next.version.id, output: "threshold", grader: "route",
    baseline: v.id, baselineOutput: "threshold", repetitions: 1,
    cases: [{ input: '{"reference":"edited","amount":400}', expected: "standard" }] }, "reused");
  expect((await tests.result(owner, repeat.id)).review).toMatchObject({ field: "amount", repeated: 1, signal: "overlap" });
  const project = await jobs.start(owner, next.version.id, '{"amount":1000}', "live");
  expect((await jobs.detail(owner, project.id)).project.work.threshold).toMatchObject({ phase: "done", route: "review", charged: 0 });
}, 90000);

it("keeps case families and human labels private across dispatch and final aggregate agreement",async()=>{
  const {tests,owner,publish,jobs,spec,other}=await setup();
  const input:BenchmarkSpec={...spec,baseline:await publish("Earlier router"),baselineOutput:"decide",
    agreement:{reference:"reviewed",minimum:50},cases:[
      {input:"Order 1",expected:"Private accept",family:"private-group-1"},
      {input:"Order 1 revised",expected:"Private accept",family:"private-group-1"},
      {input:"Order 2",expected:"Private decline",family:"private-group-2"},
      {input:"Order 3",expected:"Private decline",family:"private-group-3"}
    ]};
  const info=await tests.register(owner,input,"grouped");
  const safe=(value:unknown)=>expect(JSON.stringify(value)).not.toMatch(/private-group|private accept|private decline|labelId/i);
  safe(info);
  expect(await tests.register(owner,input,"grouped")).toEqual(info);
  await expect(tests.register(owner,{...input,cases:input.cases.map((row,i)=>i?row:{...row,family:"new-group"})},"grouped")).rejects.toThrow(/different/);
  await expect(tests.result(other,info.id)).rejects.toThrow();
  for(let start=0;start<info.trials;start+=4){
    const batch=await tests.launch(owner,{benchmark:info.id,start,count:4,maxCostMicros:info.maxCostMicros});
    safe(batch);
    expect((await tests.result(owner,info.id)).agreement).toBeUndefined();
    for(const {project,slot} of batch.items){
      const {index,baseline}=assignment(info,slot);
      const {work}=await jobs.execute(owner,project,{op:"claim",readOnly:true},"claim");
      safe(work);
      const result=baseline&&index<2?"Private decline":input.cases[index].expected;
      await jobs.execute(owner,project,{op:"report",taskId:work!.taskId,attempt:work!.attempt,
        success:true,result,costMicros:50},"finish");
    }
  }
  const score=await tests.result(owner,info.id);
  safe(score);
  expect(score.agreement!.all).toMatchObject({
    families:{gains:1,losses:0},cases:{gains:2,losses:0},
    candidate:{observations:8,reliable:3,categories:{kappa:1}},
    baseline:{observations:8,reliable:2,categories:{kappa:0,balanced:.5}}
  });
},60000);
