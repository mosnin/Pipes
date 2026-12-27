// @vitest-environment node
import { expect, it } from "vitest";
import type { ReplayedRun, VersionReplay } from "@/domain/observed/replay";
import { compareReplays } from "@/domain/observed/replay";
import { UNGRADED_OFF } from "@/domain/observed/grade";
import { pairedCases, practiceResult } from "@/domain/observed/practice";

const result = (runId: string, status: ReplayedRun["status"], costMicros = 10): ReplayedRun =>
  ({ runId, status, steps: 1, durationMs: 20, costMicros });
function side(results: ReplayedRun[]): VersionReplay {
  const count = (s: ReplayedRun["status"]) => results.filter((r) => r.status === s).length;
  return { versionId: "v", completed: count("completed"), failed: count("failed"), stuck: count("stuck"), stepsReached: ["act"],
    costMicros: results.reduce((sum, r) => sum + r.costMicros, 0), costDeclared: true,
    throughputPerWeek: count("completed"), runs: results.length, results, meanSteps: 1 };
}
const history = [{ id: "one", status: "completed" }, { id: "two", status: "failed" }, { id: "three", status: "failed" }] as const;
const source = { history: [...history], admissions: { kind: "loop", refId: "a", keys: ["a", "b", "c"] }, more: false, open: 0, canceled: 0 };
const baseline = side([result("two", "failed"), result("one", "completed"), result("three", "failed")]);
const candidate = side([result("three", "completed"), result("two", "completed"), result("one", "failed")]);

it("identifies the success lost inside a net improvement, regardless of result order", () => {
  const totals = compareReplays(baseline, candidate);
  expect(totals.verdict).toBe("improved");
  const match = pairedCases([...history], baseline, candidate);
  expect(match).toMatchObject({ paired: 3, lost: 1, recovered: 2, drift: 0,
    example: { id: "one", before: "completed", after: "failed" } });
  expect(practiceResult(source, match, totals, UNGRADED_OFF, false).holds).toEqual(["At least one earlier success no longer completes."]);
});

it("holds a net saving when a single case costs more, the baseline drifts, authority changes or verification is missing", () => {
  const change = side([result("one", "completed", 11), result("two", "completed", 0), result("three", "completed")]);
  const totals = compareReplays(baseline, change);
  expect(totals.verdict).toBe("improved");
  const match = pairedCases([...history], baseline, change);
  expect(match).toMatchObject({ lost: 0, recovered: 2, increasedCost: 1, example: { id: "one", reason: "increased_cost" } });
  const wrong = pairedCases([{ ...history[0], status: "failed" }, history[1], history[2]], baseline, change);
  expect(wrong.drift).toBe(1);
  expect(practiceResult({ ...source, open: 1 }, wrong, totals, UNGRADED_OFF, true, true).holds).toHaveLength(5);
});

it("refuses duplicated, missing, foreign and unsettled cases even at equal cardinality", () => {
  const duplicate = side([candidate.results[0], candidate.results[1], candidate.results[1]]);
  const wrongId = side([{ ...candidate.results[0], runId: "unknown" }, ...candidate.results.slice(1)]);
  for (const c of [duplicate, wrongId, side(candidate.results.slice(1))]) {
    expect(() => pairedCases([...history], baseline, c)).toThrow(/exactly once/);
  }
  expect(() => pairedCases([history[0], history[0], history[2]], baseline, candidate)).toThrow(/exactly once/);
  expect(() => pairedCases([{ ...history[0], status: "running" }, history[1], history[2]], baseline, candidate)).toThrow(/exactly once/);
});
