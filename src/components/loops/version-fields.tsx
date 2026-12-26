"use client";

import { useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Action, InputGroup } from "@/components/cloud/ui";
import type { LoopVersionContent } from "@/domain/loops/types";

const choices = [
  { value: "none", label: "No automatic target" },
  { value: "completionRate", label: "Completion rate (%)", key: "completion", unit: "%", threshold: "90" },
  { value: "p95Ms", label: "P95 time (seconds)", key: "latency", unit: "s", threshold: "60" },
  { value: "costPerCompletionMicros", label: "Cost per completion (USD)", key: "spend", unit: "USD", threshold: "1" }
];
const encode = (x: unknown) => JSON.stringify(x, null, 2);

export function useVersionFields(skills: { name: string }[], content?: LoopVersionContent) {
  const first = content?.triggers.find((t) => t.type === "schedule");
  const [autonomy, setAutonomy] = useState<string>(content?.autonomy ?? "propose");
  const [skill, setSkill] = useState(content?.skills[0] ?? "");
  const [measures, setMeasures] = useState(content?.measures.length ? encode(content.measures) : "");
  const [extra, setExtra] = useState(() => content?.triggers.filter((t) => t.type === "schedule" && t !== first) ?? []);
  const [cron, setCron] = useState(first?.cron ?? "");
  const [tz, setZone] = useState(first?.tz ?? "UTC");
  const [metric, setMetric] = useState("none");
  const [threshold, setThreshold] = useState("90");
  const [rails, setRails] = useState(content?.rails ? encode(content.rails) : "");

  function read(objective: string) {
    const targets = measures.trim() ? JSON.parse(measures) : [];
    if (!Array.isArray(targets)) throw new Error("Use a JSON list of measures.");
    const choice = choices.find((m) => m.value === metric);
    if (choice?.key) {
      const n = Number(threshold);
      if (!threshold.trim() || !Number.isFinite(n) || n < 0 || (metric === "completionRate" && n > 100)) throw new Error("Check the target value.");
      const target = metric === "completionRate" ? n / 100 : Math.round(n * (metric === "p95Ms" ? 1000 : 1e6));
      const replacement = { id: choice.key, label: choice.label.split(" (")[0], source: { tool: "measure_loop", args: {}, path: "$.metrics." + metric },
        direction: metric === "completionRate" ? "at_least" : "at_most", target, horizon: "P7D" };
      const i = targets.findIndex((t) => t?.id === replacement.id);
      if (i >= 0) targets[i] = replacement;
      else targets.push(replacement);
    }
    const triggers = [
      ...(!content || content.triggers.some((t) => t.type === "manual") ? [{ type: "manual" }] : []),
      ...(cron.trim() ? [{ type: "schedule", cron: cron.trim(), tz: tz.trim() }] : []), ...extra
    ];
    if (!triggers.length) triggers.push({ type: "manual" });
    const names = [...new Set([skill, ...(content?.skills.slice(1) ?? [])].filter(Boolean))];
    return { objective, triggers, autonomy, measures: targets, skills: names, ...(rails.trim() ? { rails: JSON.parse(rails) } : {}) };
  }

  return { read, fields: <>
    <InputGroup label="Autonomy"><Select size="sm" aria-label="Autonomy" value={autonomy} onValueChange={setAutonomy}
      options={[{ value: "propose", label: "Propose changes" }, { value: "act_with_approval", label: "Act with approval" }]} /></InputGroup>
    <InputGroup label="Skill"><Select size="sm" aria-label="Skill" value={skill} onValueChange={setSkill}
      options={[{ value: "", label: "No specific skill" }, ...skills.map((s) => ({ value: s.name, label: s.name }))]} /></InputGroup>
    {!!content?.skills.slice(1).length && <small>Also retained · {content.skills.slice(1).join(", ")}</small>}
    <InputGroup label="Weekly target"><Select size="sm" aria-label="Weekly target" value={metric} onValueChange={(v) => {
      setMetric(v); setThreshold(choices.find((m) => m.value === v)?.threshold || "");
    }} options={choices.map(({ value, label }) => ({ value, label }))} /></InputGroup>
    {metric !== "none" && <InputGroup label={choices.find((m) => m.value === metric)!.label} description="Adds or replaces this target in the list below.">
      <Input aria-label={choices.find((m) => m.value === metric)!.label} type="number" density="compact" min={0} step="any" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></InputGroup>}
    <details open={!!first}><summary className="cursor-pointer">Schedule</summary>
      <div className="mt-3 grid gap-3">
        <InputGroup label="Cron expression" description="Optional. A manager must enable scheduled starts.">
          <Input aria-label="Cron expression" density="compact" placeholder="0 9 * * 1-5" value={cron} onChange={(e) => setCron(e.target.value)} /></InputGroup>
        <InputGroup label="Time zone"><Input density="compact" value={tz} onChange={(e) => setZone(e.target.value)} /></InputGroup>
        {!!extra.length && <Action onClick={() => setExtra([])}>Remove {extra.length} other schedules</Action>}
      </div>
    </details>
    <details><summary className="cursor-pointer">Measures and limits</summary>
      <div className="mt-3 grid gap-3">
        <InputGroup label="Measure definitions (JSON)" description="Up to five. Existing measures stay unless you remove them.">
          <Textarea density="compact" rows={6} value={measures} onChange={(e) => setMeasures(e.target.value)} placeholder="[]" /></InputGroup>
        <InputGroup label="Additional limits (JSON)" description="A stricter workflow limit still applies.">
          <Textarea density="compact" rows={3} value={rails} onChange={(e) => setRails(e.target.value)} placeholder={'{"budgets":{"maxSteps":12}}'} /></InputGroup>
      </div>
    </details>
  </> };
}
