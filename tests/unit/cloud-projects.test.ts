import { describe, expect, it } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { evidence } from "@/domain/cloud/overview";
import { OUTCOME_KIND } from "@/domain/cloud/kinds";
import { evaluate } from "@/domain/cloud/evaluation";
import { examples, linePlan, planOf, type PlanInput } from "@/domain/cloud/plan";
import { createRunService } from "@/domain/runs/service";
import { createSwitchService } from "@/domain/rails/switches";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { admetosAgent, correctionRepos, person, refundFlow } from "../support/run-corrections";

const worker = { ...admetosAgent, capabilities: [...AGENT_CAPABILITIES] };
const other = { ...worker, actorId: "admetos:second" };
const plan: PlanInput = {
  name: "Check publication", goal: "Check eligibility and publish once",
  tasks: [
    { id: "check", title: "Read the change", costMicros: 20, failureRate: 0 },
    { id: "review", title: "Review", kind: "approval", needs: ["check"], costMicros: 0, failureRate: 0 },
    { id: "ship", title: "Send change", needs: ["review"], costMicros: 50, effect: "external", failureRate: 0 }
  ],
  policy: { budgetMicros: 100, target: 0.8 }
};

function world() {
  let clock = Date.now();
  const { repos, docs, events } = correctionRepos(refundFlow);
  const runs = createRunService(repos);
  const runtime = { repos, runs, now: () => clock };
  const versions = catalog(runtime);
  const jobs = projects(runtime);
  async function publish(input: PlanInput) {
    const draft = await versions.draft(worker, { plan: input });
    const evaluation = await versions.evaluateVersion(worker, draft.id);
    await versions.review(person, draft.id, "publish", evaluation.id);
    return draft;
  }
  async function launch(input = plan) {
    const draft = await publish(input);
    return jobs.start(worker, draft.id, "Change 3", "launch-1");
  }
  return { versions, jobs, publish, launch, repos, runs, events, docs, tick: (ms: number) => { clock += ms; } };
}

describe("fabric system compiler", () => {
  it("compiles parallel branches, joins and a human gate", () => {
    const system = linePlan({ name: "Report", goal: "Prepare", steps: "Read + @critic Challenge\nCombine\napprove: Sign off\nexternal: Publish" });
    expect(system.tasks[1].role).toBe("critic");
    expect(system.tasks[2].needs).toEqual(["t1", "t2"]);
    expect(system.tasks[4].effect).toBe("external");
    expect(() => linePlan({ name: "Unsafe", goal: "external: Send" })).toThrow("approval");
    expect(() => planOf({ ...plan, tasks: [{ id: "self", title: "Recur", needs: ["self"] }] })).toThrow("cycle");
    expect(() => planOf({ ...plan, tasks: [{ id: "a", title: "Need b", needs: ["b"] }] })).toThrow("missing");
    expect(() => planOf({ ...plan, tasks: [{ id: "constructor", title: "Prototype" }] })).toThrow();
  });
  it("balances time and cost rather than spending minutes to save a fraction of a cent", () => {
    const system = planOf(examples["Research review"]);
    const balanced = evaluate(system, { trials: 192 });
    const cheapest = evaluate(system, { trials: 192, objective: "cost" });
    expect(balanced.candidate.p95Ms).toBeLessThan(cheapest.candidate.p95Ms);
    expect(balanced.candidate.passed).toBe(cheapest.candidate.passed);
    expect(balanced.selected.parallelism).toBe(2);
    expect(cheapest.selected.parallelism).toBe(1);
    expect(evaluate({ ...system, policy: { ...system.policy, target: 0, budgetMicros: 0 } }).verdict).toBe("hold");
  });
  it("pairs reproducible cases, retains counterexamples and never edits the control", () => {
    const system = planOf(examples["Research review"]);
    const before = JSON.stringify(system);
    const a = evaluate(system, { seed: 123, trials: 120, rounds: 12 });
    expect(a).toEqual(evaluate(system, { seed: 123, trials: 120, rounds: 12 }));
    expect(a.history.length).toBeGreaterThan(2);
    expect(a.profiles.reduce((sum, group) => sum + group.samples, 0)).toBe(120);
    expect(a.candidate.passed - a.control.passed).toBe(a.gains - a.regressions);
    expect(a.control.passThree).toBeLessThanOrEqual(1);
    expect(JSON.stringify(system)).toBe(before);
    const impossible = evaluate({ ...system, policy: { ...system.policy, budgetMicros: 1 } });
    expect(impossible.verdict).toBe("hold");
    expect(impossible.examples[0].reason).toBe("budget");
    expect(impossible.control.perSuccessMicros).toBeNull();
  });
});

describe("system versions and project dispatch", () => {
  it("separates permission to design, evaluate, review and start", async () => {
    const { versions, jobs } = world();
    const v = await versions.draft(worker, { plan });
    expect((await versions.draft(worker, { plan })).id).toBe(v.id);
    await expect(jobs.start(worker, v.id, "", "key")).rejects.toMatchObject({ code: "release_gate" });
    const test = await versions.evaluateVersion(worker, v.id);
    await expect(versions.review(worker, v.id, "publish", test.id)).rejects.toMatchObject({ code: "not_allowed" });
    const stale = await versions.draft(worker, { plan: { ...plan, name: "Other" } });
    await expect(versions.review(person, stale.id, "publish", test.id)).rejects.toMatchObject({ code: "release_gate" });
    await expect(versions.version({ ...person, workspaceId: "other" }, v.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(versions.version({ ...worker, systemScope: "single" }, v.id)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(versions.draft({ ...worker, capabilities: ["systems:read"] }, { plan })).rejects.toMatchObject({ code: "not_allowed" });
    await versions.review(person, v.id, "publish", test.id);
    const project = await jobs.start(worker, v.id, "A", "one");
    expect((await jobs.start(worker, v.id, "A", "one")).id).toBe(project.id);
    await expect(jobs.start(worker, v.id, "B", "one")).rejects.toMatchObject({ code: "conflict" });
    await versions.review(person, v.id, "retire");
    await expect(jobs.start(worker, v.id, "", "two")).rejects.toMatchObject({ code: "release_gate" });
  });
  it("keeps credential-shaped inputs out of shared work records", async () => {
    const { publish, jobs, versions } = world();
    const credential = "sk-" + "a".repeat(24);
    await expect(versions.draft(person, { plan: { ...plan, goal: credential } })).rejects.toMatchObject({ code: "looks_secret" });
    const version = await publish(plan);
    await expect(jobs.start(person, version.id, credential, "start")).rejects.toMatchObject({ code: "looks_secret" });
    const project = await jobs.start(person, version.id, "public", "start");
    await expect(jobs.execute(person, project.id, { op: "cancel", reason: credential }, "cancel")).rejects.toMatchObject({ code: "looks_secret" });
    await jobs.execute(person, project.id, { op: "cancel" }, "cancel");
    expect((await jobs.execute(person, project.id, { op: "sync" }, "after")).state).toBe("canceled");
  });
  it("awards a single lease under contention, ignores duplicate reports and requires human approval", async () => {
    const { launch, jobs, events, tick } = world();
    const { id } = await launch();
    const claims = await Promise.all(Array.from({ length: 32 }, (_, i) => jobs.execute(worker, id, { op: "claim" }, "take" + i)));
    const winner = claims.findIndex((x) => x.work);
    expect(claims.filter((x) => x.work)).toHaveLength(1);
    const repeat = await jobs.execute(worker, id, { op: "claim" }, "take" + winner);
    expect(repeat.replayed).toBe(true);
    expect(repeat.work?.taskId).toBe("check");
    const report = { op: "report", taskId: "check", attempt: 1, success: true, result: "private output", costMicros: 12 };
    await expect(jobs.execute(other, id, report, "second")).rejects.toMatchObject({ code: "conflict" });
    await expect(jobs.execute(worker, id, { ...report, costMicros: 21 }, "over")).rejects.toMatchObject({ code: "conflict" });
    await jobs.execute(worker, id, report, "done");
    expect((await jobs.execute(worker, id, report, "done")).replayed).toBe(true);
    await expect(jobs.execute(worker, id, { ...report, result: "different" }, "done")).rejects.toMatchObject({ code: "conflict" });
    const decision = { op: "decide", taskId: "review", approve: true, result: "Checked" };
    await expect(jobs.execute(worker, id, decision, "no")).rejects.toMatchObject({ code: "not_allowed" });
    await jobs.execute(person, id, decision, "yes");
    await jobs.execute(other, id, { op: "claim", leaseSeconds: 20 }, "out");
    tick(21000);
    expect((await jobs.execute(worker, id, { op: "claim" }, "another")).work).toBeUndefined();
    const held = await jobs.detail(person, id);
    expect(held.info).toMatchObject({ uncertain: ["ship"], reserved: 50, spent: 12 });
    await expect(jobs.execute(worker, id, { op: "reconcile", outcome: "confirmed", taskId: "ship", attempt: 1, result: "Bad", costMicros: 20 }, "deny")).rejects.toMatchObject({ code: "not_allowed" });
    await jobs.execute(person, id, { op: "reconcile", outcome: "confirmed", taskId: "ship", attempt: 1, result: "Provider receipt", costMicros: 20 }, "verified");
    const end = await jobs.detail(person, id, true);
    expect(end.info).toMatchObject({ state: "completed", spent: 32, reserved: 0 });
    expect(end.events.map((e) => e.rev)).toEqual([6,5,4,3,2,1,0]);
    expect(JSON.stringify(events)).not.toContain("private output");
    expect(JSON.stringify(events)).not.toContain("Change 3");
  });
  it("expires a stale read attempt, charges the ceiling, and fences an old worker", async () => {
    const { launch, jobs, tick } = world();
    const { id } = await launch();
    await jobs.execute(worker, id, { op: "claim", leaseSeconds: 15 }, "take");
    tick(16000);
    const next = await jobs.execute(other, id, { op: "claim" }, "take");
    expect(next.work?.attempt).toBe(2);
    expect((await jobs.detail(person, id)).info).toMatchObject({ spent: 20, reserved: 20 });
    await expect(jobs.execute(worker, id, { op: "renew", taskId: "check", attempt: 1 }, "late")).rejects.toMatchObject({ code: "conflict" });
    await jobs.execute(person, id, { op: "pause" }, "stop");
    await expect(jobs.execute(worker, id, { op: "claim" }, "after-stop")).rejects.toMatchObject({ code: "conflict" });
    await jobs.execute(person, id, { op: "resume" }, "go");
    tick(4_000_000);
    expect((await jobs.execute(worker, id, { op: "sync" }, "sync")).state).toBe("failed");
  });
  it("blocks dispatch under a workspace kill switch", async () => {
    const { jobs, repos, launch } = world();
    const { id } = await launch();
    await createSwitchService(repos).set("wks", { scope: "workspace", targetId: "wks", mode: "pause", setBy: person.userId });
    await expect(jobs.execute(worker, id, { op: "claim" }, "take")).rejects.toMatchObject({ code: "kill_switch" });
  });
  it("pins a native workflow, gates its reported cost and syncs its terminal outcome", async () => {
    const { launch, jobs, runs } = world();
    const { id } = await launch({ name: "Embedded", goal: "Run the pinned procedure", tasks: [{ id: "run", kind: "workflow", workflowId: "sys", title: "Refund", failureRate: 0, costMicros: 10 }] });
    const claimed = await jobs.execute(worker, id, { op: "claim" }, "take");
    const runId = claimed.work!.runId!;
    expect((await jobs.execute(worker, id, { op: "claim" }, "take")).work!.runId).toBe(runId);
    expect((await runs.get(person, runId)).project).toMatchObject({ id, taskId: "run", maxCostMicros: 10 });
    await jobs.execute(person, id, { op: "pause" }, "pause");
    await expect(runs.complete(worker, runId, { nodeId: "in" })).rejects.toMatchObject({ code: "conflict" });
    await jobs.execute(person, id, { op: "resume" }, "go");
    await expect(runs.complete(worker, runId, { nodeId: "in", costMicros: 15 })).rejects.toMatchObject({ code: "budget_cost" });
    await runs.complete(worker, runId, { nodeId: "in", costMicros: 5 });
    await runs.complete(worker, runId, { nodeId: "pay", costMicros: 4 });
    await jobs.execute(worker, id, { op: "sync" }, "sync");
    expect((await jobs.detail(person, id)).info).toMatchObject({ state: "completed", spent: 9 });
  });
});

describe("goal-directed composition", () => {
  it("composes by value, never drops review, and confirms separately", async () => {
    const { versions, publish } = world();
    const child = await publish(plan);
    const prior = { name: "Release", goal: "Verify the release", systems: [child.id], depth: 2, trials: 192, seed: 91 };
    const designed = await versions.design(worker, prior);
    const { id } = designed.version;
    const v = await versions.version(person, id);
    expect(v.sources).toEqual([child.id]);
    expect(v.study?.inputs[0]).toMatchObject({ name: plan.name, tasks: 3 });
    expect(v.study?.candidates).toHaveLength(3);
    expect(v.plan.tasks.filter((t) => t.kind === "approval")).toHaveLength(2);
    const external = v.plan.tasks.find((t) => t.effect === "external")!;
    expect(v.plan.tasks.find((t) => external.needs.includes(t.id))?.kind).toBe("approval");
    expect(v.state).toBe("draft");
    const assessment = await versions.report(worker, designed.evaluation.id);
    expect(assessment.report.seed).not.toEqual(prior.seed);
    expect(assessment.report.trials).toEqual(192);
    expect((await versions.design(worker, prior)).version.id).toBe(id);
    await expect(versions.review(worker, id, "publish", assessment.id)).rejects.toMatchObject({ code: "not_allowed" });
    await versions.review(person, child.id, "retire");
    await expect(versions.design(worker, prior)).rejects.toThrow("published");
    expect((await versions.version(person, id)).plan).toEqual(v.plan);
  });

  it("reuses a reviewed workflow revision without repinning it to the current draft", async () => {
    const { versions, publish, runs } = world();
    const v = await publish({ name: "Nested", goal: "Handle a refund",
      tasks: [{ id: "run", kind: "workflow", workflowId: "sys", title: "Refund", failureRate: 0 }] });
    const original = await versions.version(worker, v.id);
    runs.snapshot = async () => { throw new Error("must not read live graph"); };
    const composed = await versions.design(worker, { name: "Before release", goal: "Refund", systems: [v.id] });
    const expanded = await versions.version(worker, composed.version.id);
    expect(expanded.pins).toEqual(original.pins);
    expect((await versions.pin(worker, expanded, "sys")).versionId).toBe(original.pins.sys);
    await expect(versions.design({ ...worker, workspaceId: "another" }, { name: "x", goal: "x", systems: [v.id] })).rejects.toMatchObject({ code: "not_found" });
  });

  it("keeps independent answers out of work packets and rejects invalid scheduling dependencies", async () => {
    const { versions, jobs } = world();
    const spec = { name: "Check", goal: "Check", checks: ["One","Two"], depth: 0, policy: { parallelism: 1, target: 0.6 } };
    const { version, evaluation } = await versions.design(worker, spec);
    await versions.review(person, version.id, "publish", evaluation.id);
    const p = await jobs.start(worker, version.id, "", "check");
    for (const id of ["scope", "check1"]) {
      await jobs.execute(worker, p.id, { op: "claim", taskId: id }, "claim-" + id);
      await jobs.execute(worker, p.id, { op: "report", taskId: id, attempt: 1, result: id + "-output", costMicros: 0, success: true }, "done-" + id);
    }
    const next = await jobs.execute(worker, p.id, { op: "claim", taskId: "check2" }, "next");
    expect(next.work?.inputs).toEqual([{ id: "scope", output: "scope-output" }]);
    expect(() => planOf({ ...plan, tasks: [{ id: "a", title: "A", waitOnly: ["b"] }] })).toThrow("barriers");
    await expect(versions.design(worker, { ...spec, depth: 4 })).rejects.toThrow();
  });
});

describe("version outcomes", () => {
  it("records one private human grade, excludes cancellations, freezes run time and limits analytics to this workspace", async () => {
    const { jobs, publish, repos, tick, events } = world();
    const v = await publish({ ...plan, tasks: [plan.tasks[0]], policy: { ...plan.policy, attempts: 2 } });
    const read = () => evidence(repos, person, v.id);
    const { id } = await jobs.start(worker, v.id, "Private subject", "one");
    const grade = { op: "assess", outcome: "accepted", notes: "Private rationale" };
    await expect(jobs.execute(person, id, grade, "before")).rejects.toMatchObject({ code: "conflict" });
    expect((await read()).reliability).toBeNull();
    await jobs.execute(worker, id, { op: "claim" }, "claim");
    tick(101);
    const report = { op: "report", taskId: "check", success: false, result: "Private output", costMicros: 15, attempt: 1,
      usage: { inputTokens: 150, outputTokens: 32, cachedTokens: 50 } };
    await expect(jobs.execute(worker, id, { ...report, usage: { ...report.usage, cachedTokens: 200 } }, "bad")).rejects.toThrow();
    await jobs.execute(worker, id, report, "retry");
    await jobs.execute(worker, id, report, "retry");
    await jobs.execute(worker, id, { op: "claim" }, "again");
    tick(83);
    await jobs.execute(worker, id, { ...report, success: true, attempt: 2 }, "finish");
    tick(999999);
    await expect(jobs.execute(worker, id, grade, "bot")).rejects.toMatchObject({ code: "not_allowed" });
    const race = await Promise.allSettled([jobs.execute(person, id, grade, "first"), jobs.execute(person, id, grade, "second")]);
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const canceled = await jobs.start(worker, v.id, "", "canceled");
    await jobs.execute(person, canceled.id, { op: "cancel" }, "stop");
    const summary = await read();
    expect(summary).toMatchObject({ projects: 2, canceled: 1, completed: 1, failed: 0, reliability: { estimate: 1 }, meanCostMicros: 30,
      usage: { receipts: 2, inputTokens: 300, outputTokens: 64, cachedTokens: 100 }, attempts: 2,
      p95Ms: 184, reviews: { graded: 1, accepted: 1, independent: 1, independentAcceptance: { estimate: 1 } },
      tasks: [{ seen: 1, retried: 1, p50Ms: 184 }] });
    expect(summary.forecast?.report).toBeTruthy();
    expect(JSON.stringify([summary, events, await repos.documents.list(OUTCOME_KIND, { workspaceId: person.workspaceId })])).not.toMatch(/Private/);
    expect(events.find((e) => e.data?.transition === "assessed")?.data).toMatchObject({ elapsedMs: 184, independent: true, outcome: "accepted" });
    await expect(evidence(repos, { ...person, workspaceId: "different" }, v.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(evidence(repos, { ...worker, capabilities: ["systems:read"] }, v.id)).rejects.toMatchObject({ code: "not_allowed" });
  });

  it("does not represent team grades as independent or omit failed projects", async () => {
    const { jobs, publish, repos } = world();
    const v = await publish({ ...plan, tasks: [plan.tasks[0]], policy: { ...plan.policy, attempts: 1 } });
    for (const success of [false, true]) {
      const { id } = await jobs.start(person, v.id, "", String(success));
      await jobs.execute(worker, id, { op: "claim" }, "claim");
      await jobs.execute(worker, id, { op: "report", taskId: "check", attempt: 1, result: "Receipt", success, costMicros: 10 }, "done");
      if (success) await jobs.execute(person, id, { op: "assess", outcome: "unsafe", notes: "Incorrect record." }, "review");
    }
    expect(await evidence(repos, worker, v.id)).toMatchObject({ projects: 2, failed: 1, reliability: { estimate: 0.5 }, costPerCompletionMicros: 20,
      tasks: [{ seen: 2, failed: 1 }], reviews: { graded: 1, unsafe: 1, independent: 0, independentAcceptance: null } });
  });
});

it("a read-only claim never starts an external effect or a child run even with a matching task id", async () => {
  const { jobs, launch, versions } = world();
  const { id } = await launch();
  await jobs.execute(worker, id, { op: "claim", readOnly: true }, "take");
  await jobs.execute(worker, id, { op: "report", taskId: "check", attempt: 1, success: true, costMicros: 1, result: "ok" }, "report");
  await jobs.execute(person, id, { op: "decide", taskId: "review", approve: true, result: "confirmed" }, "gate");
  const blocked = await jobs.execute(worker, id, { op: "claim", taskId: "ship", readOnly: true }, "blocked");
  expect(blocked.change.type).toBe("idle");
  const draft = await versions.draft(worker, { plan: { ...plan, tasks: [{ id: "child", kind: "workflow",
    workflowId: "sys", title: "Read workflow", failureRate: 0, costMicros: 10 }] } });
  const evaluation = await versions.evaluateVersion(worker, draft.id);
  await versions.review(person, draft.id, "publish", evaluation.id);
  const project = await jobs.start(worker, draft.id, "", "child-start");
  const result = await jobs.execute(worker, project.id, { op: "claim", taskId: "child", readOnly: true }, "read-offer");
  expect(result.change.type).toBe("idle");
});

describe("assembled releases", () => {
  it("checks the workspace and write grant for every composition, and preserves an already frozen release", async () => {
    const { versions, publish, jobs } = world();
    const source = await publish(plan);
    const assembly = {
      name: "Two publications", goal: "Review and publish each change.",
      wiring: { parts: [{id:"a",version:source.id},{id:"b",version:source.id}], links:[{from:"a",to:"b",mode:"wait"}] }
    };
    await expect(versions.combine({...worker,workspaceId:"unrelated"}, assembly)).rejects.toMatchObject({code:"not_found"});
    await expect(versions.combine({...worker,capabilities:["systems:read"]}, assembly)).rejects.toMatchObject({code:"not_allowed"});
    await expect(versions.combine({...person,role:"Viewer"}, assembly)).rejects.toThrow();
    const v = await versions.combine(worker, assembly);
    expect(v.sources).toEqual([source.id]);
    expect(v.plan.tasks.filter(t=>t.kind==="approval")).toHaveLength(2);
    expect(v.plan.tasks.filter(t=>t.effect==="external")).toHaveLength(2);
    expect(v.hierarchy?.frames.map(f=>f.path)).toEqual(["a","b"]);
    await expect(jobs.start(worker, v.id, "Change 1", "nested-before")).rejects.toThrow();
    const assessment = await versions.evaluateVersion(worker,v.id);
    await expect(versions.review(worker, v.id, "publish", assessment.id)).rejects.toMatchObject({code:"not_allowed"});
    await versions.review(person, v.id, "publish", assessment.id);
    await versions.review(person, source.id, "retire");
    await expect(versions.combine(worker, assembly, v.id)).rejects.toThrow("published");
    const launched = await jobs.start(worker,v.id,"Change 2","nested-after");
    const project = await jobs.detail(person,launched.id);
    expect(project.hierarchy).toEqual(v.hierarchy);
    expect(project.info.ready).toEqual(["part1_t1"]);
  });
});
