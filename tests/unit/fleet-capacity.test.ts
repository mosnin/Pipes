// @vitest-environment node
import { describe, expect, it } from "vitest";
import { planCapacity, stations } from "@/domain/cloud/capacity";
import { examples, planOf } from "@/domain/cloud/plan";
import { seededUniform } from "@/domain/evals/estimators";

const task = { id: "a", title: "Read", durationMs: 1000, role: "Reader", costMicros: 7 };
const base = { name: "Test", goal: "Check one record", tasks: [task] };
const spec = { projects: 10, maxSlots: 5, targetMs: 3000 };
const read = { role: "Reader", kind: "agent" as const };

describe("role capacity study", () => {
  it("matches an exact single-station queue and checks the frozen allocation under stress", () => {
    const r = planCapacity(planOf(base), spec);
    expect(r.roles[0]).toMatchObject({ size: 4, count: 10, peak: 4, waitMs: 8000, demandMs: 10000 });
    expect(r.selected).toMatchObject({ met: 10, maxMs: 3000, p95Ms: 3000, windowMs: 3000, costMicros: 70 });
    expect(r.checks?.burst.met).toBe(10);
    expect(r.checks?.stress).toMatchObject({ met: 4, costMicros: 140, maxMs: 9000 });
    expect(r.state).toBe("sensitive");
    const patient = planCapacity(planOf(base), { ...spec, objective: "wait" });
    expect(patient.selected?.size).toBe(5);
    expect(patient.selected?.queuedMs).toBe(5000);
    expect(planCapacity(planOf(base), { ...spec, onTimePercent: 90 }).selected?.size).toBe(3);
  });

  it("keeps the original pace out of both stress checks", () => {
    const r = planCapacity(planOf(base), { ...spec, intervalMs: 1200, maxSlots: 1 });
    expect(r.selected).toMatchObject({ size: 1, met: 10, queuedMs: 0, windowMs: 11800 });
    expect(r.checks?.burst.met).toBe(3);
    expect(r.checks?.stress.met).toBe(1);
  });

  it("reports shortages and counts unqualified schedules without pretending they were selected", () => {
    const plan = planOf(base);
    const constrained = planCapacity(plan, { ...spec, pools: [{ ...read, max: 2 }] });
    expect(constrained).toMatchObject({ tested: 2, selected: null, state: "unmet", checks: null, closest: { met: 6 } });
    expect(planCapacity(plan, { ...spec, pools: [{ ...read, min: 7 }] })).toMatchObject({ minimum: 7, tested: 0, state: "unmet" });
    const priced = { ...spec, pools: [{ ...read, priceMicros: 10 }] };
    expect(planCapacity(plan, { ...priced, slotBudgetMicros: 0 })).toMatchObject({ tested: 0, minimumPrice: 10 });
    expect(planCapacity(plan, { ...priced, slotBudgetMicros: 39 })).toMatchObject({ tested: 3, overCap: 2, selected: null });
    expect(planCapacity(plan, { ...priced, slotBudgetMicros: 40 }).selected?.price).toBe(40);
    const capped = planOf({ ...base, policy: { budgetMicros: 6 } });
    expect(planCapacity(capped, { ...spec, onTimePercent: 1 })).toMatchObject({ selected: null, closest: { overBudget: 10 } });
  });

  it("checks role and project limits independently and charges the active paths only", () => {
    const both = [{ ...task }, { ...task, id: "b", role: "Second" }];
    const serial = planOf({ ...base, tasks: both, policy: { parallelism: 1 } });
    const parallel = planOf({ ...base, tasks: both, policy: { parallelism: 2 } });
    const one = { ...spec, projects: 1, targetMs: 1000 };
    expect(planCapacity(serial, one).closest?.maxMs).toBe(2000);
    expect(planCapacity(parallel, one).selected?.maxMs).toBe(1000);
    const r = planCapacity(planOf(examples["Invoice policy"]), { projects: 8, maxSlots: 12 });
    expect(r).toMatchObject({ paths: 2, represented: 2, state: "review", selected: { attempts: 16, costMicros: 20000 } });
    expect(r.roles.map((p) => p.count)).toEqual([4, 4, 8]);
    expect(r.checks?.stress.attempts).toBe(32);
  });

  it("separates authority and execution types even for identical role labels", () => {
    const plan = planOf({ ...base, tasks: [task,
      { ...task, id: "check", needs: ["a"], kind: "approval" },
      { ...task, id: "ship", needs: ["check"], effect: "external" },
      { ...task, id: "workflow", needs: ["ship"], kind: "workflow", workflowId: "flow" }] });
    expect(stations(plan).map((s) => s.kind)).toEqual(["agent", "approval", "external", "workflow"]);
    const study = planCapacity(plan, { maxSlots: 4, projects: 1 });
    expect(study.selected?.attempts).toBe(4);
    expect(study.checks?.stress.attempts).toBe(5);
  });

  it("models worst-case vote counts and one shared retry budget", () => {
    const source = examples["Support routing"];
    const plan = planOf({ ...source, tasks: [{ ...source.tasks[0], voteLimit: 5 }, ...source.tasks.slice(1)] });
    const r = planCapacity(plan, { projects: 3, maxSlots: 10 });
    expect(r.selected?.attempts).toBe(21);
    expect(r.checks?.stress.attempts).toBe(30);
    expect(r.checks?.path).toBe(2);
    expect(r.roles[0].serviceMs).toBe(180000);
  });

  it("checks every active step across uneven fan-out, forks, joins and concurrent jobs", () => {
    const draw = seededUniform(3701);
    for (let seed = 0; seed < 64; seed++) {
      const tasks = Array.from({ length: 23 }, (_, i) => {
        const needs = Array.from({ length: i }, (_, j) => "t" + j).filter(() => draw() < .15);
        return { ...task, needs, id: "t" + i, role: "p" + Math.floor(draw() * 4), durationMs: Math.ceil(draw() * 4000) + 1 };
      });
      const plan = planOf({ ...base, tasks, policy: { parallelism: 1 + Math.floor(draw() * 7) } });
      const study = planCapacity(plan, { projects: 8, maxSlots: 9, intervalMs: Math.floor(draw() * 7000) });
      expect(study.roles.reduce((a, b) => a + b.count, 0)).toBe(184);
      expect(study.roles.every((r) => r.peak <= r.size && r.serviceMs === r.demandMs)).toBe(true);
      expect(study.selected?.attempts).toBe(184);
    }
  });

  it("caps selection work and does not count omitted grid points as tested", () => {
    const tasks = Array.from({ length: 128 }, (_, i) => ({ ...task, id: "t" + i }));
    const r = planCapacity(planOf({ ...base, tasks }), { projects: 128, maxSlots: 256 });
    expect(r.possible).toBe(256);
    expect(r.tested).toBe(8);
    expect(r.designs.at(-1)?.size).toBe(256);
    expect(r.roles[0].count).toBe(16384);
  }, 20000);

  it("rejects duplicate roles, fractional counts, unknown workers, invalid limits and a relaxed deadline", () => {
    const plan = planOf(base);
    for (const change of [{ projects: 1.5 }, { projects: 129 }, { intervalMs: -1 }, { maxSlots: 257 },
      { targetMs: 4_000_000 }, { pools: [read, read] }, { pools: [{ ...read, min: 2, max: 1 }] },
      { pools: [{ ...read, role: "writer" }] }, { approval: true }]) {
      expect(() => planCapacity(plan, { ...spec, ...change })).toThrow();
    }
  });
});
