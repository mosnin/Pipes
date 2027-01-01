import crypto from "node:crypto";
import type { Plan } from "@/domain/pipes_schema_v1/schema";
import type { DocumentsRepository, RepositorySet } from "@/lib/repositories/contracts";
import { RunError } from "@/domain/runs/engine";
import { FREE_MONTHLY_RUNS, START_METRIC, USAGE_KIND } from "./admission";
import { countReceipt, emptyCounters, usageTotals, type UsageEvent, type UsageMetric } from "./counters";

export { USAGE_KIND };
export type { UsageEvent, UsageMetric };

/** Included each month per plan; usage beyond it is billable (Pro, Builder) or blocked (Free). */
export const MONTHLY_INCLUDED: Record<Plan, Record<"runs" | "steps" | "calls", number>> = {
  Free: { runs: FREE_MONTHLY_RUNS, steps: 1_000, calls: 2_000 },
  Pro: { runs: 5_000, steps: 50_000, calls: 100_000 },
  Builder: { runs: 50_000, steps: 500_000, calls: 1_000_000 }
};

/** Overage prices in US cents per unit, for plans that allow overage. */
export const OVERAGE_CENTS: Record<"runs" | "steps" | "calls", number> = { runs: 0.5, steps: 0.05, calls: 0.01 };

export function monthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export type UsageSummary = {
  month: string;
  plan: Plan;
  totals: Record<"runs" | "steps" | "calls", number>;
  included: Record<"runs" | "steps" | "calls", number>;
  overage: Record<"runs" | "steps" | "calls", number>;
  overageCents: number;
  byMetric: Record<UsageMetric, number>;
  daily: Array<{ day: string; runs: number; steps: number; calls: number }>;
  /** Decision model calls this month and what they cost, in micro-dollars. */
  decisions: { fast: number; deliberate: number; costMicros: number };
};

/** Pluggable hook for a billing provider that charges metered usage. */
export interface UsageReporter {
  report(input: { workspaceId: string; metric: UsageMetric; quantity: number; at: string }): Promise<void>;
}

type Fields = Partial<Pick<UsageEvent, "systemId" | "runId" | "actorType" | "costMicros" | "quantity">> & { id?: string };
type UsageRow = { kind: string; id: string; workspaceId: string; refId: string; data: UsageEvent };
export type UsageCharge = { row: UsageRow; freeStart?: true };

function entry(workspaceId: string, metric: UsageMetric, at: string, fields: Fields): UsageRow {
  const month = at.slice(0, 7);
  const data: UsageEvent = {
    metric, at, month, quantity: fields.quantity ?? 1,
    ...(fields.systemId !== undefined && { systemId: fields.systemId }),
    ...(fields.runId !== undefined && { runId: fields.runId }),
    ...(fields.actorType !== undefined && { actorType: fields.actorType }),
    ...(fields.costMicros && { costMicros: Math.round(fields.costMicros) })
  };
  return { kind: USAGE_KIND, id: "use_" + (fields.id || crypto.randomUUID()), workspaceId,
    refId: workspaceId + ":" + month, data };
}

const quotaMessage = `The Free plan includes ${FREE_MONTHLY_RUNS} runs a month and this workspace has used them. Upgrade to keep running.`;

export function createUsageService(repos: RepositorySet, reporter?: UsageReporter) {
  // The durable record is part of the business transaction. The optional
  // external hook is best effort and only called by the winning writer.
  async function notify({ workspaceId, data: { metric, quantity, at } }: UsageRow) {
    if (!reporter) return;
    try { await reporter.report({ workspaceId, metric, quantity, at }); }
    catch { /* A reporter outage cannot undo or repeat a committed transition. */ }
  }

  return {
    notify,
    async prepareStart(workspaceId: string, plan: Plan, actorType: string, id: string, at: string, systemId?: string): Promise<UsageCharge> {
      // External repositories without an atomic quota check retain the
      // original preflight. Both built-in stores check inside the write.
      if (plan === "Free" && !repos.documents.atomicRunLimit) {
        const gate = await this.canStartRun(workspaceId, plan, at.slice(0, 7));
        if (!gate.allowed) throw new RunError("quota_exceeded", quotaMessage);
      }
      return {
        row: entry(workspaceId, START_METRIC, at, { id: "start_" + id, actorType, systemId,
          ...(systemId !== undefined && { runId: id }) }),
        ...(plan === "Free" && repos.documents.atomicRunLimit && { freeStart: true as const })
      };
    },

    prepareStep(workspaceId: string, systemId: string, runId: string, rev: number, at: string, actorType: string): UsageCharge {
      return { row: entry(workspaceId, "step_completed", at,
        { systemId, runId, actorType, id: `step_${runId}_${rev}` }) };
    },

    async commit(input: Parameters<DocumentsRepository["commit"]>[0], charge?: UsageCharge) {
      if (!charge) return repos.documents.commit(input);
      if (charge.row.workspaceId !== input.put.workspaceId) throw new Error("workspace_mismatch");
      const result = await repos.documents.commit({
        ...input, inserts: [...(input.inserts ?? []), charge.row],
        ...(charge.freeStart && { freeStart: true })
      });
      if (!result.ok && result.limit === "runs") throw new RunError("quota_exceeded", quotaMessage);
      return result;
    },

    /** Standalone events such as API calls have no parent transition. */
    async record(workspaceId: string, metric: UsageMetric, extra: Fields = {}) {
      const row = entry(workspaceId, metric, new Date().toISOString(), extra);
      const result = await repos.documents.commit({ put: { ...row, expectedRev: -1 } });
      if (result.ok) await notify(row);
    },

    async summary(workspaceId: string, plan: Plan, month = monthKey()): Promise<UsageSummary> {
      let counters = await repos.documents.monthlyUsage?.(workspaceId, month);
      if (!counters) {
        const docs = await repos.documents.list<UsageEvent>(USAGE_KIND, { workspaceId, refId: `${workspaceId}:${month}` });
        counters = emptyCounters();
        for (const doc of docs) countReceipt(counters, doc.data);
      }
      const { totals, byMetric, decisions, daily } = usageTotals(counters);
      const included = MONTHLY_INCLUDED[plan];
      const overage = {
        runs: Math.max(0, totals.runs - included.runs),
        steps: Math.max(0, totals.steps - included.steps),
        calls: Math.max(0, totals.calls - included.calls)
      };
      const overageCents = plan === "Free" ? 0 : Math.round(overage.runs * OVERAGE_CENTS.runs + overage.steps * OVERAGE_CENTS.steps + overage.calls * OVERAGE_CENTS.calls);
      return { month, plan, totals, included, overage, overageCents, byMetric, daily, decisions };
    },

    /** Free workspaces stop at their included runs; paid plans run on and pay overage. */
    async canStartRun(workspaceId: string, plan: Plan, month = monthKey()): Promise<{ allowed: boolean; reason?: string }> {
      if (plan !== "Free") return { allowed: true };
      const summary = await this.summary(workspaceId, plan, month);
      if (summary.totals.runs >= summary.included.runs) {
        return { allowed: false, reason: quotaMessage };
      }
      return { allowed: true };
    }
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
