"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { SettingsSection } from "@/components/settings/SettingsShell";
import { StatusPill, type SignalRole } from "@/components/ledger/status";
import { FactList, sentenceCase } from "@/components/settings/fact-list";
import type { Area, InstallationConfig, Setup } from "@/lib/admin/configuration";
import type { InstallationFacts } from "@/lib/admin/installation";

const signals: Record<Setup["status"], SignalRole> = {
  configured: "neutral", incomplete: "caution", missing: "caution", off: "neutral"
};

function download(deployment: InstallationConfig, installation: InstallationFacts, checkedAt: string) {
  // Export only the status vocabulary, never the surrounding admin response.
  const checks = deployment.rows.map(({ key, area, status }) => ({ key, area, status }));
  const report = { version: 1, checkedAt, checks, installation };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "fabric1-installation.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function InstallationReview({ deployment, installation, checkedAt }: {
  deployment: InstallationConfig;
  installation: InstallationFacts;
  checkedAt: string;
}) {
  const [area, setArea] = useState<Area>("access");
  const rows = deployment.rows.filter((row) => row.area === area);
  const ready = rows.filter((row) => row.status === "configured").length;
  const local = installation.organization === "local";
  const subscriptions = installation.subscriptions === "complete" || installation.subscriptions === "incomplete";
  return <>
    <SettingsSection
      title="Deployment checks"
      description="Review server settings before rollout. Test sign-in, event delivery and agent access separately."
      action={<Button size="sm" variant="secondary" onClick={() => download(deployment, installation, checkedAt)}>Export checks</Button>}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Segmented<Area> label="Settings to check" value={area} onValueChange={setArea} options={[
          { value: "access", label: "Sign-in" }, { value: "organization", label: "Admetos" }, { value: "feature", label: "Optional" }
        ]} />
        <span className="t-caption text-ink-3" aria-live="polite">{ready} of {rows.length} configured</span>
      </div>
      <Card>
        <ul>
          {rows.map((row) => (
            <li key={row.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-hairline px-4 py-3 first:border-t-0">
              <div className="min-w-0 flex-1">
                <div className="t-body-strong text-ink">{row.name}</div>
                <p className="t-caption mt-1 text-ink-2">{row.note}</p>
              </div>
              <StatusPill role={signals[row.status]}>{sentenceCase(row.status)}</StatusPill>
            </li>
          ))}
        </ul>
      </Card>
    </SettingsSection>

    <SettingsSection title="Workspace connection" description={local
      ? "This workspace uses local data. Check subscriptions in a connected installation."
      : "Counts cover stored subscriptions that match this endpoint and open with the current key. Verify delivery with a test event."}>
      <Card>
        <FactList facts={[
          { label: "Admetos organization", value: local ? "Local workspace" : sentenceCase(installation.organization) },
          { label: "Convex event publisher", value: local ? "Unchecked" : sentenceCase(installation.publisher) },
          { label: "Readable subscriptions", value: subscriptions ? `${installation.readable} of ${installation.expected}` :
            local ? "Unchecked" : sentenceCase(installation.subscriptions) },
          { label: "Checked", value: <time dateTime={checkedAt}>{new Date(checkedAt).toLocaleString()}</time> }
        ]} />
      </Card>
    </SettingsSection>
  </>;
}
