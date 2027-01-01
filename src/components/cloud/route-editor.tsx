"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { compareField, FieldRule, type SampleInput } from "./field-rule";
import { branch } from "@/domain/cloud/branch";
import type { Task, Plan } from "@/domain/cloud/plan";
import { Action, InputGroup, Notice } from "./ui";

export function RouteEditor({ task, plan, patch, apply, sample }: {
  sample: SampleInput;
  task: Task; plan: Plan; patch: (change: Partial<Task>) => void; apply: (next: Plan) => void;
}) {
  const [labels, setLabels] = useState(task.routes?.join(", ") ?? "");
  const [error, setError] = useState("");
  const needs = plan.tasks.filter((t) => task.needs.includes(t.id));
  const options = needs.flatMap((t) => (t.routes ?? []).map((r) => ({ value: t.id + "." + r, label: t.title + " / " + r })));
  const read = (task.kind === "agent" || task.kind === "rule") && task.effect === "read";
  const hasRouting = plan.tasks.some((t) => t.routes);
  if(task.measurement)return <p>Fabric1 computes the route from the reading. To change the test, create a new measurement plan in Studio.</p>;
  if (!read && !options.length && !(hasRouting && needs.length > 1) && !task.routes) return null;
  const update = () => {
    try {
      const routes = labels.split(",").map((s) => s.trim());
      apply(branch(plan, task.id, routes));
      setLabels(routes.join(", "));
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Check the route names."); }
  };
  return <details open={task.routes || task.when || task.merge ? true : undefined}>
    <summary>Branching and merges</summary>
    <div className="cloud-form">
      {options.length > 0 && <InputGroup label="Run when">
        <Select size="sm" aria-label="Run when" value={task.when ? task.when.task + "." + task.when.route : "always"}
          onValueChange={(choice) => {
            const [source, route] = choice.split(".");
            patch({ when: choice === "always" ? undefined : { task: source, route } });
          }} options={[{ value: "always", label: "All requirements are met" }, ...options]} />
      </InputGroup>}
      {hasRouting && needs.length > 1 && <fieldset className="cloud-checks">
        <legend className="cloud-legend mb-2">Merge mutually exclusive inputs</legend>
        {needs.filter((t) => task.when?.task !== t.id).map((t) => <label key={t.id}>
          <Input type="checkbox" density="compact" disabled={task.rule?.source === t.id} checked={!!task.merge?.includes(t.id)} onChange={(e) => {
            const merge = e.target.checked ? [...(task.merge ?? []), t.id] : task.merge?.filter((id) => id !== t.id);
            patch({ merge: merge?.length ? merge : undefined });
          }} />
          <span>{t.title}</span>
        </label>)}
        <small>Exactly one checked input must finish. Unchecked dependencies are all required.</small>
      </fieldset>}
      {read && <>
        <InputGroup label="Route names" description={task.routes ?
          task.rule ? undefined : "Rename routes in order. Connected tasks follow the new names." :
          "Enter 2–8 names separated by commas. Start with a letter. Use letters, digits, hyphens or underscores."}>
          <Input density="compact" maxLength={400} placeholder="standard, exception" value={labels} onChange={(e) => setLabels(e.target.value)} />
        </InputGroup>
        {task.routes && <InputGroup label="Decision rule" description={task.rule ? "Compare values inside Fabric1. No worker or model call." : task.voteLimit ?
          "Each vote gets a fresh lease. A strict majority selects a route early. Unresolved splits stop the project." :
          "One successful report selects the route."}>
          <Select size="sm" aria-label="Decision rule" value={task.rule ? "rule" : String(task.voteLimit ?? 1)}
            onValueChange={(value) => {
              if (value === "rule") { if (!task.rule) patch(compareField()); return; }
              patch({ ...(task.rule ? { kind: "agent", role: "General", rule: undefined, costMicros: 10000, durationMs: 30000, failureRate: 0.05 } : {}),
                voteLimit: value === "5" ? 5 : value === "3" ? 3 : undefined });
            }}
            options={[{ value: "1", label: "One call" }, { value: "3", label: "2 of 3 votes" }, { value: "5", label: "3 of 5 votes" },
              ...(task.routes.length === 2 ? [{ value: "rule", label: "Compare a field" }] : [])]} />
        </InputGroup>}
        {task.rule && <FieldRule {...sample} {...{ task, plan }} rule={task.rule} update={(rule) => patch({ rule })} />}
        {!task.routes && <small>Creates one task per route and a merge. Existing dependents receive the merged result.</small>}
        <Notice>{error}</Notice>
        {(!task.routes || labels !== task.routes.join(", ")) && <div className="cloud-actions">
          <Action disabled={!labels.trim() || labels === task.routes?.join(", ")} onClick={update}>
            {task.routes ? "Rename routes" : "Create branches"}
          </Action>
        </div>}
      </>}
    </div>
  </details>;
}
