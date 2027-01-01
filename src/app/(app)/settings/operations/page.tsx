"use client";

import { workspaceHeaders } from "@/lib/workspace-request";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { AssistantPolicy } from "@/components/settings/assistant-policy";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill, type SignalRole } from "@/components/ledger/status";
import { SettingsSection, SettingsShell } from "@/components/settings/SettingsShell";
import { RecordTable } from "@/components/settings/record-table";
import { sentenceCase } from "@/components/settings/fact-list";

const STATUS_ROLE: Record<string, SignalRole> = {
  active: "positive",
  published: "positive",
  candidate: "info",
  draft: "caution",
  retired: "neutral",
  archived: "neutral"
};


export default function OperationsSettingsPage() {
  type Version = { id: string; status: string };
  const [versions, setVersions] = useState<{ promptVersions: Version[]; strategyVersions: Version[] }>({ promptVersions: [], strategyVersions: [] });
  const [skills, setSkills] = useState<{ version: number; skillId: string; status: string }[]>([]);
  const [revision, setRevision] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const read = async (path: string) => {
      const out = await fetch("/api/agent/" + path, { headers: workspaceHeaders(), signal: controller.signal });
      const result = await out.json();
      if (!result.ok) throw new Error("unavailable");
      return result.data;
    };
    void Promise.allSettled([read("versions"), read("skills")]).then(([v, s]) => {
      if (controller.signal.aborted) return;
      if (v.status === "fulfilled") setVersions(v.value);
      if (s.status === "fulfilled") setSkills(s.value);
      setError(v.status === "rejected" || s.status === "rejected");
      setLoaded(true);
    });
    return () => controller.abort();
  }, [revision]);

  const status = (value: string) => <StatusPill role={STATUS_ROLE[value] ?? "neutral"}>{sentenceCase(value)}</StatusPill>;

  return (
    <SettingsShell title="Assistant settings" description="Control how the editor assistant proposes and reviews workflow changes. Project workers use the limits in their published system.">
      <AssistantPolicy />
      {error && <div className="flex flex-wrap items-center justify-between gap-2" role="alert">
        Could not load the assistant history.
        <Button size="sm" variant="secondary" onClick={() => setRevision((n) => n + 1)}>Try again</Button>
      </div>}
      <SettingsSection title="Prompt and strategy versions">
        <RecordTable
          loading={!loaded}
          noun="version"
          columns={[{ label: "Type", className: "w-[120px]" }, { label: "Id" }, { label: "Status", className: "w-[128px]" }]}
          rows={[
            ...versions.promptVersions.map((p) => ({ key: `prompt-${p.id}`, cells: ["Prompt", <span key="i" className="t-mono-hash">{p.id}</span>, status(p.status)] })),
            ...versions.strategyVersions.map((s) => ({ key: `strategy-${s.id}`, cells: ["Strategy", <span key="i" className="t-mono-hash">{s.id}</span>, status(s.status)] }))
          ]}
          empty={<EmptyState title="No versions recorded" body="Prompt and strategy versions appear here once an agent run is tuned." />}
        />
      </SettingsSection>

      <SettingsSection title="Skill bindings">
        <RecordTable
          loading={!loaded}
          noun="binding"
          columns={[{ label: "Skill" }, { label: "Version", numeric: true, className: "w-[96px]" }, { label: "Status", className: "w-[128px]" }]}
          rows={skills.map((s) => ({
            key: `${s.skillId}-${s.version}`,
            cells: [<span key="s" className="t-mono-hash">{s.skillId}</span>, String(s.version), status(s.status)]
          }))}
          empty={<EmptyState title="No skills bound" body="A skill binding pins the version of a skill agents in this workspace call." />}
        />
      </SettingsSection>
    </SettingsShell>
  );
}
