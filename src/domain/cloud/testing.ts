import { RunError } from "@/domain/runs/engine";
import { maximumCost, testable, TRIAL_LIMIT, type Trial } from "./benchmark";
import type { Version } from "./records";

export type TestRequest = { revision: number; projects: number };
export type TestWindow = { revision: number; limit: number; started: number; expiresAt: number; maxCostMicros: number };
type State = Pick<Version, "state" | "testing">;

export function testWindow(version: Version, request: TestRequest | undefined, at: number): TestWindow {
  if (!request || request.revision !== version.rev)
    throw new RunError("conflict", "The release changed. Refresh before authorizing tests.");
  if (version.state === "published" || version.state === "testing")
    throw new RunError("release_gate", "End the current authorization before starting a new one.");
  if (!testable(version.plan)) throw new RunError("release_gate", "Tests require read-only agents without workflow tasks.");
  if (!Number.isInteger(request.projects) || request.projects < 1 || request.projects > TRIAL_LIMIT)
    throw new RunError("release_gate", "Choose 1 to 120 candidate projects.");
  return { revision: version.rev + 1, limit: request.projects, started: 0,
    expiresAt: at + 86_400_000, maxCostMicros: maximumCost(version.plan) * request.projects };
}

export function remainingTests(version: State, at: number) {
  const w = version.testing;
  return version.state === "testing" && w && w.expiresAt > at ? Math.max(0, w.limit - w.started) : 0;
}

/** The guarded project insert and the updated authorization must commit together.
 * A duplicate slot returns its original project before reaching this function. */
export function authorizeStart(version: Version, trial: Trial | undefined, at: number): Version | undefined {
  if (version.state === "published" && trial?.window === undefined) return;
  if (!trial || version.state !== "testing" || !version.testing || version.testing.revision !== trial.window ||
      !testable(version.plan)) throw new RunError("release_gate", "A person must publish this exact version for ordinary projects or authorize a registered test.");
  const w = version.testing;
  if (!remainingTests(version, at) || maximumCost(version.plan) * (w.started + 1) > w.maxCostMicros)
    throw new RunError("release_gate", "The test authorization has expired or reached its project limit.");
  return { ...version, rev: version.rev + 1, testing: { ...w, started: w.started + 1 } };
}
