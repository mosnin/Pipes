"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PageShell } from "@/components/layouts/archetypes";
import { RelativeTime } from "@/components/ledger/relative-time";
import { StatusPill, type SignalRole } from "@/components/ledger/status";
import { actorName, callApi } from "@/components/runs/run-format";
import { Button } from "@/components/ui/button";
import { GroupedList, GroupedRow } from "@/components/ui/grouped-list";
import { PageHeader } from "@/components/ui/page-header";
import { SectionTitle } from "@/components/ui/panel";
import { useToast } from "@/components/ui/toast";
import type { Loop, LoopState, LoopVersion } from "@/domain/loops/types";

const STATE_LABEL: Record<LoopState, string> = { draft: "Draft", active: "Active", paused: "Paused", archived: "Archived" };
const STATE_ROLE: Record<LoopState, SignalRole> = { draft: "neutral", active: "positive", paused: "caution", archived: "neutral" };
const AUTONOMY_LABEL = { propose: "Proposes only", act_with_approval: "Acts with approval" } as const;

function triggerSummary(version: LoopVersion): string {
  return version.content.triggers.map((t) => (t.type === "manual" ? "Manual" : `Schedule ${t.cron} (${t.tz})`)).join(", ");
}

/**
 * A loop and its versions, newest first. Read-only except for the person who may run it: they
 * activate a version or pause the loop. An agent's proposal shows here until they do.
 */
export function LoopView({ loop, versions, canManage }: { loop: Loop; versions: LoopVersion[]; canManage: boolean }): ReactNode {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const live = loop.state !== "archived";

  async function act(action: "activate" | "pause", versionId?: string) {
    setBusy(versionId ?? action);
    const result = await callApi<{ loop: Loop }>(`/api/loops/${loop.id}`, { method: "POST", body: { action, versionId } });
    setBusy(null);
    if (!result.ok) return toast(result.message, { tone: "error" });
    toast(action === "pause" ? "Loop paused" : "Version activated");
    router.refresh();
  }

  return (
    <PageShell measure="page">
      <PageHeader
        kicker="Loop"
        title={loop.name}
        description={loop.objective}
        meta={<StatusPill role={STATE_ROLE[loop.state]}>{STATE_LABEL[loop.state]}</StatusPill>}
        actions={
          canManage && loop.state === "active" ? (
            <Button loading={busy === "pause"} onClick={() => act("pause")}>
              Pause
            </Button>
          ) : null
        }
      />
      <SectionTitle>Versions</SectionTitle>
      <GroupedList aria-label="Loop versions">
        {[...versions].reverse().map((version) => {
          const active = version.id === loop.activeVersionId;
          return (
            <GroupedRow
              key={version.id}
              title={`Version ${version.seq}`}
              subtitle={`${actorName(version.proposedBy)} · ${triggerSummary(version)} · ${AUTONOMY_LABEL[version.content.autonomy]}`}
              trailing={
                active && loop.state === "active" ? (
                  <StatusPill role="positive">Active</StatusPill>
                ) : canManage && live ? (
                  <Button size="xs" loading={busy === version.id} onClick={() => act("activate", version.id)}>
                    Activate
                  </Button>
                ) : (
                  <RelativeTime at={Date.parse(version.proposedAt)} />
                )
              }
            />
          );
        })}
      </GroupedList>
    </PageShell>
  );
}
