import { describe, expect, it } from "vitest";
import { replay, RUN_EVENT_KIND } from "@/domain/rails/journal";
import { CORRECTION_WINDOW_DAYS, runAgent, runCorrection } from "@/domain/runs/correction";
import { createRunService, RUN_KIND } from "@/domain/runs/service";
import type { WorkflowRun } from "@/domain/runs/types";
import type { AppContext } from "@/lib/repositories/contracts";
import { admetosAgent, correctionRepos, finishedRun, person, refundFlow } from "../support/run-corrections";

describe("a run marked wrong", () => {
  it("is a rejected claim against the Admetos agent that walked it, published with the mark and nothing typed", async () => {
    const { repos, docs, events } = correctionRepos(refundFlow);
    const runs = createRunService(repos);
    const run = await finishedRun(admetosAgent, runs);
    expect(run.status).toBe("completed");
    expect(events).toEqual([]);

    const marked = await runs.markWrong(person, run.id);
    expect(marked.markedWrong).toMatchObject({ by: { type: "user", id: "usr_1" } });
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e).toMatchObject({ change: "claim.graded", kind: "claim", id: `correction.reject.run.${run.id}`, card: { is: "claim", outcome: "refuted", state: "graded" } });
    expect(e.data).toMatchObject({
      claim: { id: `urn:admetos:pipes:claim:correction.reject.run.${run.id}`, subject: `urn:admetos:pipes:run:${run.id}`, claimant: { kind: "agent", id: "agt_refunder01" }, statement: "The agent's decision is kept", madeAt: run.endedAt },
      verdict: { outcome: "refuted", grader: { kind: "person", id: "urn:admetos:pipes:member:usr_1" } }
    });
    const text = JSON.stringify(e);
    for (const typed of ["customer typed this", "private output", "private note"]) expect(text).not.toContain(typed);

    // The mark is in the journal, so replaying the journal rebuilds it.
    const journal = [...docs.values()].filter((d) => d.kind === RUN_EVENT_KIND && d.refId === run.id).map((d) => d.data);
    expect(journal.map((j) => j.type)).toContain("run.marked_wrong");
    const stored = docs.get(`${RUN_KIND}/${run.id}`)!.data as WorkflowRun;
    expect(replay(stored.snapshot, journal)).toEqual(stored);
  });

  it("is graded by the person's Admetos subject when their account is linked (ADR 0061)", async () => {
    const { repos, events } = correctionRepos(refundFlow, { usr_1: "usr_ada0000001" });
    const runs = createRunService(repos);
    const run = await finishedRun(admetosAgent, runs);
    await runs.markWrong(person, run.id);
    expect(events[0]!.data).toMatchObject({ verdict: { grader: { kind: "person", id: "usr_ada0000001" } } });
    // The run itself still records the Pipes user: the subject is only how Admetos names them.
    expect((await runs.get(person, run.id)).markedWrong?.by).toMatchObject({ type: "user", id: "usr_1" });
  });

  it("never takes a stored value that is not an Admetos subject for one", async () => {
    const { repos, events } = correctionRepos(refundFlow, { usr_1: "admetos|usr_ada0000001" });
    const runs = createRunService(repos);
    const run = await finishedRun(admetosAgent, runs);
    await runs.markWrong(person, run.id);
    expect(events[0]!.data).toMatchObject({ verdict: { grader: { kind: "person", id: "urn:admetos:pipes:member:usr_1" } } });
  });

  it("is marked once: a second mark is refused and publishes nothing", async () => {
    const { repos, events } = correctionRepos(refundFlow);
    const runs = createRunService(repos);
    const run = await finishedRun(admetosAgent, runs);
    await runs.markWrong(person, run.id);
    await expect(runs.markWrong(person, run.id)).rejects.toMatchObject({ code: "already_marked" });
    expect(events).toHaveLength(1);
  });

  it("is a person's act, on a completed run only", async () => {
    const { repos, events } = correctionRepos(refundFlow);
    const runs = createRunService(repos);
    const done = await finishedRun(admetosAgent, runs);
    await expect(runs.markWrong(admetosAgent, done.id)).rejects.toMatchObject({ code: "not_allowed" });
    const open = await runs.start(admetosAgent, { systemId: "sys", trigger: "mcp" });
    await expect(runs.markWrong(person, open.id)).rejects.toMatchObject({ code: "not_completed" });
    expect(events).toEqual([]);
  });

  it("publishes nothing when no Admetos agent did the work, though the mark stands", async () => {
    const { repos, events } = correctionRepos(refundFlow);
    const runs = createRunService(repos);
    const pipesToken: AppContext = { ...admetosAgent, actorId: "tok_local" };
    const byToken = await finishedRun(pipesToken, runs);
    expect((await runs.markWrong(person, byToken.id)).markedWrong).toBeTruthy();
    const byPerson = await finishedRun(person, runs);
    expect((await runs.markWrong(person, byPerson.id)).markedWrong).toBeTruthy();
    expect(events).toEqual([]);
  });

  it("counts within the window after the run ended, and names the last Admetos agent to complete a step", () => {
    const ended = "2026-11-01T10:00:00.000Z";
    const run = {
      id: "run_window",
      status: "completed",
      endedAt: ended,
      startedBy: { type: "agent", id: "admetos:agt_starter001" },
      steps: [
        { completedAt: ended, performedBy: { type: "agent", id: "admetos:agt_finisher01" } },
        { completedAt: ended, performedBy: { type: "user", id: "usr_2" } }
      ]
    } as unknown as WorkflowRun;
    const by = { type: "user" as const, id: "usr_1" };
    expect(runAgent(run)).toBe("agt_finisher01");
    const day = 86_400_000;
    const at = (ms: number) => new Date(Date.parse(ended) + ms).toISOString();
    expect(runCorrection(run, by, at(CORRECTION_WINDOW_DAYS * day))).not.toBeNull();
    expect(runCorrection(run, by, at(CORRECTION_WINDOW_DAYS * day + 1))).toBeNull();
    expect(runCorrection(run, by, at(-1))).toBeNull();
    expect(runCorrection(run, { type: "agent", id: "admetos:agt_finisher01" }, at(day))).toBeNull();
    const due = (runCorrection(run, by, at(day))!.data!.claim as { madeAt: string; dueAt: string });
    expect(Date.parse(due.dueAt) - Date.parse(due.madeAt)).toBe(CORRECTION_WINDOW_DAYS * day);
  });
});
