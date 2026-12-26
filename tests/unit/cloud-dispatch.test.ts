// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { sequencer } from "@/domain/cloud/dispatch";
import { catalog } from "@/domain/cloud/catalog";
import { projects } from "@/domain/cloud/projects";
import { PROJECT_KIND } from "@/domain/cloud/kinds";
import { createRunService } from "@/domain/runs/service";
import { correctionRepos, person, refundFlow } from "../support/run-corrections";

function latch() {
  let open!: () => void;
  const done = new Promise<void>((resolve) => { open = resolve; });
  return { done, open };
}

afterEach(() => vi.useRealTimers());

it("limits queue depth, expires only waiting commands and releases on error", async () => {
  vi.useFakeTimers();
  const gate = latch();
  const queue = sequencer(1, 400);
  const write = vi.fn(async () => "applied");
  const one = queue("a", "x", async () => { await gate.done; throw new Error("unavailable"); });
  const queued = expect(queue("a", "x", write)).rejects.toMatchObject({ code: "conflict" });
  await expect(queue("a", "x", write)).rejects.toMatchObject({ code: "conflict" });
  await expect(queue("a", "y", async () => 1)).resolves.toBe(1);
  await expect(queue("b", "x", async () => 2)).resolves.toBe(2);
  await vi.advanceTimersByTimeAsync(401);
  await queued;
  const next = queue("a", "x", write);
  expect(write).not.toHaveBeenCalled();
  gate.open();
  await expect(one).rejects.toThrow("unavailable");
  await expect(next).resolves.toBe("applied");
  await vi.runAllTimersAsync();
  expect(write).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("lets a human interrupt a blocked claim and applies no stale work after the stop", async () => {
  const { repos } = correctionRepos(refundFlow);
  const runtime = { repos, runs: createRunService(repos), now: Date.now };
  const library = catalog(runtime);
  const version = await library.draft(person, { plan: { name: "Stop", goal: "Check stop",
    tasks: [{ id: "read", title: "Read", failureRate: 0 }] } });
  const report = await library.evaluateVersion(person, version.id);
  await library.review(person, version.id, "publish", report.id);
  const jobs = projects(runtime);
  const { id } = await jobs.start(person, version.id, "Sample", "launch");
  const begun = latch();
  const network = latch();
  const save = repos.documents.commit.bind(repos.documents);
  let stall = true;
  repos.documents.commit = async (input) => {
    if (stall && input.put.kind === PROJECT_KIND) { stall = false; begun.open(); await network.done; }
    return save(input);
  };
  const claim = jobs.execute(person, id, { op: "claim" }, "claim");
  await begun.done;
  const canceled = await jobs.execute(person, id, { op: "cancel" }, "stop");
  expect(canceled.state).toBe("canceled");
  network.open();
  await expect(claim).rejects.toMatchObject({ code: "conflict" });
  const { info, project } = await jobs.detail(person, id);
  expect(info).toMatchObject({ rev: 1, active: 0, state: "canceled" });
  expect(project.work.read.attempt).toBe(0);
});
