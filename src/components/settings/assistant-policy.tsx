"use client";

import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import type { AgentPolicy } from "@/domain/agent_builder/policy";
import { presetFor, presets } from "@/domain/agent_builder/presets";
import { Switch } from "@/components/motion/switch";
import { SettingsSection } from "./SettingsShell";
import { sentenceCase } from "./fact-list";
import { Select } from "@/components/ui/select";
import { Field, Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { Saved } from "@/components/ui/icon";
import { chime } from "@/lib/sounds";
import { workspaceHeaders } from "@/lib/workspace-request";
import { apiErrorMessage } from "@/components/shell/api-error";

async function request(policy?: AgentPolicy) {
  const res = await fetch("/api/agent/policy", { cache: "no-store", method: policy ? "POST" : "GET",
    headers: { ...workspaceHeaders(), "content-type": "application/json" },
    body: policy ? JSON.stringify({ ...policy, expectedUpdatedAt: policy.updatedAt }) : undefined });
  const row = await res.json().catch(() => null);
  if (!res.ok || !row?.ok) throw new Error(apiErrorMessage(row, "Could not load the assistant policy."));
  return row as { data: AgentPolicy; canManage?: boolean };
}

function Row({ label, text, children, stack }: { label: string; text: string; children: ReactNode; stack?: boolean }) {
  return <div className={stack ? "flex flex-col gap-2 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4" :
    "flex items-center justify-between gap-4 border-b border-border py-3"}>
    <div className="min-w-0"><div className="t-body">{label}</div><div className="t-caption mt-0.5 text-ink-3">{text}</div></div>
    {children}
  </div>;
}

export function AssistantPolicy() {
  const field = useId();
  const toast = useToast();
  const [saved, setSaved] = useState<AgentPolicy>();
  const [draft, setDraft] = useState<AgentPolicy>();
  const [canManage, setManage] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const row = await request();
      setSaved(row.data);
      setDraft(row.data);
      setManage(!!row.canManage);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load settings."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const failure = error && <div role="alert" className="t-body flex flex-wrap items-center justify-between gap-2 py-2">
    {error}<Button size="sm" variant="secondary" disabled={busy} onClick={() => void load()}>Reload settings</Button>
  </div>;
  if (!draft) return failure || <Skeleton className="h-40 w-full" />;
  const { risk, approval } = draft;
  const preset = presetFor(draft.presetId);
  const disabled = busy || !canManage;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const edits = !draft.tool.forbiddenTools.includes("propose_graph_actions") &&
    (!draft.tool.allowedTools.length || draft.tool.allowedTools.includes("propose_graph_actions"));
  const strict = preset.reviewHint === "strict" || risk.posture === "conservative" || approval.strictness === "strict";
  const limit = Math.min(preset.limit, risk.maxProposalBatchSize);
  const update = (patch: Partial<AgentPolicy>) => setDraft({ ...draft, ...patch });
  const riskChange = (patch: Partial<typeof risk>) => update({ risk: { ...risk, ...patch } });
  const save = async () => {
    if (!dirty || disabled) return;
    setBusy(true);
    setError("");
    try {
      const row = await request(draft);
      setSaved(row.data);
      setDraft(row.data);
      chime(Saved);
      toast("Assistant settings saved for new runs");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save settings."); }
    finally { setBusy(false); }
  };
  const numeric = (key: "maxProposalBatchSize" | "maxAutoAppliedActionsPerRun", label: string, min: number) =>
    <Field label={label} htmlFor={field + key}>
      <Input id={field + key} type="number" inputMode="numeric" min={min} required step={1}
        value={Number.isFinite(risk[key]) ? risk[key] : ""} disabled={disabled}
        onChange={(e) => riskChange({ [key]: e.target.valueAsNumber })} />
    </Field>;
  return <SettingsSection title="Builder policy" description={canManage
    ? "Changes apply to new assistant runs. Workflows with their own policy keep those settings."
    : "A workspace owner or administrator can change these defaults."}>
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Builder preset" htmlFor={field + "preset"}>
          <Select id={field + "preset"} value={preset.id} disabled={disabled} className="w-full" aria-label="Builder preset"
            onValueChange={(id) => update({ presetId: presetFor(id).id })}
            options={presets.map((p) => ({ value: p.id, label: p.name }))} />
        </Field>
        <Field label="Risk posture" htmlFor={field + "posture"}>
          <Select id={field + "posture"} value={risk.posture} disabled={disabled} className="w-full" aria-label="Risk posture"
            onValueChange={(v) => riskChange({ posture: v as typeof risk.posture })}
            options={["conservative", "balanced", "aggressive"].map((value) => ({ value, label: sentenceCase(value) }))} />
        </Field>
      </div>
      <p className="t-caption mt-2 mb-4 text-ink-3">{preset.direction} Each proposal batch can include up to {limit || "—"} edits.</p>
      <div className="mb-2 grid grid-cols-2 gap-3">
        {numeric("maxProposalBatchSize", "Batch limit", 1)}
        {numeric("maxAutoAppliedActionsPerRun", "Automatic edits per run", 0)}
      </div>
      <Row label="Propose edits" text="Turn this off for analysis and recommendations only.">
        <Switch checked={edits} ariaLabel="Propose edits" disabled={disabled} onCheckedChange={(on) => {
          const tool = draft.tool;
          const name = "propose_graph_actions";
          const allowed = tool.allowedTools;
          update({ tool: { allowedTools: on && allowed.length && !allowed.includes(name) ? [...allowed, name] : allowed,
            forbiddenTools: [...tool.forbiddenTools.filter((x) => x !== name), ...(on ? [] : [name])] } });
        }} />
      </Row>
      <Row label="Apply low-risk edits" text={strict ? "The selected review rules require a person to approve each change."
        : "Subject to the run limit. Deletions always require review."}>
        <Switch ariaLabel="Apply low-risk edits" checked={edits && !strict && risk.safeAutoApplyEnabled && risk.maxAutoAppliedActionsPerRun > 0}
          disabled={disabled || !edits || strict || !risk.maxAutoAppliedActionsPerRun}
          onCheckedChange={(on) => riskChange({ safeAutoApplyEnabled: on })} />
      </Row>
      <Row label="Review structural changes" text="Require review for new nodes and connections, including annotations added as nodes.">
        <Switch ariaLabel="Review structural changes" checked={approval.requireApprovalForStructural} disabled={disabled || !edits}
          onCheckedChange={(on) => update({ approval: { ...approval, requireApprovalForStructural: on } })} />
      </Row>
      <Row stack label="Final reviewers" text="Only people in the selected roles can decide.">
        <Select size="sm" className="sm:w-52" value={approval.finalApproverRoles.includes("Admin") ? "team" : "owner"} disabled={disabled}
          aria-label="Final reviewers" onValueChange={(v) => update({ approval: { ...approval, finalApproverRoles: v === "team" ? ["Owner", "Admin"] : ["Owner"] } })}
          options={[{ label: "Owners and admins", value: "team" }, { label: "Owners only", value: "owner" }]} />
      </Row>
      {failure}
      {canManage && <div className="mt-4 flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={!dirty || busy} onClick={() => { setDraft(saved); setError(""); }}>Discard</Button>
        <Button type="submit" size="sm" disabled={!dirty || busy}>{busy ? "Saving…" : "Save changes"}</Button>
      </div>}
    </form>
  </SettingsSection>;
}
