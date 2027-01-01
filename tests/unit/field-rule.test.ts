// @vitest-environment node
import { expect, it } from "vitest";
import { examples, planOf, type Plan, type TaskInput } from "@/domain/cloud/plan";
import { checkedJson, decide, type Rule } from "@/domain/cloud/rule";
import { startProject, status, type Change, type Command } from "@/domain/cloud/runtime";
import { applyCommand } from "@/domain/cloud/transaction";
import { outcomeOf } from "@/domain/cloud/evidence";
import { evaluate } from "@/domain/cloud/evaluation";
import { eligibleOutputs, observeTrial } from "@/domain/cloud/benchmark";
import { panelPlan } from "@/domain/cloud/vote-study";
import { branch } from "@/domain/cloud/branch";

const invoice = planOf(examples["Invoice policy"]);
const rule = invoice.tasks[0].rule!;
function launch(input: string, plan: Plan = invoice) {
  const clock = { plan, at: 3, actor: { id: "test", type: "agent" as const } };
  const changes: Change[] = [{ type: "started" }];
  const project = startProject({ id: "project", version: "v1", input }, clock, changes);
  const submit = (cmd: Command) => { changes.length = 0; return applyCommand(project, cmd, clock, changes); };
  return { project, clock, changes, submit, info: () => status(project, plan, clock.at) };
}

it("dispatches only the selected path at launch and emits no model attempt", () => {
  for (const amount of [0, 999, 1000, 1001, 99999]) {
    const [route, other] = amount >= 1000 ? ["review", "standard"] : ["standard", "review"];
    const { project, changes, submit, info } = launch(JSON.stringify({ amount }));
    expect(changes).toEqual([{ type: "started" }, { type: "routed", taskId: "threshold" }, { type: "skipped", taskId: other }]);
    expect(project.work.threshold).toMatchObject({ phase: "done", attempt: 0, result: route, route, charged: 0, finishedAt: 3 });
    expect(info()).toMatchObject({ ready: [route], spent: 0, active: 0, reserved: 0 });
    expect(submit({ op: "claim", taskId: "threshold", leaseSeconds: 90 })).toEqual({ type: "idle" });
    for (const taskId of [route, "report"]) {
      expect(submit({ op: "claim", leaseSeconds: 90 })).toMatchObject({ taskId, attempt: 1 });
      submit({ op: "report", taskId, attempt: 1, costMicros: 125, result: "Draft only.", success: true });
    }
    expect(project.state).toBe("completed");
    expect(outcomeOf(project, invoice)).toMatchObject({ costMicros: 250, decisions: [{ task: "threshold", route }] });
  }
});

it("refuses missing data, type confusion and ambiguous amounts without exposing the source", () => {
  for (const [input, error] of [
    ["{}", "missing_field"], ["null", "missing_field"], ["not JSON", "invalid_json"], ['{"amount":"1000"}', "wrong_type"],
    ['{"amount":false}', "wrong_type"], ['{"amount":null}', "wrong_type"], ['{"amount":3.1}', "wrong_type"],
    ['{"amount":999.9999999999999999999}', "invalid_json"], ['{"amount":1e-400}', "invalid_json"],
    ['{"amount":9007199254740993}', "invalid_json"], ['{"amount":0,"\\u0061mount":1000}', "invalid_json"],
    ['{"x":{"a":1,"a":2},"amount":10}', "invalid_json"], ['{"amount":-1e999}', "invalid_json"]
  ]) {
    const { project, changes, info } = launch(input);
    expect(project.state).toBe("failed");
    expect(project.work.threshold.ruleError).toBe(error);
    expect(project.work.threshold.route).toBeUndefined();
    expect(info()).toMatchObject({ ready: [], spent: 0, reserved: 0 });
    expect(changes.at(-1)).toEqual({ type: "rule_failed", taskId: "threshold" });
    expect(JSON.stringify([project.reason, changes, outcomeOf(project, invoice)])).not.toContain(input);
    project.trial = { benchmark: "suite", slot: 0 };
    expect(observeTrial(project, invoice)).toMatchObject({ pass: false });
  }
});

it("reads only own data through array indices, and compares typed values without executing text", () => {
  const json = JSON.stringify({ list: [{ name: 'a":b\\', flag: false }], note: "2:3" });
  expect(checkedJson(json)).toEqual(JSON.parse(json));
  expect(checkedJson("[".repeat(40) + "0" + "]".repeat(40))).toBeUndefined();
  expect(decide({ field: "list.0.name", op: "contains", value: ":b" }, json)).toEqual({ matches: true });
  expect(decide({ field: "list.0.flag", op: "ne", value: true }, json)).toEqual({ matches: true });
  expect(decide({ field: "list.length", op: "eq", value: 1 }, json)).toEqual({ error: "missing_field" });
  expect(decide({ field: "constructor", op: "eq", value: 1 }, json)).toEqual({ error: "missing_field" });
  expect(decide({ op: "endsWith", value: "2" }, "1+2")).toEqual({ matches: true });
  expect(decide({ op: "startsWith", value: "ab" }, "Ab")).toEqual({ matches: false });
  expect(decide({ op: "eq", value: "false" }, "false")).toEqual({ matches: true });
  expect(decide({ op: "eq", value: false }, '"false"')).toEqual({ error: "wrong_type" });
  expect(decide(rule, undefined)).toEqual({ error: "missing_source" });
  for (const [op, expected] of [["gte", true], ["gt", false], ["lte", true], ["lt", false]] as const) {
    expect(decide({ op, value: -35 }, "-35")).toEqual({ matches: expected });
  }
});

function afterSource(patch: Partial<TaskInput> = {}) {
  return planOf({ ...invoice, tasks: [
    { id: "read", title: "Extract a whole amount" },
    { ...invoice.tasks[0], needs: ["read"], rule: { ...rule, source: "read" }, ...patch },
    ...invoice.tasks.slice(1)
  ] });
}
it("routes against the reported data, in the same transition, and preserves route order across a rename", () => {
  const plan = branch(afterSource(), "threshold", ["high", "low"]);
  const { project, clock, changes, submit, info } = launch('{"amount":0}', plan);
  expect(info().ready).toEqual(["read"]);
  submit({ op: "claim", leaseSeconds: 60 });
  clock.at = 10;
  submit({ op: "report", taskId: "read", result: '{"amount":1000}', success: true, attempt: 1, costMicros: 10 });
  expect(changes).toContainEqual({ type: "routed", taskId: "threshold" });
  expect(project.work.threshold).toMatchObject({ route: "high", finishedAt: 10 });
  expect(info().ready).toEqual(["review"]);
});

it("validates data dependencies, comparisons and permissions at the draft boundary", () => {
  for (const patch of [{ kind: "agent" }, { waitOnly: ["read"] }, { voteLimit: 3 }, { skills: ["payment"] },
    { effect: "external" }, { workflowId: "existing" }, { rule: undefined }, { routes: ["one", "two", "three"] },
    ...[{ source: "review" }, { field: "order..amount" }, { field: "__proto__.ok" }, { op: "exec" },
      { value: "1000" }, { value: 3.5 }, { op: "contains" }].map((change) => ({ rule: { ...rule, ...change } as Rule }))
  ]) expect(() => afterSource(patch as Partial<TaskInput>)).toThrow();
  expect(afterSource({ costMicros: 100, failureRate: 1, role: "Worker" }).tasks[1]).toMatchObject({ costMicros: 0, failureRate: 0, role: "Fabric1" });
  expect(eligibleOutputs(invoice, "route").map((t) => t.id)).toEqual(["threshold"]);
  expect(eligibleOutputs(invoice, "text").map((t) => t.id)).toEqual(["report"]);
  expect(() => panelPlan(invoice, { benchmark: "b", task: "threshold", limit: 3, method: "route-votes.v1" })).toThrow();
});
it("tests the cost of both outcomes with zero spend for the rule", () => {
  const report = evaluate(invoice, { trials: 64, seed: 33 });
  expect(report.byPath?.map((path) => path.control.costMicros).sort()).toEqual([2000, 3000]);
});

it("shows common consequences without picking a different unresolved decision", async () => {
  const { pathsOf, matchingPath } = await import("@/domain/cloud/paths");
  const plan = branch(invoice, "review", ["approved", "hold"]);
  const paths = pathsOf(plan);
  expect(paths).toHaveLength(3);
  expect(matchingPath(paths, { task: "threshold", route: "review" })).toEqual({
    decisions: [{ task: "threshold", route: "review" }], skipped: ["standard"]
  });
  expect(matchingPath(paths, { task: "threshold", route: "unknown" })).toBeUndefined();
});
