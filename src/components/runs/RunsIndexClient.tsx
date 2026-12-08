"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import useSWR from "swr";
import { PageShell } from "@/components/layouts/archetypes";
import { RelativeTime } from "@/components/ledger/relative-time";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Group, GroupList, GroupRow, GroupSkeleton, MetaPill, useGroupState } from "@/components/ui/group-list";
import { Pulse } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { useNow } from "@/lib/now";
import { actorName, formatDuration, isActive, runDuration, ts, type RunSummary } from "@/components/runs/run-format";
import { useIntro } from "@/lib/onboarding";
import type { ApiError } from "@/lib/swr";

type GroupId = "running" | "waiting" | "failed" | "done";

/** The four states a person scans for, in the order they need attention. Canceled runs are done. */
const GROUPS: Array<{ id: GroupId; title: string; has: (row: RunSummary) => boolean }> = [
  { id: "running", title: "Running", has: (row) => row.status === "running" },
  { id: "waiting", title: "Waiting on approval", has: (row) => row.status === "waiting_approval" },
  { id: "failed", title: "Failed", has: (row) => row.status === "failed" },
  { id: "done", title: "Done", has: (row) => row.status === "completed" || row.status === "canceled" }
];
const LABELS = Object.fromEntries(GROUPS.map((g) => [g.id, g.title]));

const POLL_MS = 5000;

export function RunsIndexClient(): ReactNode {
  useIntro("runs");
  const groups = useGroupState("runs");
  const now = useNow();
  const { data, error: loadError } = useSWR<RunSummary[], ApiError>("/api/runs", {
    // Keep live runs moving without a reload: poll only while something can still change.
    refreshInterval: (latest) => (latest?.some((row) => isActive(row.status)) ? POLL_MS : 0)
  });
  const rows = data ?? [];
  const loading = data === undefined && !loadError;

  const row = (run: RunSummary): ReactNode => {
    const duration = formatDuration(runDuration(run, now));
    const step = isActive(run.status) ? run.currentStepTitle : run.status === "completed" ? undefined : run.stoppedAtTitle;
    return (
      <GroupRow
        key={run.id}
        href={`/runs/${run.id}`}
        title={run.systemName}
        meta={
          <>
            {step ? <MetaPill tone={run.status === "failed" ? "late" : run.status === "waiting_approval" ? "warn" : undefined}>{step}</MetaPill> : null}
            {run.status === "canceled" ? <MetaPill>Canceled</MetaPill> : null}
            <span className="min-w-0 truncate text-xs text-faint max-md:hidden">{actorName(run.startedBy)}</span>
          </>
        }
        right={
          <>
            {duration ? <span className="tabular text-xs text-faint max-sm:hidden">{duration}</span> : null}
            <RelativeTime at={ts(run.startedAt)} />
          </>
        }
      />
    );
  };

  return (
    <PageShell measure="page">
      <PageHeader title="Runs" description="Every time an agent or a person walks a workflow, newest first." />

      {loadError ? (
        <Banner role="critical" title="Runs could not be loaded" className="mb-4">
          {loadError.message}
        </Banner>
      ) : null}

      {!loading && rows.length === 0 && !loadError ? (
        <EmptyState
          art="activity"
          icon={Pulse}
          title="No runs yet"
          body="A run starts when an agent picks up a workflow over MCP or the API, or when someone starts one from a workflow's run history."
          action={
            <Button asChild variant="secondary" size="md">
              <Link href="/dashboard">Open workflows</Link>
            </Button>
          }
        />
      ) : (
        <GroupList state={groups} hiddenLabels={LABELS} bleed aria-label="Runs">
          {loading ? (
            <GroupSkeleton rows={4} />
          ) : (
            GROUPS.map((g) => {
              const members = rows.filter(g.has);
              return (
                <Group key={g.id} id={g.id} title={g.title} count={members.length} state={groups}>
                  {members.length ? members.map(row) : null}
                </Group>
              );
            })
          )}
        </GroupList>
      )}
    </PageShell>
  );
}
