// @vitest-environment node
import { expect, it } from "vitest";
import { tally, type VoteLimit } from "@/domain/cloud/majority";
import { planOf, attemptsFor } from "@/domain/cloud/plan";
import { packet, type Version } from "@/domain/cloud/records";
import { advanceClock, startProject, status, type Command } from "@/domain/cloud/runtime";
import { applyCommand } from "@/domain/cloud/transaction";
import { evaluate } from "@/domain/cloud/evaluation";
import { measure, outcomeOf } from "@/domain/cloud/evidence";

const routes = ["red", "green", "blue", "gray"];
function experiment(voteLimit: VoteLimit, attempts = 2, budgetMicros = 1000) {
  const plan = planOf({ name: "Choices", goal: "Pick one", policy: { attempts, budgetMicros }, tasks: [
    { id: "pick", title: "Choose", routes, voteLimit, costMicros: 10, failureRate: 0 },
    ...routes.map((route) => ({ id: route, title: route, needs: ["pick"], when: { task: "pick", route }, costMicros: 2, failureRate: 0 }))
  ] });
  const clock = { actor: { id: "worker", type: "agent" as const }, at: 10, plan };
  const p = startProject({ id: "p", version: "one", input: "Support" }, clock);
  const submit = (cmd: Command) => applyCommand(p, cmd, clock, advanceClock(p, clock));
  function vote(route?: string) {
    const { taskId, attempt } = submit({ op: "claim", leaseSeconds: 30 });
    expect(taskId).toBe("pick");
    const request = packet(p, plan, taskId!);
    expect(request).not.toHaveProperty("votes");
    expect(request).not.toHaveProperty("route");
    expect(JSON.stringify(request)).not.toContain("previous-answer");
    return submit({ op: "report", taskId: "pick", attempt: attempt!, success: Boolean(route),
      result: "previous-answer-" + attempt, route, costMicros: 10 });
  }
  return { p, plan, clock, vote, submit };
}

it("matches a full absolute majority or a refusal for every arrangement of four labels", () => {
  for (const limit of [3, 5] as const) {
    for (let id = 0; id < 4 ** limit; id++) {
      const list = Array.from({ length: limit }, (_, i) => routes[Math.floor(id / (4 ** i)) % 4]);
      const expected = routes.find((route) => list.filter((r) => route === r).length > limit / 2);
      const sample: string[] = [];
      for (const v of list) {
        sample.push(v);
        if (tally(sample, limit).state !== "pending") break;
      }
      const result = tally(sample, limit);
      expect(result.state).toBe(expected ? "chosen" : "split");
      expect(result.route).toBe(expected);
      expect(tally(sample.slice(0, -1), limit).state).toBe("pending");
    }
  }
});

it("charges each fresh lease, withholds partial votes and releases one branch on the decisive answer", () => {
  const { plan, p, vote, submit } = experiment(3);
  expect(vote("red").type).toBe("vote_recorded");
  expect(p.work.pick.route).toBeUndefined();
  expect(status(p, plan, 10)).toMatchObject({ ready: ["pick"], spent: 10, active: 0, reserved: 0 });
  expect(() => submit({ op: "report", taskId: "pick", attempt: 1, success: true,
    route: "red", result: "stale", costMicros: 1 })).toThrow();
  expect(vote("red").type).toBe("completed");
  expect(status(p, plan, 10)).toMatchObject({ ready: ["red"], skipped: 3, spent: 20 });
  expect(p.work.pick.result).toBe("previous-answer-2");
  submit({ op: "claim", leaseSeconds: 20 });
  expect(packet(p, plan, "red").inputs).toEqual([{ id: "pick", route: "red", output: "previous-answer-2" }]);
  submit({ op: "report", taskId: "red", attempt: 1, success: true, result: "done", costMicros: 2 });
  expect(p.state).toBe("completed");
  const version: Version = { id: p.version, plan, pins: {}, state: "published", rev: 1, createdAt: 0, createdBy: "creator" };
  const evidence = measure(version, [outcomeOf(p, plan)]);
  expect(evidence.tasks.find((item) => item.id === "pick")?.retried).toBe(0);
});

it("shares the retry allowance, excludes failed reports and halts on split, budget or expiry", () => {
  const r = experiment(3);
  r.vote("red"); r.vote(); r.vote("green"); r.vote("green");
  expect(r.p.work.pick).toMatchObject({ route: "green", votes: ["red", "green", "green"], attempt: 4, charged: 40 });
  const split = experiment(5);
  for (const route of routes) split.vote(route);
  expect(split.p.state).toBe("failed");
  expect(split.p.reason).toMatch(/No majority/);
  expect(split.p.work.pick.route).toBeUndefined();
  expect(status(split.p, split.plan, 10).spent).toBe(40);
  const failed = experiment(5, 2);
  failed.vote(); failed.vote("red"); failed.vote();
  expect(failed.p.state).toBe("failed");
  const zero = experiment(3, 2, 15);
  zero.vote("blue");
  expect(zero.p.state).toBe("failed");
  const expired = experiment(3, 1);
  expired.vote("green");
  expired.submit({ op: "claim", leaseSeconds: 15 });
  expired.clock.at += 16000;
  expired.submit({ op: "sync" });
  expect(expired.p.state).toBe("failed");
  expect(expired.p.work.pick.charged).toBe(20);
});

it("reserves for all samples and makes the scheduling simulation pay the full amount", () => {
  const { plan } = experiment(5, 4);
  expect(attemptsFor(plan.tasks[0], plan.policy)).toBe(8);
  expect(evaluate(plan, { trials: 48 }).control.meanCostMicros).toBe(52);
  expect(() => planOf({ ...plan, tasks: [{ id: "one", title: "One", voteLimit: 5 }] })).toThrow(/decision/);
  expect(() => planOf({ ...plan, tasks: [{ ...plan.tasks[0], voteLimit: 4 }] })).toThrow();
});

it("freezes the rule before confirmation and refuses to optimize on failed, partial or stale observations", async () => {
  const { benchmarkResult } = await import("@/domain/cloud/benchmark");
  const info = { id: "bench_" + "b".repeat(32), name: "Study", version: "v", output: "pick",
    source: "user", method: "answer.v1", grader: "route", trials: 60, cases: 12, repetitions: 5,
    createdAt: 1, maxCostMicros: 10000 } as const;
  const records = Array.from({ length: 60 }, (_, slot) => {
    const first = slot < 12;
    return { slot, project: "p" + slot, state: "completed" as const, closed: true, pass: !first,
      costMicros: 100, reserved: 0, elapsedMs: 1000, route: first ? "a" : "b", decision: { spent: 5 } };
  });
  const complete = benchmarkResult(info, records);
  expect(complete.voting?.origin?.limit).toBe(3);
  expect(benchmarkResult({ ...info, normalizedDuplicates: 1 }, records).voting?.state).toBe("ineligible");
  expect(complete.voting?.confirmation?.[1]).toMatchObject({ tokens: null, calls: 18, gains: 6 });
  const incomplete = benchmarkResult(info, records.slice(1));
  expect(incomplete.voting).toBeUndefined();
  const old = structuredClone(records);
  const { decision: _removed, ...legacy } = old.pop()!;
  expect(benchmarkResult(info, [...old, legacy]).voting?.state).toBe("ineligible");
  const heldOutRegression = structuredClone(records);
  for (const index of [1, 13, 25]) {
    heldOutRegression[index].route = index === 1 ? "b" : "a";
    heldOutRegression[index].pass = index === 1;
  }
  // Five also wins on this case, but looking at the validation set must not allow a second selection.
  const refused = benchmarkResult(info, heldOutRegression);
  expect(refused.voting).toMatchObject({ state: "check", fit: complete.voting!.fit });
  expect(refused.voting?.confirmation?.[1]).toMatchObject({ limit: 3, losses: 1 });
  expect(refused.voting?.origin).toBeUndefined();
  const consistent = records.map((r) => ({ ...r, route: "a", pass: false }));
  expect(benchmarkResult(info, consistent).voting?.state).toBe("keep");
  const split = records.map((r) => ({ ...r, route: ["a", "b", "c", "d", "e"][Math.floor(r.slot / 12)], pass: false }));
  expect(benchmarkResult(info, split).voting?.fit?.[2]).toMatchObject({ splits: 6, calls: 24, correct: 0 });
});

it("reports actual split receipts and compares fresh cases at the case level", async () => {
  const { assignment, observeTrial, benchmarkResult } = await import("@/domain/cloud/benchmark");
  const ex = experiment(5);
  for (const name of routes) ex.vote(name);
  ex.p.trial = { benchmark: "bench_one", slot: 0 };
  const row = observeTrial(ex.p, ex.plan);
  expect(row).toMatchObject({ votes: 4, splits: 1, pass: false, state: "failed" });
  const info = { id: "bench_two", name: "Recheck", version: "candidate", baseline: "parent", baselineOutput: "pick", output: "pick",
    source: "user", method: "answer.v1", grader: "route", trials: 24, cases: 6, repetitions: 2, createdAt: 1, maxCostMicros: 5000 } as const;
  const trials = Array.from({ length: 24 }, (_, slot) => {
    const { baseline } = assignment(info, slot);
    return { slot, project: "p" + slot, state: "completed" as const, closed: true, pass: !baseline, costMicros: baseline ? 10 : 30,
      reserved: 0, elapsedMs: 1000, route: baseline ? "green" : "red", ...(baseline ? {} : { votes: 3 }) };
  });
  const retest = { source: "bench_prior", repeated: 0, duplicates: 0 };
  const improved = benchmarkResult(info, trials, retest);
  expect(improved.review).toMatchObject({ signal: "improved", extraCostMicros: 240 });
  expect(improved.candidate).toMatchObject({ votes: 36, splits: 0, consistent: 6 });
  expect(improved.comparison).toMatchObject({ gains: 6, losses: 0, p: 0.03125 });
  expect(benchmarkResult(info, trials, { ...retest, duplicates: 1 }).review?.signal).toBe("overlap");
  const held = benchmarkResult(info, [row, ...trials.slice(1)], retest);
  expect(held.review?.signal).toBe("hold");
  expect(held.candidate).toMatchObject({ splits: 1, executionFailures: 1 });
  expect(benchmarkResult(info, [{ ...trials[0], pass: false }, ...trials.slice(1)], retest).review?.signal).toBe("inconclusive");
  expect(improved.voting).toBeUndefined();
});
