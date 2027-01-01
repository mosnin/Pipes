// @vitest-environment node
import { expect, it } from "vitest";
import { pathToFileURL } from "node:url";
import { bindImport, prepareImport } from "@/domain/cloud/exchange";
import { examples, planOf } from "@/domain/cloud/plan";
import { checklistLimit, operateProcess } from "@/domain/cloud/operate";
import { startProject, status } from "@/domain/cloud/runtime";
import { packet } from "@/domain/cloud/records";
import { applyCommand } from "@/domain/cloud/transaction";
import { evaluate } from "@/domain/cloud/evaluation";

const original = {
  title: "Supplier review", category: "ops", status: "published", ownerName: "do-not-copy",
  body: "private-manual", steps: [{ id: "opaque-x", text: "Check the policy" }, { id: "opaque-y", text: "Record the decision" }]
};
const id = "bp_" + "a".repeat(32);
const actor = { id: "operator", type: "user" as const };
const agent = { id: "analyst", type: "agent" as const };
const final = (plan = prepareImport(original).plan) => ({ state: "published" as const, plan, id });
const destination = { listId: "list_1", mode: "checklist" as const };
const supervision = { ...destination, mode: "supervision" as const };
const steps = (count: number) => ({ ...original, steps: Array.from({ length: count }, (_, i) => ({ text: "Check " + i })) });

it("keeps the checklist in order and leaves source status and history behind", () => {
  const prepared = prepareImport({ sop: original, revisions: ["old-revision"], runs: [{ status: "private-run" }] });
  expect(prepared.source).toBe("Everest");
  expect(JSON.stringify(prepared)).not.toMatch(/do-not-copy|private-manual|opaque-|old-revision|private-run|published/);
  const plan = bindImport(prepared, {});
  expect(plan.tasks.map((t) => t.kind)).toEqual(["approval", "approval"]);
  expect(plan.tasks[1].needs).toEqual(["check1"]);
  expect(evaluate(plan, { trials: 48 }).control).toMatchObject({ passed: 48, meanCostMicros: 0 });
  const clock = { plan, actor, at: 10 };
  const p = startProject({ id: "x", version: id, input: "Evidence" }, clock);
  expect(status(p, plan, 10).reviews).toEqual(["check1"]);
  const accept = { op: "decide" as const, taskId: "check1", approve: true, result: "Verified" };
  expect(() => applyCommand(p, accept, { ...clock, actor: agent }, [])).toThrow(/person/);
  expect(() => applyCommand(p, { ...accept, taskId: "check2" }, clock, [])).toThrow();
  applyCommand(p, accept, clock, []);
  expect(status(p, plan, 10).reviews).toEqual(["check2"]);
  applyCommand(p, { ...accept, taskId: "check2", approve: false, result: "Missing record" }, clock, []);
  expect(p.state).toBe("failed");
});

it("prepares evidence without forwarding the previous person's decision notes", () => {
  const { plan } = prepareImport(original, false, true);
  expect(plan.tasks.map((t) => t.kind)).toEqual(["agent", "approval", "agent", "approval"]);
  expect(plan.tasks.every((t) => t.effect === "read" && !t.skills.length)).toBe(true);
  const clock = { plan, actor, at: 10 };
  const p = startProject({ id: "x", version: id, input: "Shareable" }, clock);
  const read = { ...clock, actor: agent };
  const take = { op: "claim" as const, leaseSeconds: 60, readOnly: true };
  expect(applyCommand(p, take, read, [])).toMatchObject({ taskId: "prepare1" });
  applyCommand(p, { op: "report", taskId: "prepare1", attempt: 1, result: "First report", costMicros: 55, success: true }, read, []);
  expect(applyCommand(p, take, read, []).type).toBe("idle");
  applyCommand(p, { op: "decide", taskId: "check1", approve: true, result: "Private notes" }, clock, []);
  expect(applyCommand(p, take, read, [])).toMatchObject({ taskId: "prepare2" });
  const payload = packet(p, plan, "prepare2");
  expect(payload.inputs).toEqual([]);
  expect(JSON.stringify(payload)).not.toMatch(/Private notes|First report/);
  expect(checklistLimit(plan)).toContain("restricted");
});

it("enforces step limits, rejects ambiguous source formats and never truncates checkpoint text", () => {
  const eighty = prepareImport(steps(80)).plan;
  expect(eighty.tasks).toHaveLength(80);
  expect(evaluate(eighty, { trials: 48, rounds: 1 }).control.passed).toBe(48);
  expect(prepareImport(steps(64), false, true).plan.tasks).toHaveLength(128);
  expect(() => prepareImport(steps(65), false, true)).toThrow(/64/);
  expect(() => prepareImport(steps(81))).toThrow();
  expect(() => prepareImport({ ...original, steps: [original.steps[0], original.steps[0]] })).toThrow(/duplicate/);
  expect(() => prepareImport({ ...original, graph: {} })).toThrow(/one source/);
  const text = "Read " + "a".repeat(395);
  expect(prepareImport({ ...original, steps: [{ text }] }).plan.tasks[0].instructions).toEqual(text);
  expect(() => prepareImport({ ...original, steps: [{ text: text + "!" }] })).toThrow();
  expect(() => prepareImport({ ...original, steps: [{ text: "API_KEY=not-for-sharing" }] })).toThrow(/credentials/);
});

it("prepares ordered Operate steps with a gate for each review and a pinned source", () => {
  const keyed = final();
  keyed.plan = { ...keyed.plan, goal: "API_KEY=not-for-sharing" };
  expect(() => operateProcess(keyed, destination)).toThrow(/credentials/);
  const request = operateProcess(final(), destination);
  expect(request).toMatchObject({ listId: destination.listId, sourceUrn: "urn:admetos:pipes:blueprint:" + id, sourceVersion: id });
  expect(request.steps).toHaveLength(2);
  for (const s of request.steps) expect(s).toMatchObject({ gate: { criteria: [{ id: "signoff", kind: "approvals", must: true, min: 1 }] } });
  const sample = operateProcess(final(), destination, true);
  expect(sample.listId).toBe("sample_list");
  expect(sample).not.toHaveProperty("sourceUrn");
  expect(sample).not.toHaveProperty("sourceVersion");
  expect(() => operateProcess({ ...final(), state: "testing" }, destination)).toThrow(/published/);
  expect(() => operateProcess(final(), { ...destination, listId: "   " })).toThrow();
  expect(() => operateProcess(final(), { ...destination, listId: "a/b" })).toThrow();
});

it("keeps incompatible systems intact and exports only supervision steps", () => {
  const task = { id: "work", title: "Private task", instructions: "do-not-copy" };
  const versions = [
    ...["Support routing", "Research review", "Invoice policy"].map((name) => final(planOf(examples[name]))),
    final(prepareImport(steps(31)).plan),
    ...[[{ ...task, skills: ["foo"] }], [{ ...task, kind: "workflow", workflowId: "external-workflow" }],
      [{ ...task, instructions: "a".repeat(2000), doneWhen: "Finish" }],
      [{ id: "review", kind: "approval", title: "Review" }, { ...task, effect: "external", needs: ["review"] }]
    ].map((tasks) => final(planOf({ name: "A", goal: "Private goal", tasks })))
  ];
  for (const version of versions) {
    expect(() => operateProcess(version, destination)).toThrow(/supervision/);
    const request = operateProcess(version, supervision);
    expect(request.steps).toHaveLength(3);
    expect(JSON.stringify(request)).not.toMatch(/Private task|Private goal|do-not-copy|external-workflow/);
  }
});

const source = process.env.EVEREST_TEMPLATES;
const target = process.env.OPERATE_PROCESS;
it.skipIf(!source || !target)("validates the original Heat Ray SOP templates against Operate's process and gate normalizers", async () => {
  const { SOP_TEMPLATES } = await import(/* @vite-ignore */ pathToFileURL(source!).href);
  const { normalizeSource, normalizeSteps, normalizeProcessName } = await import(/* @vite-ignore */ pathToFileURL(target!).href);
  expect(SOP_TEMPLATES.length).toBeGreaterThanOrEqual(5);
  for (const template of SOP_TEMPLATES) for (const assist of [false, true]) {
    const { plan } = prepareImport(template, false, assist);
    expect(plan.tasks.filter((t) => t.kind === "approval")).toHaveLength(template.steps.length);
    const request = operateProcess(final(plan), assist ? supervision : destination);
    expect(normalizeSource(request.sourceUrn, request.sourceVersion).ok).toBe(true);
    expect(normalizeProcessName(request.name).ok).toBe(true);
    const normalized = normalizeSteps(request.steps);
    expect(normalized.ok).toBe(true);
    expect(normalized.value).toHaveLength(request.steps.length);
    for (const [i, row] of request.steps.entries()) {
      expect(normalized.value[i].description).toBe(row.description);
      if ("gate" in row && row.gate) expect(normalized.value[i].gate).toMatchObject({ decider: "people", criteria: row.gate.criteria });
    }
  }
});
