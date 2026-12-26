"use client";

import { useRef, useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { bindImport, MAX_IMPORT_BYTES, parseSystemFile, portable, prepareImport, type Prepared } from "@/domain/cloud/exchange";
import type { Plan } from "@/domain/cloud/plan";
import type { Overview } from "@/domain/cloud/overview";
import { PlanGraph, TaskDetail } from "./plan-graph";
import { Action, Facts, InputGroup, Notice, short, cost } from "./ui";

const example = JSON.stringify({
  name: "Request review", graph: {
    nodes: [
      { node_key: "start", node_type: "start" },
      { node_key: "check_size", node_type: "condition", config: { expression: "{{start.seats}} >= 50" } },
      { node_key: "enterprise", node_type: "transform", config: {
        system_prompt: "Check eligibility for a larger team.", user_prompt_template: "List the requirements for {{start.seats}} seats."
      } },
      { node_key: "self_service", node_type: "transform", config: {
        system_prompt: "Prepare a small team checklist.", user_prompt_template: "Check a request for {{start.seats}} seats."
      } },
      { node_key: "collect_result", node_type: "merge" },
      { node_key: "end", node_type: "end" }
    ],
    edges: [
      { source_node_key: "start", target_node_key: "check_size" },
      { source_node_key: "check_size", target_node_key: "enterprise", source_handle: "true" },
      { source_node_key: "check_size", target_node_key: "self_service", source_handle: "false" },
      { source_node_key: "enterprise", target_node_key: "collect_result" },
      { source_node_key: "self_service", target_node_key: "collect_result" },
      { source_node_key: "collect_result", target_node_key: "end" }
    ]
  }
}, null, 2);

function message(error: unknown) {
  return error instanceof Error ? error.message : "Check the source and try again.";
}

export function ExportSystem({ plan, version }: { plan: Plan; version: string }) {
  const [error, setError] = useState("");
  const download = () => {
    try {
      const file = portable(plan);
      // Compact output stays below the import limit for all valid system plans.
      const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "fabric1-" + short(version) + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setError("");
    } catch (e) { setError(message(e)); }
  };
  return <>
    <Action title="Download the plan, instructions and limits. Local workflows become empty slots." onClick={download}>Export plan</Action>
    <Notice>{error}</Notice>
  </>;
}

export function ImportSystem({ replace, workflows, cancel }: {
  replace: (plan: Plan) => void; workflows: Overview["workflows"]; cancel: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [include, setInclude] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<Prepared>();
  const [bindings, setBindings] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState("");
  async function read() {
    const selected = file.current?.files?.[0];
    if (!selected) return;
    file.current!.value = "";
    setLoading(true);
    setError("");
    try {
      if (selected.size > MAX_IMPORT_BYTES) throw new Error("Choose a JSON file up to 512 KiB.");
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await selected.arrayBuffer());
      setText(content);
      setInclude(false);
    } catch (e) { setError(message(e)); setText(""); }
    finally { setLoading(false); }
  }
  function inspect(value: string) {
    try {
      setReview(prepareImport(parseSystemFile(value), include));
      setChoice("");
      setBindings({});
      setError("");
    } catch (e) { setError(message(e)); }
  }
  if (!review) return <div className="cloud-split">
    <div className="cloud-pad cloud-form">
      <div className="cloud-actions">
        <Action onClick={() => file.current?.click()} disabled={loading}>{loading ? "Reading…" : "Choose file"}</Action>
        <input ref={file} hidden aria-label="Import file" type="file" accept=".json,application/json" onChange={read} />
        <Action disabled={loading} onClick={() => { setText(example); setInclude(false); setError(""); }}>Try Poggle example</Action>
      </div>
      <InputGroup label="Source JSON" description="Paste a definition or choose a UTF-8 JSON file up to 512 KiB.">
        <Textarea density="code" disabled={loading} spellCheck={false} autoComplete="off"
          value={text} placeholder="Paste a Fabric1 system or Poggle graph…" onChange={(e) => { setText(e.target.value); setError(""); }} />
      </InputGroup>
      <label className="cloud-actions">
        <Input density="compact" type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
        Include Poggle prompts and queries
      </label>
      <Notice>{error}</Notice>
      <div className="cloud-actions">
        <Action primary disabled={!text.trim() || loading} onClick={() => inspect(text)}>Review import</Action>
        <Action onClick={cancel}>Back to editor</Action>
      </div>
    </div>
    <div className="cloud-panel">
      <h2>Import a system</h2>
      <p>Review the graph in this tab. Saving a version stores only the edited plan in this workspace.</p>
      <div><h2>Fabric1</h2><p>Use an exported plan or a system definition. Choose the workflows to bind in this workspace.</p></div>
      <div><h2>Poggle</h2><p>Use a workflow or a graph with nodes and edges. Check the data contract and give each worker a specific task.</p></div>
      <small>Keep private records and credentials out of files. Verify all imported instructions before assigning work.</small>
    </div>
  </div>;
  const { plan } = review;
  const task = plan.tasks.find((t) => t.id === choice);
  const ready = review.slots.every((s) => !!bindings[s.id]);
  return <div className="cloud-split">
    <div><PlanGraph plan={plan} selected={choice} choose={setChoice} /></div>
    <div className="cloud-panel" key={choice || "review"}>
      {task ? <>
        <div><Action onClick={() => setChoice("")}>Back to import review</Action></div>
        <TaskDetail task={task} />
      </> : <>
        <div><small>{review.source} import</small><h2>{plan.name}</h2></div>
        <Facts values={[[ "Tasks", plan.tasks.length ], [ "Budget", cost(plan.policy.budgetMicros) ],
          [ "External actions", plan.tasks.filter((t) => t.effect === "external").length ],
          [ "Approvals", plan.tasks.filter((t) => t.kind === "approval").length ]]} />
        <div><h2>Review before saving</h2>
          <ul className="mt-2 grid list-disc gap-2 pl-4">{review.notes.map((note) => <li key={note}>{note}</li>)}</ul>
        </div>
        {review.slots.map((slot) => <InputGroup key={slot.id} label={"Bind " + slot.id} description={slot.tasks.join(" · ")}>
          <Select size="sm" aria-label={"Bind " + slot.id} value={bindings[slot.id] ?? ""}
            placeholder="Choose a workflow" onValueChange={(id) => setBindings({ ...bindings, [slot.id]: id })}
            options={workflows.map((w) => ({ value: w.id, label: w.name }))} />
        </InputGroup>)}
        {!!review.slots.length && !workflows.length && <Notice>Create a workflow in this workspace before binding the plan.</Notice>}
        <Notice>{error}</Notice>
        <small>This replaces the unsaved plan in the editor. You can still make changes before saving.</small>
        <div className="cloud-actions">
          <Action primary disabled={!ready} onClick={() => {
            try { replace(bindImport(review, bindings)); } catch (e) { setError(message(e)); }
          }}>Use in editor</Action>
          <Action onClick={() => { setReview(undefined); setError(""); }}>Edit source</Action>
        </div>
      </>}
    </div>
  </div>;
}
