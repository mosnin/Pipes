import type { WorkflowRails } from "@/domain/rails/types";
import type { Actor, WorkflowSnapshot } from "@/domain/runs/types";

/**
 * A loop is a standing objective, how its progress is measured, and the workflow version that
 * pursues it. The head (`Loop`) is mutable: name, state and which version is active. Each version's
 * content is written once and named by its hash, so a run, a grade or a decision that points at a
 * version always points at what actually ran. See docs/loops.md.
 */

export const LOOP_STATES = ["draft", "active", "paused", "archived"] as const;
export type LoopState = (typeof LOOP_STATES)[number];

/** Slice 1 accepts these two; event and condition triggers come with the bus consumer. */
export type LoopTrigger = { type: "manual" } | { type: "schedule"; cron: string; tz: string };

/** The ceiling on what a loop's runs may do. `act` (no person in the loop) is not offered yet. */
export const LOOP_AUTONOMY = ["propose", "act_with_approval"] as const;
export type LoopAutonomy = (typeof LOOP_AUTONOMY)[number];

/** Operate calibration's vocabulary, so a grade reads the same in both products. */
export const MEASURE_DIRECTIONS = ["up", "down", "at_most", "at_least", "unchanged"] as const;
export type MeasureDirection = (typeof MEASURE_DIRECTIONS)[number];

export type LoopMeasure = {
  /** Stable across versions, so a history can span them. */
  id: string;
  label: string;
  unit?: string;
  /** A read source. Only built-in loop metrics resolve automatically. */
  source: { tool: string; args: Record<string, unknown>; path: string };
  direction: MeasureDirection;
  target?: number;
  /** ISO 8601 duration to grade after, for example P7D. */
  horizon: string;
};

/** The workflow version a loop version pins: the run snapshot whose hash is `versionId`. */
export type PinnedWorkflow = { workflowId: string; versionId: string; contentHash: string };

export type LoopVersionContent = {
  objective: string;
  measures: LoopMeasure[];
  workflow: PinnedWorkflow;
  triggers: LoopTrigger[];
  autonomy: LoopAutonomy;
  rails?: WorkflowRails;
  /** Catalog skill names the performer should load. */
  skills: string[];
};

export type Loop = {
  id: string;
  workspaceId: string;
  /** The workflow (system) the loop runs. */
  systemId: string;
  name: string;
  /** Fixed for the loop's life: a different objective is a different loop. */
  objective: string;
  state: LoopState;
  activeVersionId?: string;
  latestVersionId: string;
  versionCount: number;
  createdBy: Actor;
  createdAt: string;
  updatedAt: string;
  activatedBy?: Actor;
  activatedAt?: string;
  /** Separate from the version so a pause and reactivation never pool their cohorts. */
  activationId?: string;
  /** Explicitly enabled by a manager for this activation. Older proposals are inert. */
  schedulesEnabled?: boolean;
  /** Computed on read from current access. Never stored in a loop version. */
  scheduleBlocked?: boolean;
  /** Compare and set: a head write lands only if this has not moved. */
  rev: number;
};

/** Immutable record in the same conditional commit as the active pin. */
export type LoopActivation = {
  id: string;
  loopId: string;
  versionId: string;
  workflowVersionId: string;
  previous?: { versionId: string; workflowVersionId: string; activationId?: string };
  revision: number;
  at: string;
  by: { type: "user"; id: string };
  schedules: boolean;
  sample: number;
  gate: "not_requested" | "same_workflow" | "passed" | "paired";
  replayId?: string;
};

export type LoopVersion = {
  id: string;
  loopId: string;
  workspaceId: string;
  /** 1 for the first version, in publish order. */
  seq: number;
  content: LoopVersionContent;
  /** Full sha256 of the canonical content. */
  contentHash: string;
  proposedBy: Actor;
  proposedAt: string;
};

/** A workflow version: a frozen run snapshot, stored once so a loop can pin it. */
export type StoredWorkflowVersion = {
  systemId: string;
  versionId: string;
  contentHash: string;
  snapshot: WorkflowSnapshot;
  frozenAt: string;
};
