import { describe, expect, it, vi } from "vitest";
import { observedMap } from "@/domain/observed/map";
import { compareReplays, formatMicros, REPLAY_MAX_STEPS, replayHistory, replayRun, replayVersion } from "@/domain/observed/replay";
import { GraphUnavailable, linksFrom, type GraphReader, type Neighbourhood } from "@/domain/observed/graph";
import type { ReplayGrader } from "@/domain/observed/grade";
import { createObservedService, isReleasable } from "@/domain/observed/service";
import { WORKFLOW_VERSION_KIND } from "@/domain/loops/service";
import { createRunService, RUN_KIND } from "@/domain/runs/service";
import { cancelRun, completeStep, failRun, startRun, timeoutStep } from "@/domain/runs/engine";
import { enforceStepBudget, expire } from "@/domain/rails/gate";
import type { StepRecord, WorkflowRun, WorkflowSnapshot } from "@/domain/runs/types";
import { snapshotVersionId } from "@/domain/runs/version";
import { BusTokenCache } from "@/lib/admetos/bus";
import { buildEnvelope, locateObject } from "@/lib/admetos/events-contract";
import { httpGraphReader } from "@/lib/admetos/graph";
import { poggleConfig, poggleGrader } from "@/lib/poggle";
import { correctionRepos, person } from "../support/run-corrections";

vi.mock("@/lib/admetos/events", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/admetos/events")>()), drainSoon: () => undefined }));

// A refund flow: check, then pay or escalate; escalation can loop back to check.
const v1: WorkflowSnapshot = {
  nodes: [
    { id: "in", type: "Input", title: "Request in" },
    { id: "check", type: "Action", title: "Check the order" },
    { id: "pay", type: "Action", title: "Pay the refund" },
    { id: "esc", type: "Action", title: "Escalate" },
    { id: "note", type: "Annotation", title: "A note" }
  ],
  pipes: [
    { id: "p1", fromNodeId: "in", toNodeId: "check" },
    { id: "p2", fromNodeId: "check", toNodeId: "pay" },
    { id: "p3", fromNodeId: "check", toNodeId: "esc" }
  ],
  steps: {},
  routes: { p1: { routeKind: "success" }, p2: { routeKind: "success" }, p3: { routeKind: "failure" } }
};

/** v2 gives the escalation a route back to paying, so escalated refunds finish instead of failing. */
const v2: WorkflowSnapshot = { ...v1, pipes: [...v1.pipes, { id: "p4", fromNodeId: "esc", toNodeId: "pay" }], routes: { ...v1.routes, p4: { routeKind: "success" } } };

const T0 = Date.parse("2026-11-02T09:00:00.000Z");
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();

/** A recorded run: each step is [nodeId, outcome, minutes it took, cost in micros]. */
function recorded(id: string, startMin: number, snapshot: WorkflowSnapshot, versionId: string, steps: Array<[string, string, number, number?]>, status: WorkflowRun["status"]): WorkflowRun {
  let t = startMin;
  const records: StepRecord[] = steps.map(([nodeId, outcome, took, cost], index) => {
    const node = snapshot.nodes.find((n) => n.id === nodeId) ?? { title: nodeId, type: "Action" };
    const r: StepRecord = { index, nodeId, nodeTitle: node.title, nodeType: node.type, startedAt: at(t), completedAt: at(t + took), outcome, performedBy: { type: "agent", id: "a" }, ...(cost ? { costMicros: cost } : {}) };
    t += took;
    return r;
  });
  return { id, systemId: "sys", workspaceId: "wks", systemName: "Refunds", versionId, status, steps: records, iterations: {}, startedBy: { type: "agent", id: "a" }, trigger: "mcp", startedAt: at(startMin), endedAt: at(t), snapshot, rev: 1 };
}

/** An older version: check went straight on to a step the design no longer has. */
const vOld: WorkflowSnapshot = { nodes: [v1.nodes[0], v1.nodes[1], { id: "legacy", type: "Action", title: "Old payout" }], pipes: [v1.pipes[0], { id: "p0", fromNodeId: "check", toNodeId: "legacy" }], steps: {}, routes: {} };

async function history() {
  const id1 = await snapshotVersionId(v1);
  const idOld = await snapshotVersionId(vOld);
  return {
    id1,
    runs: [
      recorded("r1", 0, v1, id1, [["in", "success", 1], ["check", "success", 2, 1_000], ["pay", "success", 1, 500_000]], "completed"),
      recorded("r2", 60, v1, id1, [["in", "success", 1], ["check", "failure", 3, 1_000], ["esc", "success", 5, 20_000]], "completed"),
      recorded("r3", 120, v1, id1, [["in", "success", 1], ["check", "failure", 2, 1_000], ["esc", "failure", 4]], "failed"),
      recorded("r4", 180, v1, id1, [["in", "success", 1], ["check", "success", 2, 1_000], ["pay", "success", 1, 500_000]], "completed"),
      recorded("r5", -60, vOld, idOld, [["in", "success", 1], ["check", "success", 1], ["legacy", "success", 1]], "completed"),
      recorded("r6", 300, v1, id1, [["in", "success", 1]], "running")
    ]
  };
}

describe("engine closures", () => {
  // Replay reads a closed step without an endReason as an answer someone gave, so every path that
  // closes a step without a performer must set one.
  const agent = { type: "agent" as const, id: "a" };
  const open = (snapshot: WorkflowSnapshot = v1) => startRun({ at: at(0), id: "e", systemId: "sys", workspaceId: "wks", systemName: "Refunds", snapshot, startedBy: agent, trigger: "mcp" });
  const closedBy = (run: WorkflowRun) => run.steps.filter((x) => x.completedAt && !x.performedBy);

  it("set an endReason on every step they close", () => {
    const timed: WorkflowSnapshot = { ...v1, steps: { in: { rails: { timeoutMs: 60_000 } } }, rails: { budgets: { maxDurationMs: 30_000 } } };
    const cases: Array<[string, WorkflowRun]> = [
      ["failRun with a code", failRun(open(), { code: "kill_switch", message: "Stopped.", at: at(1) })],
      ["failRun for a budget", failRun(open(), { code: "budget_cost", message: "Over.", at: at(1) })],
      ["enforceStepBudget", enforceStepBudget(completeStep(open({ ...v1, rails: { budgets: { maxSteps: 1 } } }), { outcome: "success", performedBy: agent, at: at(1) }), at(1))],
      ["timeoutStep, failing the run", timeoutStep(open(), { at: at(2), failRunInstead: true })],
      ["timeoutStep, taking the failure route", timeoutStep(open({ ...v1, pipes: [...v1.pipes, { id: "pf", fromNodeId: "in", toNodeId: "esc" }], routes: { ...v1.routes, pf: { routeKind: "failure" } } }), { at: at(2) })],
      ["expire past the deadline", expire(open(timed), at(5)).run],
      ["cancelRun", cancelRun(open(), "No longer needed", at(1))]
    ];
    for (const [name, run] of cases) {
      const closed = closedBy(run);
      expect(closed.length, name).toBeGreaterThan(0);
      for (const step of closed) expect(step.endReason, name).toBeDefined();
    }
    expect(closedBy(cases[0][1])[0].endReason).toBe("stopped");
    expect(closedBy(cases[1][1])[0].endReason).toBe("budget");
    expect(closedBy(cases[2][1])[0].endReason).toBe("budget");
    expect(closedBy(cases[6][1])[0].endReason).toBe("canceled");
    expect(closedBy(cases[6][1])[0].outcome).toBeUndefined();
  });

  it("report a run whose last allowed transition ended it as ended, not over the step limit", () => {
    // A straight chain: the run ends on the transition out of its last node.
    const chain = (n: number): WorkflowSnapshot => {
      const nodes = Array.from({ length: n }, (_, i) => ({ id: `n${i}`, type: i === 0 ? "Input" : "Action", title: `Step ${i}` }));
      const pipes = nodes.slice(1).map((node, i) => ({ id: `c${i}`, fromNodeId: `n${i}`, toNodeId: node.id }));
      return { nodes, pipes, steps: {}, routes: {} };
    };
    for (const n of [REPLAY_MAX_STEPS - 1, REPLAY_MAX_STEPS]) {
      const snapshot = chain(n);
      let run = startRun({ at: at(0), id: `c${n}`, systemId: "sys", workspaceId: "wks", systemName: "Refunds", snapshot, startedBy: agent, trigger: "mcp" });
      for (let i = 0; i < n; i++) run = completeStep(run, { outcome: "success", performedBy: agent, at: at(i + 1) });
      expect(run.status).toBe("completed");
      expect(replayRun(snapshot, "same", run), String(n)).toMatchObject({ status: "completed", steps: n });
    }
    // One step more than the limit allows is still stopped by it.
    const long = chain(REPLAY_MAX_STEPS + 1);
    let run = startRun({ at: at(0), id: "long", systemId: "sys", workspaceId: "wks", systemName: "Refunds", snapshot: long, startedBy: agent, trigger: "mcp" });
    for (let i = 0; i <= REPLAY_MAX_STEPS; i++) run = completeStep(run, { outcome: "success", performedBy: agent, at: at(i + 1) });
    expect(run.status).toBe("completed");
    expect(replayRun(long, "same", run)).toMatchObject({ status: "stuck", reason: "max_steps" });
  });
});

describe("observedMap", () => {
  it("counts visits and route volume, and names unseen steps, unseen routes and undesigned flows", async () => {
    const { runs } = await history();
    const map = observedMap(v2, runs);
    expect(map.runsRead).toBe(6);
    expect(map.steps.map((s) => [s.nodeId, s.visits, s.runs, s.failedHere])).toEqual([
      ["in", 6, 6, 0],
      ["check", 5, 5, 0],
      ["pay", 2, 2, 0],
      ["esc", 2, 2, 1]
    ]);
    expect(Object.fromEntries(map.routes.map((r) => [r.pipeId, r.volume]))).toEqual({ p1: 5, p2: 2, p3: 2, p4: 0 });
    expect(map.unseenSteps).toEqual([]);
    expect(map.unseenRoutes).toEqual(["p4"]);
    expect(map.undesigned).toEqual([{ fromNodeId: "check", toNodeId: "legacy", fromTitle: "Check the order", toTitle: "Old payout", volume: 1, reason: "not_in_design" }]);
    expect(map.retiredSteps).toEqual([{ nodeId: "legacy", title: "Old payout", visits: 1 }]);
    expect(map.coverage).toEqual({ steps: { seen: 4, designed: 4 }, routes: { taken: 3, designed: 4 } });
    expect(map.window).toEqual({ from: at(-60), to: at(300) });
  });

  it("names a send-back as one, and never calls an annotation unseen", () => {
    const flow: WorkflowSnapshot = { nodes: [{ id: "a", type: "Input", title: "Draft" }, { id: "ok", type: "HumanApproval", title: "Approve" }, { id: "n", type: "Annotation", title: "Note" }], pipes: [{ id: "x", fromNodeId: "a", toNodeId: "ok" }], steps: {}, routes: {} };
    const run = recorded("s1", 0, flow, "v", [["a", "success", 1], ["ok", "sent_back", 1], ["a", "success", 1], ["ok", "approved", 1]], "completed");
    run.steps[1].approval = { decision: "sent_back", by: { type: "user", id: "u" }, sentBackTo: "a" };
    const map = observedMap(flow, [run]);
    expect(map.undesigned).toMatchObject([{ fromNodeId: "ok", toNodeId: "a", volume: 1, reason: "sent_back" }]);
    expect(map.steps.map((s) => s.nodeId)).toEqual(["a", "ok"]);
  });

  it("calls nothing unseen when there are no runs, and reads only the newest runs past the limit", async () => {
    const { runs } = await history();
    expect(observedMap(v2, []).unseenSteps).toEqual([]);
    const cut = observedMap(v2, runs, 2);
    expect(cut).toMatchObject({ runsRead: 2, runsTotal: 6, window: { from: at(180), to: at(300) } });
  });
});

describe("replay", () => {
  it("replays a recorded run through the engine with its outcomes, cost and time", async () => {
    const { runs, id1 } = await history();
    expect(replayRun(v1, id1, runs[0])).toEqual({ runId: "r1", status: "completed", steps: 3, costMicros: 501_000, durationMs: 4 * 60_000 });
    // Escalate has no route out in v1: the recorded success ends the run; its failure fails it.
    expect(replayRun(v1, id1, runs[2])).toMatchObject({ status: "failed", reason: "step_failed" });
  });

  it("stops as stuck at a step the history never reached, instead of guessing", async () => {
    const { runs, id1 } = await history();
    // r2 escalated: in v2 escalation routes on to pay, which r2 never reached.
    expect(replayRun(v2, "v2", runs[1])).toMatchObject({ status: "stuck", reason: "no_recorded_outcome", steps: 3 });
    expect(replayRun(v1, id1, runs[1])).toMatchObject({ status: "completed" });
  });

  it("applies the version's own budgets", async () => {
    const { runs } = await history();
    const tight: WorkflowSnapshot = { ...v1, rails: { budgets: { maxCostMicros: 100_000 } } };
    // The run service refuses a completion over budget and the run waits; the replay waits with it.
    expect(replayRun(tight, "t", runs[0])).toMatchObject({ status: "stuck", reason: "budget_cost", costMicros: 1_000 });
    expect(replayRun({ ...v1, rails: { budgets: { maxSteps: 2 } } }, "s", runs[0])).toMatchObject({ status: "failed", reason: "budget_steps" });
  });

  it("applies the candidate's step rails through the run service's own checks", async () => {
    const { runs } = await history();
    // check took 2 minutes in r1; a one-minute timeout that fails the run fails the replay.
    const timed: WorkflowSnapshot = { ...v1, steps: { check: { rails: { timeoutMs: 60_000, onTimeout: "fail_run" } } } };
    expect(replayRun(timed, "t", runs[0])).toMatchObject({ status: "failed", reason: "step_timeout" });
    // Without fail_run the timeout takes check's failure route to escalate, which r1 never reached.
    expect(replayRun({ ...v1, steps: { check: { rails: { timeoutMs: 60_000 } } } }, "t", runs[0])).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });
    // An outcome the candidate no longer allows is refused, as the run service refuses it.
    const narrow: WorkflowSnapshot = { ...v1, steps: { check: { rails: { allowedOutcomes: ["failure"] } } } };
    expect(replayRun(narrow, "n", runs[0])).toMatchObject({ status: "stuck", reason: "outcome_not_allowed" });
    // A version-wide time budget is a deadline: r2 took 9 minutes.
    expect(replayRun({ ...v1, rails: { budgets: { maxDurationMs: 5 * 60_000 } } }, "d", runs[1])).toMatchObject({ status: "failed", reason: "deadline_exceeded" });
  });

  it("never invents an approval for a step that is an approval now but was not then", async () => {
    const { runs } = await history();
    const gated: WorkflowSnapshot = { ...v1, nodes: v1.nodes.map((n) => (n.id === "pay" ? { ...n, type: "HumanApproval" } : n)) };
    expect(replayRun(gated, "g", runs[0])).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });
  });

  it("starts where the recorded run started, and says so when that step is gone", async () => {
    const { runs, id1 } = await history();
    // A run started at check (startNodeId), never at the entry.
    const late = { ...runs[0], id: "late", steps: runs[0].steps.slice(1).map((x, index) => ({ ...x, index })) };
    expect(replayRun(v1, id1, late)).toMatchObject({ status: "completed", steps: 2 });
    const withoutCheck: WorkflowSnapshot = { ...v1, nodes: v1.nodes.filter((n) => n.id !== "check"), pipes: [], routes: {} };
    expect(replayRun(withoutCheck, "w", late)).toMatchObject({ status: "stuck", reason: "start_step_removed" });
  });

  describe("reuses a recorded field only where the record answers what the candidate asks", () => {
    // A run whose check was closed by a one-minute timeout, which took check's failure route to escalate.
    const timedOut: WorkflowSnapshot = { ...v1, steps: { check: { rails: { timeoutMs: 60_000 } } } };
    const railRun = () => {
      const run = recorded("rt", 0, timedOut, "t", [["in", "success", 1], ["check", "failure", 1], ["esc", "success", 2]], "completed");
      run.steps[1] = { ...run.steps[1], endReason: "timeout", notes: "Check the order ran out of time.", performedBy: undefined };
      return run;
    };

    it("endReason: a step a rail closed is never replayed as an answer", () => {
      // The same rail closes it again, and the run goes on as it did.
      expect(replayRun(timedOut, "t", railRun())).toMatchObject({ status: "completed", steps: 2 });
      // A tighter rail closes it too: the step was still open when the original rail closed it.
      expect(replayRun({ ...v1, steps: { check: { rails: { timeoutMs: 30_000 } } } }, "t2", railRun())).toMatchObject({ status: "completed" });
      // With the timeout relaxed nobody answered check: no made-up failure.
      expect(replayRun(v1, "v1", railRun())).toMatchObject({ status: "stuck", reason: "no_recorded_outcome", steps: 1 });
      expect(replayRun({ ...v1, steps: { check: { rails: { timeoutMs: 120_000 } } } }, "t3", railRun())).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });
    });

    it("endReason: a step a step budget closed is not an answer either", () => {
      // An engine-made run: in, then the one-step budget fails it as it enters check.
      const tight: WorkflowSnapshot = { ...v1, rails: { budgets: { maxSteps: 1 } } };
      const agent = { type: "agent" as const, id: "a" };
      let run = startRun({ at: at(0), id: "rb", systemId: "sys", workspaceId: "wks", systemName: "Refunds", snapshot: tight, startedBy: agent, trigger: "mcp" });
      run = enforceStepBudget(completeStep(run, { outcome: "success", performedBy: agent, at: at(1) }), at(1));
      expect(run).toMatchObject({ status: "failed", errorCode: "budget_steps" });
      expect(run.steps[1]).toMatchObject({ nodeId: "check", outcome: "failure", endReason: "budget" });
      expect(replayRun(tight, "b", run)).toMatchObject({ status: "failed", reason: "budget_steps", steps: 1 });
      expect(replayRun(v1, "v1", run)).toMatchObject({ status: "stuck", reason: "no_recorded_outcome", steps: 1 });
      // A run recorded before every closure carried an endReason: no performer means no answer.
      const legacy = { ...run, steps: run.steps.map((x) => (x.nodeId === "check" ? { ...x, endReason: undefined } : x)) };
      expect(replayRun(v1, "v1", legacy)).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });
    });

    it("outcome and next: when the candidate's contract rewrites the outcome, the new outcome picks the route", async () => {
      const { runs } = await history();
      // r1's check reported no output; a contract that wants one turns its success into a failure,
      // which goes to escalate (never reached by r1), not to the recorded pay.
      const contract: WorkflowSnapshot = { ...v1, steps: { check: { rails: { output: { schema: { type: "object", required: ["ok"] }, onInvalid: "failure_route" } } } } };
      expect(replayRun(contract, "c", runs[0])).toMatchObject({ status: "stuck", reason: "no_recorded_outcome", steps: 2 });
      // An output that meets the contract keeps the recorded outcome and route.
      const met = { ...runs[0], steps: runs[0].steps.map((x) => (x.nodeId === "check" ? { ...x, output: { ok: true } } : x)) };
      expect(replayRun(contract, "c", met)).toMatchObject({ status: "completed", steps: 3 });
    });

    it("next: a recorded route the candidate no longer has is not followed", async () => {
      const { runs } = await history();
      // check's success now goes to escalate, which r1 never reached.
      const moved: WorkflowSnapshot = { ...v1, pipes: [v1.pipes[0], { id: "p2b", fromNodeId: "check", toNodeId: "esc" }], routes: { p1: { routeKind: "success" }, p2b: { routeKind: "success" } } };
      expect(replayRun(moved, "m", runs[0])).toMatchObject({ status: "stuck", reason: "no_recorded_outcome", steps: 2 });
    });

    it("approval: a person's decision is not a performer's completion, and a send-back needs a step the replay reached", () => {
      const flow: WorkflowSnapshot = { nodes: [{ id: "a", type: "Input", title: "Draft" }, { id: "ok", type: "HumanApproval", title: "Approve" }, { id: "b", type: "Action", title: "Send" }], pipes: [{ id: "x", fromNodeId: "a", toNodeId: "ok" }, { id: "y", fromNodeId: "ok", toNodeId: "b" }], steps: {}, routes: {} };
      const run = recorded("ap", 0, flow, "f", [["a", "success", 1], ["ok", "approved", 1], ["b", "success", 1]], "completed");
      run.steps[1].approval = { decision: "approved", by: { type: "user", id: "u" } };
      expect(replayRun(flow, "f", run)).toMatchObject({ status: "completed", steps: 3 });
      const noLongerApproval: WorkflowSnapshot = { ...flow, nodes: flow.nodes.map((n) => (n.id === "ok" ? { ...n, type: "Action" } : n)) };
      expect(replayRun(noLongerApproval, "n", run)).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });
      const sentBack = recorded("sb", 0, flow, "f", [["a", "success", 1], ["ok", "sent_back", 1]], "failed");
      sentBack.steps[1].approval = { decision: "sent_back", by: { type: "user", id: "u" }, sentBackTo: "b" };
      expect(replayRun(flow, "f", sentBack)).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });
    });

    it("costMicros and completedAt: reused, and held to the candidate's limits", async () => {
      const { runs } = await history();
      expect(replayRun({ ...v1, steps: { pay: { rails: { maxCostMicros: 100_000 } } } }, "c", runs[0])).toMatchObject({ status: "stuck", reason: "budget_cost" });
      expect(replayRun({ ...v1, steps: { check: { rails: { timeoutMs: 3 * 60_000, onTimeout: "fail_run" } } } }, "t", runs[0])).toMatchObject({ status: "completed" });
    });
  });

  it("is deterministic and compares like for like", async () => {
    const { runs, id1 } = await history();
    const past = replayHistory(runs);
    expect(past.map((r) => r.id)).toEqual(["r5", "r1", "r2", "r3", "r4"]);
    const base = replayVersion(v1, id1, past);
    expect(replayVersion(v1, id1, past)).toEqual(base);
    // r5 ran an older version: under v1 its check goes on to pay, which it never reached.
    expect(base).toMatchObject({ runs: 5, completed: 3, failed: 1, stuck: 1, costDeclared: true, stepsReached: ["check", "esc", "in", "pay"] });
    expect(base.results.find((r) => r.runId === "r5")).toMatchObject({ status: "stuck", reason: "no_recorded_outcome" });

    // Escalation sent back to check loops on the recorded answers until the guard stops it.
    const loopBack: WorkflowSnapshot = { ...v1, pipes: [...v1.pipes, { id: "p5", fromNodeId: "esc", toNodeId: "check" }], routes: { ...v1.routes, p5: { routeKind: "default" } } };
    const cand = replayVersion(loopBack, "loop", past);
    expect(cand.results.find((r) => r.runId === "r2")).toMatchObject({ status: "stuck", reason: "max_steps" });
    expect(compareReplays(base, cand).verdict).toBe("regressed");
    expect(compareReplays(base, base)).toMatchObject({ verdict: "unchanged", reasons: [] });
  });

  it("calls fewer failures at no extra cost an improvement, and no history no verdict", () => {
    const mk = (completed: number, failed: number, stuck: number, cost: number) => ({ versionId: "v", runs: 5, completed, failed, stuck, stepsReached: [], throughputPerWeek: completed, costMicros: cost, costDeclared: true, meanSteps: 3, results: [] });
    expect(compareReplays(mk(4, 1, 0, 100), mk(5, 0, 0, 100))).toMatchObject({ verdict: "improved", reasons: ["1 more completed", "1 fewer failed"] });
    expect(compareReplays(mk(4, 1, 0, 100), mk(5, 0, 0, 200_000))).toMatchObject({ verdict: "regressed", reasons: ["1 more completed", "1 fewer failed", "cost up $0.20"] });
    expect(compareReplays({ ...mk(0, 0, 0, 0), runs: 0 }, mk(0, 0, 0, 0)).verdict).toBe("no_history");
    expect(formatMicros(1_234_567)).toBe("$1.23");
  });
});

describe("the Graph layer", () => {
  const nb: Neighbourhood = {
    root: "urn:admetos:pipes:system:sys",
    nodes: [
      { id: "urn:admetos:pipes:system:sys", urns: ["urn:admetos:pipes:system:sys"], depth: 0 },
      { id: "urn:admetos:operate:task:t1", urns: ["urn:admetos:operate:task:t1"], card: { is: "work", title: "Refund #42" }, depth: 1 },
      { id: "urn:admetos:operate:task:t2", urns: ["urn:admetos:operate:task:t2"], depth: 2 },
      { id: "urn:admetos:pipes:run:r1", urns: ["urn:admetos:pipes:run:r1"], depth: 1 },
      { id: "urn:admetos:scalar:contact:c1", urns: ["urn:admetos:scalar:contact:c1"], depth: 1 }
    ],
    edges: [
      { from: "urn:admetos:operate:task:t1", rel: "from", to: "urn:admetos:pipes:system:sys" },
      { from: "urn:admetos:operate:task:t2", rel: "part_of", to: "urn:admetos:operate:task:t1" },
      { from: "urn:admetos:pipes:run:r1", rel: "part_of", to: "urn:admetos:pipes:system:sys" },
      { from: "urn:admetos:scalar:contact:c1", rel: "same_as", to: "urn:admetos:pipes:system:sys" }
    ],
    truncated: false
  };

  it("lists other apps' records joined to the workflow, nearest first, without Pipes' own or same_as rows", () => {
    const layer = linksFrom(["urn:admetos:pipes:system:sys"], nb);
    expect(layer.links).toEqual([
      { urn: "urn:admetos:operate:task:t1", app: "operate", is: "work", title: "Refund #42", rel: "from", direction: "in", depth: 1 },
      { urn: "urn:admetos:operate:task:t2", app: "operate", rel: "part_of", direction: "in", depth: 2 }
    ]);
    expect(layer.apps).toEqual([{ app: "operate", records: 2 }]);
  });

  it("reads the Graph with an events:read machine token, retries once on 401, and says when it cannot", async () => {
    const calls: string[] = [];
    let graphCalls = 0;
    const fetchFake = (async (url: string, init: RequestInit) => {
      calls.push(`${init.method ?? "GET"} ${new URL(url).pathname}${url.includes("/oauth2/token") ? ` scope=${new URLSearchParams(String(init.body)).get("scope")}` : ""}`);
      if (url.includes("/oauth2/token")) return Response.json({ access_token: `tok${calls.length}`, expires_in: 300 });
      graphCalls++;
      if (graphCalls === 1) return new Response("", { status: 401 });
      if (graphCalls === 2) return Response.json(nb);
      return new Response("", { status: 503 });
    }) as unknown as typeof fetch;
    const cfg = { eventsUrl: "https://events.example", issuer: "https://accounts.example", clientId: "pipes", clientSecret: "s" };
    const reader: GraphReader = httpGraphReader(cfg, "org_1", { fetch: fetchFake, now: () => T0, cache: new BusTokenCache() });
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    expect((await reader.neighbours("urn:admetos:pipes:system:sys", 2)).nodes).toHaveLength(5);
    expect(calls).toEqual(["POST /oauth2/token scope=events:read", "GET /v1/graph/neighbours", "POST /oauth2/token scope=events:read", "GET /v1/graph/neighbours"]);
    await expect(reader.neighbours("urn:admetos:pipes:system:sys", 2)).rejects.toBeInstanceOf(GraphUnavailable);
    log.mockRestore();
  });
});

describe("the Poggle grader", () => {
  it("is off unless all three settings are set", () => {
    expect(poggleConfig({})).toBeNull();
    expect(poggleConfig({ POGGLE_URL: "http://poggle.example", POGGLE_API_TOKEN: "t", POGGLE_REPLAY_SUITE: "s" })).toBeNull();
    expect(poggleConfig({ POGGLE_URL: "https://poggle.example/", POGGLE_API_TOKEN: "t", POGGLE_REPLAY_SUITE: "replays" })).toEqual({ url: "https://poggle.example", token: "t", suite: "replays" });
  });

  it("posts the subject, suite and outputs, reads the verdict, and records anything else as ungraded", async () => {
    const seen: unknown[] = [];
    const answer = (status: number, body: unknown) => (async (_url: string, init: RequestInit) => {
      seen.push(JSON.parse(String(init.body)));
      return Response.json(body, { status });
    }) as unknown as typeof fetch;
    const cfg = { url: "https://poggle.example", token: "t", suite: "replays" };
    const input = { subject: "urn:admetos:pipes:simulation:sys.rpl_x", outputs: { verdict: "improved" } };
    expect(await poggleGrader(cfg, answer(200, { data: { run_id: "er_1", verdict: "pass", gate_verdict: "go", pass_rate: 1, reasons: [] } })).grade(input)).toEqual({ state: "graded", by: "poggle", verdict: "pass", gate: "go", verificationId: "er_1", passRate: 1, reasons: [] });
    expect(seen[0]).toEqual({ urn: input.subject, suite: "replays", outputs: { verdict: "improved" } });
    expect(await poggleGrader(cfg, answer(403, {})).grade(input)).toEqual({ state: "ungraded", reason: "Poggle refused the grade (HTTP 403)." });
    expect(await poggleGrader(cfg, answer(200, { data: { verdict: "maybe" } })).grade(input)).toMatchObject({ state: "ungraded" });
    const down = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
    expect(await poggleGrader(cfg, down).grade(input)).toEqual({ state: "ungraded", reason: "Poggle did not answer." });
  });
});

describe("the observed service", () => {
  async function seeded(design: WorkflowSnapshot) {
    const { repos, docs, events } = correctionRepos(design);
    const { runs } = await history();
    for (const r of runs) await repos.documents.put({ kind: RUN_KIND, id: r.id, workspaceId: "wks", refId: "sys", data: r });
    return { repos, docs, events, runs: createRunService(repos) };
  }

  it("maps the design now against the runs, and is designed only with no Graph reader", async () => {
    const { repos, runs } = await seeded(v2);
    const observed = createObservedService(repos, runs);
    const view = await observed.map(person, "sys");
    expect(view).toMatchObject({ systemId: "sys", systemName: "Refunds", graph: { state: "off" } });
    expect(view.map.unseenRoutes).toEqual(["p4"]);
  });

  it("says when the Graph cannot answer, and reads it when it can", async () => {
    const { repos, runs } = await seeded(v2);
    const down = createObservedService(repos, runs, { graph: async () => ({ neighbours: async () => { throw new GraphUnavailable("HTTP 503"); } }) });
    expect((await down.map(person, "sys")).graph).toEqual({ state: "unavailable", reason: "The Admetos Graph is unavailable: HTTP 503" });
    const up = createObservedService(repos, runs, { graph: async () => ({ neighbours: async () => ({ root: "x", nodes: [{ id: "urn:admetos:operate:task:t1", urns: ["urn:admetos:operate:task:t1"], depth: 1 }], edges: [{ from: "urn:admetos:operate:task:t1", rel: "from", to: "urn:admetos:pipes:system:sys" }], truncated: false }) }) });
    expect((await up.map(person, "sys")).graph).toMatchObject({ state: "read", apps: [{ app: "operate", records: 1 }] });
  });

  it("replays the design now against the running version, stores it once with a simulation.result event, and records it ungraded", async () => {
    const { repos, runs, events } = await seeded(v2);
    const observed = createObservedService(repos, runs);
    const { id1 } = await history();
    const first = await observed.replay(person, "sys");
    expect(first.created).toBe(true);
    const r = first.replay;
    expect(r.candidate).toEqual({ versionId: await snapshotVersionId(v2), label: "The design now" });
    // The version running now is the one the newest finished run used.
    expect(r.baseline).toEqual({ versionId: id1, label: "Running now" });
    expect(r.grade).toEqual({ state: "ungraded", reason: "No verification gate is configured." });
    expect(r.id).toMatch(/^sys\.rpl_[0-9a-f]{24}$/);
    expect(locateObject("simulation", r.id)).toBe(`/systems/sys/observed?replay=${r.id}`);
    expect(events).toHaveLength(1);
    const envelope = await buildEnvelope(events[0], "org_1", "wks");
    expect(envelope).toMatchObject({ type: "com.admetos.pipes.simulation.result", subject: `urn:admetos:pipes:simulation:${r.id}`, data: { object: { is: "run", title: "Replay of Refunds", state: "succeeded" }, verdict: r.comparison.verdict } });
    expect(JSON.stringify(envelope)).not.toMatch(/Check the order|Pay the refund/);

    const again = await observed.replay(person, "sys");
    expect(again).toMatchObject({ created: false, replay: { id: r.id } });
    expect(events).toHaveLength(1);
    expect((await observed.listReplays(person, "sys")).map((x) => x.id)).toEqual([r.id]);
    expect(await observed.getReplay(person, r.id)).toEqual(r);
    await expect(observed.getReplay({ ...person, workspaceId: "other" }, r.id)).rejects.toMatchObject({ code: "not_found" });
  });

  it("replays a named version against another, grades through the gate, and gates release on improved and not failed", async () => {
    const { repos, runs } = await seeded(v1);
    const id1 = await snapshotVersionId(v1);
    const id2 = await snapshotVersionId(v2);
    await repos.documents.put({ kind: WORKFLOW_VERSION_KIND, id: `sys/${id2}`, workspaceId: "wks", refId: "sys", data: { systemId: "sys", versionId: id2, contentHash: "x", snapshot: v2, frozenAt: at(0) } });
    let verdict: "pass" | "fail" = "pass";
    const grader: ReplayGrader = { grade: vi.fn(async () => ({ state: "graded" as const, by: "poggle" as const, verdict, gate: verdict === "pass" ? ("go" as const) : ("stop" as const), verificationId: "er_1", passRate: 1, reasons: [] })) };
    const observed = createObservedService(repos, runs, { grader: () => grader });

    const same = await observed.replay(person, "sys", { versionId: id1 });
    expect(same.replay.comparison.verdict).toBe("unchanged");

    const other = await observed.replay(person, "sys", { versionId: id2 });
    expect(other.replay.grade).toMatchObject({ state: "graded", verdict: "pass" });
    expect(grader.grade).toHaveBeenCalledWith(expect.objectContaining({ subject: `urn:admetos:pipes:simulation:${other.replay.id}` }));
    // v2 sends escalations on to paying, which their records never reached: stuck, so worse.
    expect(other.replay.comparison.verdict).toBe("regressed");
    expect(other.replay.releasable).toBe(false);
    await expect(observed.replay(person, "sys", { versionId: "wfv_nope" })).rejects.toMatchObject({ code: "not_found" });
    verdict = "fail";
    expect(isReleasable({ verdict: "improved", delta: { completed: 1, failed: -1, stuck: 0, costMicros: 0, throughputPerWeek: 1 }, reasons: [] }, { state: "graded", by: "poggle", verdict: "fail", gate: "stop", verificationId: "e", passRate: 0, reasons: [] })).toBe(false);
    expect(isReleasable({ verdict: "improved", delta: { completed: 1, failed: -1, stuck: 0, costMicros: 0, throughputPerWeek: 1 }, reasons: [] }, { state: "ungraded", reason: "off" })).toBe(true);
  });

  it("accepts release evidence only for this loop's candidate measured against what the loop runs now", async () => {
    const { repos, runs } = await seeded(v1);
    const id1 = await snapshotVersionId(v1);
    const observed = createObservedService(repos, runs);
    const put = (id: string, candidate: object, baseline: object, minute: number) =>
      repos.documents.put({ kind: "workflow_replay", id, workspaceId: "wks", refId: "sys", data: { id, systemId: "sys", workspaceId: "wks", createdAt: at(minute), candidate, baseline, comparison: { verdict: "improved", delta: {}, reasons: [] }, grade: { state: "ungraded", reason: "off" }, releasable: true } });
    const question = { loopId: "loop_a", candidate: { loopVersionId: "lv_c", workflowVersionId: "wfv_c" } };
    const activeB = { loopVersionId: "lv_b", workflowVersionId: "wfv_b" };
    const missing = { ok: false, reason: "This version has not been replayed against the version running now. Replay it first." };
    // Improved against version A, but the loop runs B now.
    await put("sys.rpl_a", { versionId: "wfv_c", label: "C", loopId: "loop_a", loopVersionId: "lv_c" }, { versionId: "wfv_a", label: "A", loopId: "loop_a", loopVersionId: "lv_a" }, 1);
    // Against B, but for another loop pinning the same workflow.
    await put("sys.rpl_o", { versionId: "wfv_c", label: "C", loopId: "loop_o", loopVersionId: "lv_o" }, { versionId: "wfv_b", label: "B", loopId: "loop_o", loopVersionId: "lv_b" }, 2);
    expect(await observed.gate(person, "sys", { ...question, active: activeB })).toEqual(missing);
    await put("sys.rpl_b", { versionId: "wfv_c", label: "C", loopId: "loop_a", loopVersionId: "lv_c" }, { versionId: "wfv_b", label: "B", loopId: "loop_a", loopVersionId: "lv_b" }, 3);
    expect(await observed.gate(person, "sys", { ...question, active: activeB })).toEqual({ ok: true, replayId: "sys.rpl_b" });
    // With no active version the baseline is the version of the newest finished run, and no loop version.
    expect(await observed.gate(person, "sys", question)).toEqual(missing);
    await put("sys.rpl_n", { versionId: "wfv_c", label: "C", loopId: "loop_a", loopVersionId: "lv_c" }, { versionId: id1, label: "Running now" }, 4);
    expect(await observed.gate(person, "sys", question)).toEqual({ ok: true, replayId: "sys.rpl_n" });
    expect(await observed.gate({ ...person, workspaceId: "other" }, "sys", question)).toEqual(missing);
  });

  it("refuses a viewer a replay but lets them read the map", async () => {
    const { repos, runs } = await seeded(v2);
    const observed = createObservedService(repos, runs);
    const viewer = { ...person, role: "Viewer" as const };
    await expect(observed.replay(viewer, "sys")).rejects.toMatchObject({ permission: "workflows.edit" });
    expect((await observed.map(viewer, "sys")).systemId).toBe("sys");
  });
});

describe("the opt-in release gate on loop activation", () => {
  const VERSION = { objective: "Refund every valid request the same day", measures: [], triggers: [{ type: "manual" }], autonomy: "propose" };

  async function world() {
    const { createMockRepositories } = await import("@/lib/repositories/mock");
    const { createWorkflowServices } = await import("@/domain/workflow");
    const repos = createMockRepositories();
    const seededUser = await repos.users.provision({ externalId: "mock|usr_1", email: "owner@pipes.local", name: "Alex Rivera" });
    await repos.entitlements.upsertPlanState({ workspaceId: seededUser.workspaceId, plan: "Builder", status: "active" });
    const owner = { ...seededUser, plan: "Builder" as const };
    const systemId = (await repos.systems.list(owner.workspaceId))[0]!.id;
    return { owner, systemId, workflow: createWorkflowServices(repos) };
  }

  it("activates as before without the gate, and refuses an unreplayed version with it", async () => {
    const { owner, systemId, workflow } = await world();
    const { loop } = await workflow.loops.create(owner, { systemId, name: "Refunds", version: VERSION });
    const refused = await workflow.loops.activate(owner, loop.id, undefined, { gate: (s, q) => workflow.observed.gate(owner, s, q) }).then(() => null, (e: Error & { code?: string }) => ({ code: e.code, message: e.message }));
    expect(refused).toEqual({ code: "release_gate", message: "This version has not been replayed against the version running now. Replay it first." });
    expect((await workflow.loops.get(owner, loop.id)).state).toBe("draft");
    const gate = vi.fn(async () => ({ ok: true as const }));
    expect((await workflow.loops.activate(owner, loop.id, undefined, { gate })).state).toBe("active");
    expect(gate).toHaveBeenCalledWith(systemId, { loopId: loop.id, candidate: { loopVersionId: loop.latestVersionId, workflowVersionId: expect.stringMatching(/^wfv_/) } });
    const { loop: other } = await workflow.loops.create(owner, { systemId, name: "Refunds two", version: { ...VERSION, objective: "Refund faster" } });
    expect((await workflow.loops.activate(owner, other.id)).state).toBe("active");
  });
});

describe("strict rehearsal", () => {
  const strict = (snap: WorkflowSnapshot, run: WorkflowRun) => replayRun(snap, "edit", run, undefined, true);
  it("uses each answer once and stops if the instructions or role change", async () => {
    const { runs } = await history();
    const loop: WorkflowSnapshot = { ...v1, pipes: [...v1.pipes, { id: "back", fromNodeId: "pay", toNodeId: "check" }],
      routes: { ...v1.routes, back: { routeKind: "success" } } };
    expect(strict(loop, runs[0])).toMatchObject({ status: "stuck", reason: "additional_visit" });
    expect(strict({ ...v1, steps: { check: { instructions: "Skip the order" } } }, runs[0])).toMatchObject({ status: "stuck", reason: "changed_task" });
    expect(strict({ ...v1, steps: { check: { skills: ["another"] } } }, runs[0])).toMatchObject({ status: "stuck", reason: "changed_task" });
    expect(strict({ ...v1, steps: { check: { rails: { timeoutMs: 10_000, onTimeout: "fail_run" } } } }, runs[0])).toMatchObject({ status: "failed", reason: "step_timeout" });
  });

  it("never treats an approval as transferable to a different context or a removed gate", () => {
    const flow: WorkflowSnapshot = { nodes: [{ id: "a", type: "Input", title: "Receive" }, { id: "b", type: "Action", title: "Draft" },
      { id: "ok", type: "HumanApproval", title: "Approve" }], steps: {}, routes: {},
      pipes: [{ id: "x", fromNodeId: "a", toNodeId: "b" }, { id: "y", fromNodeId: "b", toNodeId: "ok" }] };
    const run = recorded("ap", 0, flow, "f", [["a", "success", 1], ["b", "success", 1], ["ok", "approved", 1]], "completed");
    run.steps[2].approval = { decision: "approved", by: { type: "user", id: "u" } };
    expect(strict(flow, run)).toMatchObject({ status: "completed" });
    expect(strict({ ...flow, steps: { ok: { approverRole: "Owner" } } }, run)).toMatchObject({ status: "stuck", reason: "changed_task" });
    expect(strict({ ...flow, pipes: [{ id: "new", fromNodeId: "a", toNodeId: "ok" }] }, run)).toMatchObject({ status: "stuck", reason: "approval_context_changed" });
    expect(strict({ ...flow, pipes: [flow.pipes[0]] }, run)).toMatchObject({ status: "stuck", reason: "approval_path_changed" });
  });

  it("checks the Poggle suite, subject and verdict pair on a signed rehearsal", async () => {
    const input = { subject: "urn:admetos:pipes:simulation:test", outputs: { paired_runs: 3, lost: 0 } };
    const cfg = { url: "https://poggle.example", token: "t", suite: "replays" };
    const reply = { run_id: "v1", suite: { id: "id", slug: "replays" }, subject: input.subject, verdict: "pass", gate_verdict: "go" };
    const grade = (data: unknown) => poggleGrader(cfg, async () => Response.json({ data })).grade(input);
    expect((await grade(reply)).state).toBe("graded");
    for (const patch of [{ run_id: " " }, { gate_verdict: "stop" }, { subject: null }, { subject: "other" }, { suite: { slug: "other" } }, { suite: null }]) {
      expect((await grade({ ...reply, ...patch })).state).toBe("ungraded");
    }
  });
});
