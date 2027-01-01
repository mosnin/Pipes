// @vitest-environment node
import { describe, expect, it } from "vitest";
import { catalog } from "@/domain/cloud/catalog";
import { measure, outcomeOf, type Outcome } from "@/domain/cloud/evidence";
import { learn, replayClock, type Learning } from "@/domain/cloud/learning";
import { OUTCOME_KIND } from "@/domain/cloud/kinds";
import { planOf } from "@/domain/cloud/plan";
import { transition, finalize, startProject, type Project } from "@/domain/cloud/runtime";
import { createRunService } from "@/domain/runs/service";
import { AGENT_CAPABILITIES } from "@/lib/protocol/capabilities";
import { createSample } from "@/app/preview/sample";
import { examplePlan } from "@/app/preview/replay-example";
import { admetosAgent, correctionRepos, person, refundFlow } from "../support/run-corrections";
import { seededUniform } from "@/domain/evals/estimators";
import type { Version, Report } from "@/domain/cloud/records";

const actor = { ...admetosAgent, capabilities: [...AGENT_CAPABILITIES] };
const v: Version = { id: "source", state: "published", rev: 1, createdBy: "operator", createdAt: 0, plan: examplePlan, pins: {} };
function history(n = 24) {
  return Array.from({ length: n }, (_, i): Outcome => ({
    state: "completed", costMicros: 50, endedAt: i, elapsedMs: 125000, outcome: undefined, independent: undefined, unresolvedMicros: 0,
    tasks: v.plan.tasks.map((task, j) => ({
      id: task.id, phase: "done", charged: 10, attempt: 1, elapsedMs: [15700 + i * 10, 17400, 76000, 24300, 13100][j]
    }))
  }));
}

describe("schedule replay", () => {
  it("uses the real project engine in an isolated two-worker example, retaining a distinct draft", async () => {
    const sample = createSample();
    const id = sample.exampleReplay();
    expect(sample.exampleReplay()).toBe(id);
    const all = sample.snapshot();
    const projects = all.projects.filter((p) => p.version === id);
    expect(projects.length).toEqual(24);
    expect(projects.every((p) => p.state === "completed" && p.rev === 10)).toBe(true);
    const study = await sample.read("/?learning=" + id) as Learning;
    expect(study).toMatchObject({ state: "candidate", test: { fit: { n: 16 }, holdout: { n: 8, faster: 8, slower: 0 } } });
    const time = replayClock(examplePlan);
    for (const item of projects) {
      const { project } = await sample.read("/?project=" + item.id) as { project: Project };
      const ms = outcomeOf(project, examplePlan).tasks.map((t) => t.elapsedMs!);
      expect(time(ms)).toEqual(project.updatedAt - project.createdAt);
    }
    const result = await sample.write({ action: "reprioritize", version: id, snapshot: study.origin!.snapshot }) as { version: Version; evaluation: Report };
    expect(result.version).toMatchObject({ state: "draft", parent: id, replay: study.origin });
    expect(sample.snapshot().reports[0].trials).toBe(256);
    expect(JSON.stringify(study)).not.toMatch(/Sample receipt|sample-A|Simulated incident/);
    expect((await sample.read("/?version=" + id) as Version).plan).toEqual(examplePlan);
  });

  it("excludes retries, split ties, missing tasks, zero durations and checks terminal quality", async () => {
    const rows = history(18);
    const check = async (rows: Outcome[]) => (await learn(v, rows)).study.state;
    expect(await check(rows)).toEqual("candidate");
    expect(await check(rows.slice(1))).toEqual("insufficient");
    expect(await check(rows.map((r) => ({ ...r, endedAt: 12 })))).toEqual("insufficient");
    expect(await check([{ ...rows[0], outcome: "unsafe" }, ...rows])).toEqual("blocked");
    expect(await check([{ ...rows[0], unresolvedMicros: 1 }, ...rows])).toEqual("blocked");
    const incomplete = rows.map((r) => ({ ...r, tasks: r.tasks.slice(0, 2) }));
    expect(await check([...incomplete, ...rows])).toEqual("insufficient");
    rows[0].tasks[0].attempt = 2;
    rows[1].tasks[0].elapsedMs = 0;
    rows[2].tasks[2].elapsedMs = undefined;
    rows[3].outcome = "needs_changes";
    expect((await learn(v, rows)).study.usable).toEqual(14);
    const approval = planOf({ ...examplePlan, tasks: [...examplePlan.tasks, { id: "review", title: "Read", kind: "approval" }] });
    expect((await learn({ ...v, plan: approval }, rows)).study.state).toEqual("blocked");
  });

  it("cannot fit on the latest cases or pass a tail regression", async () => {
    const rows = history();
    const answer = await learn(v, rows);
    expect(await learn(v, [...rows].reverse())).toEqual(answer);
    expect(answer.proposal!.tasks.map(({ priorityMs: _p, ...task }) => task)).toEqual(examplePlan.tasks);
    expect(answer.proposal!.policy).toEqual(examplePlan.policy);
    rows[23].tasks[0].elapsedMs = 178000;
    rows[23].tasks[2].elapsedMs = 2000;
    const regressed = await learn(v, rows);
    expect(regressed.study.test?.fit).toEqual(answer.study.test?.fit);
    expect(regressed.study.test?.weights).toEqual(answer.study.test?.weights);
    expect(regressed.study.test?.holdout.slower).toBe(1);
    expect(regressed.study.state).toBe("keep");
    expect(regressed.proposal).toBeUndefined();
  });

  it("matches real unrestricted claims on 320 seeded DAGs including ties, joins and barriers", () => {
    const draw = seededUniform(419);
    const agent = { type: "agent", id: "agent" } as const;
    for (let trial = 0; trial < 320; trial++) {
      const n = 2 + Math.floor(draw() * 25);
      const ms = Array.from({ length: n }, () => 1 + Math.floor(draw() * 6));
      const tasks = ms.map((_, i) => {
        const needs = ms.slice(0, i).flatMap((__, j) => draw() < 0.17 ? ["t" + j] : []);
        return { id: "t" + i, title: "Run", needs, waitOnly: needs.slice(0, 1), priorityMs: Math.ceil(1 + draw() * 6) };
      });
      const plan = planOf({ ...examplePlan, tasks, policy: { parallelism: 1 + Math.floor(draw() * 7) } });
      const project = startProject({ id: "case", input: "", version: "v" }, { at: 0, plan, actor: agent });
      let at = 0;
      let active: { id: string; end: number }[] = [];
      for (let step = 0; step < n && project.state === "running"; step++) {
        const ctx = { actor: agent, at, plan };
        while (active.length < plan.policy.parallelism) {
          const item = transition(project, { op: "claim", leaseSeconds: 30 }, ctx);
          if (!item.taskId) break;
          active.push({ id: item.taskId, end: at + ms[Number(item.taskId.slice(1))] });
        }
        at = Math.min(...active.map((a) => a.end));
        for (const item of active.filter((a) => a.end === at)) transition(project,
          { op: "report", taskId: item.id, attempt: 1, result: "ok", success: true, costMicros: 0 }, { ...ctx, at });
        finalize(project, plan);
        active = active.filter((a) => a.end > at);
      }
      expect(project.state).toEqual("completed");
      expect(replayClock(plan)(ms)).toEqual(at);
    }
  });

  it("binds replay to the authorized window, rejects stale feedback, and keeps human release", async () => {
    const { repos } = correctionRepos(refundFlow);
    const versions = catalog({ repos, runs: createRunService(repos), now: () => 11111 });
    const draft = await versions.draft(person, { plan: examplePlan });
    const report = await versions.evaluateVersion(person, draft.id, { trials: 256 });
    const published = await versions.review(person, draft.id, "publish", report.id);
    async function save(data: Outcome, id: string) {
      await repos.documents.commit({ put: { kind: OUTCOME_KIND, workspaceId: person.workspaceId, refId: draft.id, id, data, expectedRev: -1 } });
    }
    const rows = history();
    for (const [i, r] of rows.entries()) await save(r, "p" + i);
    const study = await versions.learning(actor, draft.id);
    expect(study.origin).toBeDefined();
    const hash = study.origin!.snapshot;
    for (const removed of [["systems:design","systems:write"], ["systems:read"], ["runs:read"]]) {
      const limited = { ...actor, capabilities: actor.capabilities.filter((c) => !removed.includes(c)) };
      await expect(versions.reprioritize(limited, draft.id, hash)).rejects.toMatchObject({ code: "not_allowed" });
    }
    await expect(versions.learning({ ...actor, workspaceId: "another" }, draft.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(versions.reprioritize(actor, draft.id, "f".repeat(64))).rejects.toMatchObject({ code: "conflict" });
    const candidate = await versions.reprioritize(actor, draft.id, hash);
    expect(await versions.reprioritize(actor, draft.id, hash)).toEqual(candidate);
    for (const edit of ["systems:write","systems:design"]) {
      const scoped = {...actor, capabilities:["systems:read","runs:read",edit]};
      expect(await versions.reprioritize(scoped, draft.id, hash)).toEqual(candidate);
    }
    expect(candidate.version).toMatchObject({ parent: draft.id, state: "draft", replay: study.origin });
    expect(candidate.evaluation.trials).toBe(256);
    expect(candidate.evaluation.version).toEqual(candidate.version.id);
    await expect(versions.review(actor, candidate.version.id, "publish", candidate.evaluation.id)).rejects.toMatchObject({ code: "not_allowed" });
    await expect(versions.review(person, candidate.version.id, "publish", published.evaluationId)).rejects.toMatchObject({ code: "release_gate" });
    await save({ ...rows[0], endedAt: 98, outcome: "unsafe" }, "late");
    await expect(versions.reprioritize(actor, draft.id, hash)).rejects.toMatchObject({ code: "conflict" });
    await expect(versions.review(person, candidate.version.id, "publish", candidate.evaluation.id)).rejects.toMatchObject({ code: "release_gate" });
    const metrics = measure(await versions.version(person, draft.id), rows, report);
    expect(metrics.calibration!.absoluteGap).toBeCloseTo(1 - report.report.control.interval.estimate);
    expect(metrics.calibration!.brier).toBeCloseTo((1 - report.report.control.interval.estimate) ** 2);
  });
});
