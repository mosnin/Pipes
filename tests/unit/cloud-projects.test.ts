import { describe, expect, it } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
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
