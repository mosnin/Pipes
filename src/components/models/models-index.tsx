"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PageShell } from "@/components/layouts/archetypes";
import { RelativeTime } from "@/components/ledger/relative-time";
import { callApi } from "@/components/runs/run-format";
import { Button } from "@/components/ui/button";
import { Group, GroupList, GroupRow, useGroupState } from "@/components/ui/group-list";
import { PageHeader } from "@/components/ui/page-header";
import { SectionTitle } from "@/components/ui/panel";
import { useToast } from "@/components/ui/toast";
import type { ModelSummary, SystemModel } from "@/domain/dynamics/service";
import { Term } from "./term";

type TemplateCard = { id: string; name: string; term: string; summary: string };

/** The workspace's system models, and the archetypes to start one from. */
export function ModelsIndex({ models, templates, canEdit }: { models: ModelSummary[]; templates: TemplateCard[]; canEdit: boolean }): ReactNode {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const groups = useGroupState("models");

  async function create(templateId?: string) {
    setBusy(templateId ?? "blank");
    const result = await callApi<{ model: SystemModel }>("/api/models", { method: "POST", body: templateId ? { templateId } : { name: "Untitled model" } });
    setBusy(null);
    if (!result.ok) return toast(result.message, { tone: "error" });
    router.push(`/models/${result.data.model.id}`);
  }

  return (
    <PageShell measure="page">
      <PageHeader
        title="Models"
        description={
          <>
            What accumulates, what feeds back on what, and which <Term id="feedback-loop">loop</Term> is in control.
          </>
        }
        actions={
          canEdit ? (
            <Button variant="primary" loading={busy === "blank"} onClick={() => create()}>
              New model
            </Button>
          ) : null
        }
      />
      <GroupList state={groups} hiddenLabels={{ models: "Your models" }} bleed flush aria-label="Models" className="mb-10">
        <Group id="models" title="Your models" count={models.length} state={groups} onAdd={canEdit ? () => create() : undefined} addLabel="New model" empty="No models yet. Start from an archetype below.">
          {models.map((m) => (
            <GroupRow
              key={m.id}
              href={`/models/${m.id}`}
              title={m.name}
              meta={<span className="min-w-0 truncate text-xs text-faint max-md:hidden">{m.description || `${m.nodes} parts, ${m.links} links`}</span>}
              right={<RelativeTime at={Date.parse(m.updatedAt)} />}
            />
          ))}
        </Group>
      </GroupList>
      <section>
        <SectionTitle>
          <Term id="system-archetype">Archetypes</Term>
        </SectionTitle>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Model templates">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-col gap-2 rounded-14 border border-border bg-card p-4">
              <h3 className="t-body-strong text-ink">
                <Term id={t.term}>{t.name}</Term>
              </h3>
              <p className="flex-1 t-caption leading-relaxed text-muted-foreground">{t.summary}</p>
              {canEdit ? (
                <Button size="xs" className="self-start" loading={busy === t.id} onClick={() => create(t.id)}>
                  Use
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
