// @vitest-environment node
import { expect, it } from "vitest";
import { planOf, examples, type PlanInput, type TaskInput } from "@/domain/cloud/plan";
import { pathsOf } from "@/domain/cloud/paths";
import { startProject, status, type Command } from "@/domain/cloud/runtime";
import { applyCommand } from "@/domain/cloud/transaction";
import { packet } from "@/domain/cloud/records";
import { projects } from "@/domain/cloud/projects";
import { catalog } from "@/domain/cloud/catalog";
import { compose } from "@/domain/cloud/synthesis";
import { evaluate } from "@/domain/cloud/evaluation";
import { createRunService } from "@/domain/runs/service";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { admetosAgent, correctionRepos, person, refundFlow } from "../support/run-corrections";

const worker = { ...admetosAgent, capabilities: [...AGENT_CAPABILITIES] };
const base = examples["Support routing"];
function fixture() {
  const { repos } = correctionRepos(refundFlow);
  const runtime = { repos, runs: createRunService(repos), now: Date.now };
  return { versions: catalog(runtime), jobs: projects(runtime) };
}
const task = (id: string, needs: string[] = [], args: Partial<TaskInput> = {}): TaskInput =>
  ({ id, title: id, needs, failureRate: 0, costMicros: 1, ...args });

it("only explores reachable nested choices and guards dependencies and effects", () => {
  const nested: PlanInput = { ...base, tasks: [
    task("region", [], { routes: ["domestic", "abroad"] }),
    task("local", ["region"], { when: { task: "region", route: "domestic" } }),
    task("review", ["region"], { when: { task: "region", route: "abroad" }, routes: ["clear", "hold"] }),
    task("clear", ["review"], { when: { task: "review", route: "clear" } }),
    task("hold", ["review"], { when: { task: "review", route: "hold" } }),
    task("answer", ["local", "clear", "hold"], { merge: ["local", "clear", "hold"] })
  ] };
  const paths = pathsOf(planOf(nested));
  expect(paths.map((p) => p.decisions.map((d) => d.route))).toEqual([["domestic"], ["abroad", "clear"], ["abroad", "hold"]]);
  expect(paths[0].skipped).toEqual(["review", "clear", "hold"]);
  const more = (...tasks: TaskInput[]) => planOf({ ...nested, tasks: [...nested.tasks, ...tasks] });
  expect(() => more(task("impossible", ["clear", "hold"]))).toThrow(/No path/);
  expect(() => more(task("both", ["region", "local"], { merge: ["region", "local"] }))).toThrow(/Competing/);
  expect(() => more(task("guard", ["region"], { when: { task: "answer", route: "clear" } }))).toThrow(/direct dependency/);
  expect(() => more(task("orphan", [], { routes: ["one", "two"] }))).toThrow(/every route/);
  expect(() => more(task("duplicate", [], { routes: ["one", "one"] }))).toThrow(/distinct route/);
  expect(() => more(task("illegal", [], { kind: "approval", routes: ["one", "two"] }))).toThrow(/read-only/);
  expect(() => more(task("permission", ["local"], { kind: "approval" }),
    task("write", ["permission", "clear", "hold"], { merge: ["permission", "clear", "hold"], effect: "external" }))).toThrow(/human approval/);
});

it("bounds the complete state space and executes every path without inactive work", () => {
  const stages = (n: number) => planOf({ ...base, tasks: Array.from({ length: n }, (_, i) => [
    task("choose" + i, i === 0 ? [] : ["end" + (i - 1)], { routes: ["left", "right"] }),
    ...["left", "right"].map((route) => task(route + i, ["choose" + i], { when: { task: "choose" + i, route } })),
    task("end" + i, ["left" + i, "right" + i], { merge: ["left" + i, "right" + i] })
  ]).flat() });
  expect(() => stages(6)).toThrow(/32 reachable/);
  const plan = stages(5);
  const paths = pathsOf(plan);
  expect(paths).toHaveLength(32);
  const actor = { id: "a", type: "agent" as const };
  for (const path of paths) {
    const clock = { actor, at: 1, plan };
    const p = startProject({ id: "p", input: "X", version: "v" }, clock);
    const submit = (cmd: Command) => applyCommand(p, cmd, clock, []);
    const done = [];
    for (let i = 0; i < plan.tasks.length && p.state === "running"; i++) {
      const claim = submit({ op: "claim", leaseSeconds: 120 });
      const taskId = claim.taskId!;
      const assigned = packet(p, plan, taskId);
      expect(assigned.inputs).toHaveLength(i === 0 ? 0 : 1);
      expect(path.skipped).not.toContain(taskId);
      const route = path.decisions.find((r) => r.task === taskId)?.route;
      submit({ op: "report", taskId, attempt: 1, success: true, result: "OK", costMicros: 1, ...(route && { route }) });
      done.push(taskId);
    }
    expect(p.state).toBe("completed");
    expect(done).toHaveLength(15);
    expect(status(p, plan, 1)).toMatchObject({ completed: 15, skipped: 5, spent: 15, reserved: 0 });
  }
  const r = evaluate(plan, { rounds: 2 });
  expect(r.byPath).toHaveLength(32);
  expect(r.byPath?.every((p) => p.control.costMicros === 15 && p.control.meets)).toBe(true);
});

it("requires explicit decisions, preserves deduplication, uses the selected output only, and remaps references on reuse", async () => {
  const { versions, jobs } = fixture();
  const v = await versions.draft(worker, { plan: base });
  const score = await versions.evaluateVersion(worker, v.id);
  const reviewed = await versions.review(person, v.id, "publish", score.id);
  const { id } = await jobs.start(worker, reviewed.id, "Invoice", "start");
  const take = () => jobs.execute(worker, id, { op: "claim", readOnly: true }, crypto.randomUUID());
  const result = (taskId: string, route?: string) => ({
    op: "report", taskId, route, attempt: 1, success: true, costMicros: 33, result: "evidence for " + taskId
  });
  expect((await take()).work?.routes).toEqual(["billing", "technical", "unclear"]);
  for (const route of [undefined, "undeclared"]) {
    await expect(jobs.execute(worker, id, result("triage", route), "branch")).rejects.toMatchObject({ code: "conflict" });
  }
  const decision = result("triage", "billing");
  await jobs.execute(worker, id, decision, "branch");
  expect((await jobs.execute(worker, id, decision, "branch")).replayed).toBe(true);
  await expect(jobs.execute(worker, id, result("triage", "unclear"), "branch")).rejects.toThrow();
  expect((await take()).work).toMatchObject({ taskId: "policy", inputs: [{ id: "triage", route: "billing" }] });
  await jobs.execute(worker, id, result("policy"), "work");
  const last = await take();
  expect(last.work?.inputs).toEqual([{ id: "policy", output: "evidence for policy" }]);
  expect((await jobs.execute(worker, id, result("reply"), "end")).state).toBe("completed");
  const detail = await jobs.detail(person, id);
  expect(detail.info).toMatchObject({ spent: 99, skipped: 2, completed: 3 });
  expect(detail.project.work.diagnose).toMatchObject({ phase: "skipped", attempt: 0, charged: 0 });
  const expansion = compose({ name: "Service", goal: "Respond", systems: [v.id], trials: 48 }, [await versions.version(person, v.id)]);
  expect(pathsOf(expansion.plan)).toHaveLength(3);
});

it("holds a failing path even when the aggregate clears the selected target", async () => {
  const { versions } = fixture();
  const input = { ...base, policy: { target: 0.45 },
    tasks: base.tasks.map((t) => ({ ...t, failureRate: Number(t.id === "clarify") })) };
  const version = await versions.draft(worker, { plan: input });
  const report = await versions.evaluateVersion(worker, version.id, { trials: 256 });
  expect(report.report.control.interval.lower).toBeGreaterThan(0.45);
  expect(report.report.byPath?.map((p) => p.control.meets)).toEqual([true, true, false]);
  expect(report.report.verdict).toBe("hold");
  await expect(versions.review(person, version.id, "publish", report.id)).rejects.toMatchObject({ code: "release_gate" });
});
