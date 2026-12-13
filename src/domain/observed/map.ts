/**
 * The observed map of one workflow: what was designed beside what runs actually did.
 *
 * Designed is the workflow as it stands (its steps and routes). Observed is the run journal: every
 * step a run entered and every hop from one step to the next. Nothing here is a second data
 * source; a run already records both. The diff names three things a design review needs and the
 * editor cannot show:
 *
 * - steps designed but never seen (no run ever entered them),
 * - routes designed but never taken,
 * - flows seen but never designed (a hop between two steps with no route between them now: a
 *   send-back, a route since deleted, or a run of an older version).
 *
 * Pure: the same design and runs give the same map. Counts and ids only, never a step's output.
 */
import type { SnapshotNode, WorkflowRun, WorkflowSnapshot } from "@/domain/runs/types";

/** Node types that never take part in a run (engine.ts), so they are never "unseen". */
const NON_FLOW_TYPES = new Set(["Annotation", "Reference"]);

export type ObservedStep = {
  nodeId: string;
  title: string;
  type: string;
  /** Times a run entered the step, loops and send-backs included. */
  visits: number;
  /** Runs that entered it at least once. */
  runs: number;
  /** Runs whose last step it was when they failed. */
  failedHere: number;
};

export type ObservedRoute = {
  pipeId: string;
  fromNodeId: string;
  toNodeId: string;
  label?: string;
  /** Times a run took it. */
  volume: number;
};

export type UndesignedFlow = {
  fromNodeId: string;
  toNodeId: string;
  fromTitle: string;
  toTitle: string;
  volume: number;
  /** Why the hop had no route: a person sent the work back, or the route is not in the design now. */
  reason: "sent_back" | "not_in_design";
};

export type ObservedMap = {
  /** Runs read, newest first, at most `limit`. */
  runsRead: number;
  /** The run count before the limit cut it. */
  runsTotal: number;
  window?: { from: string; to: string };
  steps: ObservedStep[];
  routes: ObservedRoute[];
  unseenSteps: string[];
  unseenRoutes: string[];
  undesigned: UndesignedFlow[];
  /** Steps a run entered that the design no longer has. */
  retiredSteps: Array<{ nodeId: string; title: string; visits: number }>;
  coverage: { steps: { seen: number; designed: number }; routes: { taken: number; designed: number } };
};

export const OBSERVED_RUN_LIMIT = 500;

/** Runs newest first, cut to the limit, so a busy workflow stays affordable to read. */
export function newestRuns(runs: readonly WorkflowRun[], limit = OBSERVED_RUN_LIMIT): WorkflowRun[] {
  return [...runs].sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : a.id < b.id ? 1 : -1)).slice(0, Math.max(0, limit));
}

export function observedMap(design: WorkflowSnapshot, allRuns: readonly WorkflowRun[], limit = OBSERVED_RUN_LIMIT): ObservedMap {
  const runs = newestRuns(allRuns, limit);
  const flow = design.nodes.filter((n) => !NON_FLOW_TYPES.has(n.type));
  const designedIds = new Set(flow.map((n) => n.id));
  const steps = new Map<string, ObservedStep>(flow.map((n) => [n.id, { nodeId: n.id, title: n.title, type: n.type, visits: 0, runs: 0, failedHere: 0 }]));
  const pipes = design.pipes.filter((p) => designedIds.has(p.fromNodeId) && designedIds.has(p.toNodeId));
  const routes = new Map<string, ObservedRoute>(
    pipes.map((p) => {
      const r = design.routes[p.id];
      const label = r?.label || r?.conditionLabel || undefined;
      return [p.id, { pipeId: p.id, fromNodeId: p.fromNodeId, toNodeId: p.toNodeId, ...(label ? { label } : {}), volume: 0 }];
    })
  );
  const byPair = new Map<string, string>();
  for (const p of pipes) if (!byPair.has(`${p.fromNodeId}>${p.toNodeId}`)) byPair.set(`${p.fromNodeId}>${p.toNodeId}`, p.id);
  const undesigned = new Map<string, UndesignedFlow>();
  const retired = new Map<string, { nodeId: string; title: string; visits: number }>();
  const titleOf = (run: WorkflowRun, nodeId: string): string => steps.get(nodeId)?.title ?? run.snapshot.nodes.find((n: SnapshotNode) => n.id === nodeId)?.title ?? nodeId;

  for (const run of runs) {
    const entered = new Set<string>();
    run.steps.forEach((s, i) => {
      const step = steps.get(s.nodeId);
      if (step) {
        step.visits++;
        if (!entered.has(s.nodeId)) step.runs++;
      } else {
        const prev = retired.get(s.nodeId);
        retired.set(s.nodeId, { nodeId: s.nodeId, title: prev?.title ?? s.nodeTitle, visits: (prev?.visits ?? 0) + 1 });
      }
      entered.add(s.nodeId);
      const next = run.steps[i + 1];
      if (!next) return;
      // The route the step recorded, when it is still in the design and joins these two steps.
      const recorded = s.pipeId ? routes.get(s.pipeId) : undefined;
      const pipeId = recorded && recorded.fromNodeId === s.nodeId && recorded.toNodeId === next.nodeId ? recorded.pipeId : byPair.get(`${s.nodeId}>${next.nodeId}`);
      if (pipeId) {
        routes.get(pipeId)!.volume++;
        return;
      }
      const key = `${s.nodeId}>${next.nodeId}`;
      const prev = undesigned.get(key);
      const reason = s.approval?.decision === "sent_back" || s.outcome === "sent_back" ? "sent_back" : "not_in_design";
      undesigned.set(key, {
        fromNodeId: s.nodeId,
        toNodeId: next.nodeId,
        fromTitle: titleOf(run, s.nodeId),
        toTitle: titleOf(run, next.nodeId),
        volume: (prev?.volume ?? 0) + 1,
        // A hop is a send-back only while every time it was seen was one.
        reason: prev && prev.reason !== reason ? "not_in_design" : reason
      });
    });
    const last = run.steps[run.steps.length - 1];
    if (run.status === "failed" && last) {
      const step = steps.get(last.nodeId);
      if (step) step.failedHere++;
    }
  }

  const stepList = [...steps.values()];
  const routeList = [...routes.values()];
  const starts = runs.map((r) => r.startedAt).sort();
  const byVolume = <T extends { volume: number }>(a: T, b: T, ka: string, kb: string) => b.volume - a.volume || (ka < kb ? -1 : ka > kb ? 1 : 0);
  return {
    runsRead: runs.length,
    runsTotal: allRuns.length,
    ...(starts.length ? { window: { from: starts[0], to: starts[starts.length - 1] } } : {}),
    steps: stepList,
    routes: routeList,
    unseenSteps: runs.length ? stepList.filter((s) => s.visits === 0).map((s) => s.nodeId) : [],
    unseenRoutes: runs.length ? routeList.filter((r) => r.volume === 0).map((r) => r.pipeId) : [],
    undesigned: [...undesigned.values()].sort((a, b) => byVolume(a, b, `${a.fromNodeId}>${a.toNodeId}`, `${b.fromNodeId}>${b.toNodeId}`)),
    retiredSteps: [...retired.values()].sort((a, b) => b.visits - a.visits || (a.nodeId < b.nodeId ? -1 : 1)),
    coverage: {
      steps: { seen: stepList.filter((s) => s.visits > 0).length, designed: stepList.length },
      routes: { taken: routeList.filter((r) => r.volume > 0).length, designed: routeList.length }
    }
  };
}
