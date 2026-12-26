"use client";

import type { reviews } from "@/domain/cloud/overview";
import type { ReactNode } from "react";
import useSWR from "swr";
import { PageShell } from "@/components/layouts/archetypes";
import { RelativeTime } from "@/components/ledger/relative-time";
import { Banner } from "@/components/ui/banner";
import { EmptyState } from "@/components/ui/empty-state";
import { Group, GroupList, GroupRow, GroupSkeleton, MetaPill, useGroupState } from "@/components/ui/group-list";
import { Stamp } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import type { WorkflowRun } from "@/domain/runs/types";
import { actorName, callApi, ts, type RunSummary } from "@/components/runs/run-format";
import { useIntro } from "@/lib/onboarding";
import { fetcher, type ApiError } from "@/lib/swr";

type Waiting = RunSummary & { waitingSince?: string; approverRole?: string };
type Decided = { key: string; runId: string; systemName: string; stepTitle: string; decision: "approved" | "rejected" | "sent_back"; by: string; at?: string };

const POLL_MS = 10000;
const DECIDED_POLL_MS = 30000;
/** How many finished runs are read for their decisions: the recent ones, not the whole history. */
const DECIDED_RUNS = 20;

const DECISION: Record<Decided["decision"], { label: string; tone?: "live" | "late" | "warn" }> = {
  approved: { label: "Approved", tone: "live" },
  rejected: { label: "Rejected", tone: "late" },
  sent_back: { label: "Sent back", tone: "warn" }
};

/** Waiting runs, each with the moment it reached its approval, longest wait first. */
async function loadWaiting(): Promise<Waiting[]> {
  const summaries = await fetcher<RunSummary[]>("/api/runs?status=waiting_approval");
  const detailed = await Promise.all(
    summaries.map(async (summary): Promise<Waiting> => {
      const detail = await callApi<{ run: WorkflowRun }>(`/api/runs/${summary.id}`);
      if (!detail.ok) return summary;
      const run = detail.data.run;
      const current = run.steps[run.steps.length - 1];
      return { ...summary, waitingSince: current?.startedAt, approverRole: run.currentNodeId ? run.snapshot.steps[run.currentNodeId]?.approverRole : undefined };
    })
  );
  detailed.sort((a, b) => (ts(a.waitingSince ?? a.startedAt) ?? 0) - (ts(b.waitingSince ?? b.startedAt) ?? 0));
  return detailed;
}

/** Approvals someone already decided, read from the steps of the most recent runs, newest first. */
async function loadDecided(): Promise<Decided[]> {
  const summaries = await fetcher<RunSummary[]>("/api/runs");
  const recent = summaries.slice(0, DECIDED_RUNS);
  const runs = await Promise.all(recent.map((s) => callApi<{ run: WorkflowRun }>(`/api/runs/${s.id}`)));
  const out: Decided[] = [];
  for (const res of runs) {
    if (!res.ok) continue;
    const run = res.data.run;
    for (const step of run.steps) {
      if (!step.approval) continue;
      out.push({ key: `${run.id}:${step.index}`, runId: run.id, systemName: run.systemName, stepTitle: step.nodeTitle, decision: step.approval.decision, by: actorName(step.approval.by), at: step.completedAt ?? step.startedAt });
    }
  }
  out.sort((a, b) => (ts(b.at) ?? 0) - (ts(a.at) ?? 0));
  return out;
}

/**
 * The approval inbox: what waits for a person, then what was already decided. A run's summary does not say when
 * its current step began, so each waiting run's record is read for the moment it reached the approval: that, not
 * the run's start, is how long someone has been waiting.
 */
export function ApprovalsClient(): ReactNode {
  useIntro("approvals");
  const groups = useGroupState("approvals");
  const { data, error: loadError } = useSWR<Waiting[], ApiError>("approvals:waiting", loadWaiting, { refreshInterval: POLL_MS });
  const { data: decided } = useSWR<Decided[], ApiError>("approvals:decided", loadDecided, { refreshInterval: DECIDED_POLL_MS });
  const { data: projects, error: projectError } = useSWR<Awaited<ReturnType<typeof reviews>>>("/api/cloud?reviews");
  const rows = data ?? (loadError ? [] : null);
  const error = loadError?.message ?? null;
  const past = decided ?? [];

  return (
    <PageShell measure="page">
      <PageHeader title="Approvals" description="Review project tasks, reconcile uncertain actions and decide workflow approvals." />
      {projectError && <Banner role="critical" title="Project reviews could not be loaded">Refresh the page to try again.</Banner>}
      {!!projects?.items.length && <GroupList state={groups} hiddenLabels={{ projects: "Project decisions" }} bleed aria-label="Project decisions">
        <Group id="projects" title="Project decisions" count={projects.items.length} state={groups}>
          {projects.items.map((item) => <GroupRow key={item.project + item.id} href={"/projects/" + item.project + "?task=" + item.id}
            title={item.title} meta={<><MetaPill>{item.name}</MetaPill><MetaPill tone="warn">{item.kind === "review" ? "Review" : "Reconcile"}</MetaPill></>}
            right={<RelativeTime at={item.at} />} />)}
        </Group>
      </GroupList>}

      {error ? (
        <Banner role="critical" title="Approvals could not be loaded" className="mb-4">
          {error}
        </Banner>
      ) : null}

      {rows !== null && rows.length === 0 && past.length === 0 && !projects?.items.length && !projectError ? (
        <EmptyState
          art="notes"
          icon={Stamp}
          title="Nothing is waiting for you"
          body="When a run reaches a human approval step, it stops here until someone approves it, rejects it or sends it back to an earlier step."
        />
      ) : (
        <GroupList state={groups} hiddenLabels={{ pending: "Pending", decided: "Decided" }} bleed aria-label="Approvals">
          {rows === null ? (
            <GroupSkeleton rows={3} />
          ) : (
            <>
              <Group id="pending" title="Pending" count={rows.length} state={groups} empty="Nothing is waiting for you">
                {rows.map((row) => (
                  <GroupRow
                    key={row.id}
                    href={`/runs/${row.id}`}
                    title={row.currentStepTitle ?? "Approval"}
                    meta={
                      <>
                        <MetaPill>{row.systemName}</MetaPill>
                        {row.approverRole ? <MetaPill tone="warn">{`${row.approverRole} or above`}</MetaPill> : null}
                        <span className="min-w-0 truncate text-xs text-faint max-md:hidden">{actorName(row.startedBy)}</span>
                      </>
                    }
                    right={<RelativeTime at={ts(row.waitingSince ?? row.startedAt)} />}
                  />
                ))}
              </Group>
              <Group id="decided" title="Decided" count={past.length} state={groups}>
                {past.map((d) => (
                  <GroupRow
                    key={d.key}
                    href={`/runs/${d.runId}`}
                    title={d.stepTitle}
                    muted
                    meta={
                      <>
                        <MetaPill tone={DECISION[d.decision].tone}>{DECISION[d.decision].label}</MetaPill>
                        <MetaPill>{d.systemName}</MetaPill>
                        <span className="min-w-0 truncate text-xs text-faint max-md:hidden">{d.by}</span>
                      </>
                    }
                    right={<RelativeTime at={ts(d.at)} />}
                  />
                ))}
              </Group>
            </>
          )}
        </GroupList>
      )}
    </PageShell>
  );
}
