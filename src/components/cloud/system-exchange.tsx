"use client";

import { useRef, useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { bindImport, MAX_IMPORT_BYTES, parseSystemFile, portable, prepareImport, type Prepared } from "@/domain/cloud/exchange";
import type { Plan } from "@/domain/cloud/plan";
import { checklistLimit, operateProcess, operateSchema, type Destination } from "@/domain/cloud/operate";
import type { Version } from "@/domain/cloud/records";
import type { Overview } from "@/domain/cloud/overview";
import { PlanGraph, TaskDetail } from "./plan-graph";
import { Action, Facts, InputGroup, Notice, short, cost } from "./ui";

const checklist = JSON.stringify({
  title: "Supplier review", category: "ops", status: "draft",
  steps: [
    { id: "start", text: "Confirm the scope and record the responsible reviewer." },
    { id: "control", text: "Check the supplied evidence against the access policy." },
    { id: "close", text: "Verify the recommendation and list outstanding questions." }
  ]
}, null, 2);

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

export function ImportSystem({ replace, workflows, cancel, showChecklist }: {
  showChecklist?: boolean;
  replace: (plan: Plan) => void; workflows: Overview["workflows"]; cancel: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(showChecklist ? checklist : "");
  const [include, setInclude] = useState(false);
  const [assist, setAssist] = useState(false);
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
  function inspect(value: string, assisted = false) {
    try {
      setReview(prepareImport(parseSystemFile(value), include, assisted));
      setAssist(assisted);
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
        <Action disabled={loading} onClick={() => { setText(checklist); setInclude(false); setError(""); }}>Try checklist</Action>
      </div>
      <InputGroup label="Source JSON" description="Paste a definition or choose a UTF-8 JSON file up to 512 KiB.">
        <Textarea density="code" disabled={loading} spellCheck={false} autoComplete="off"
          value={text} placeholder="Paste a system, Poggle graph or checklist…" onChange={(e) => { setText(e.target.value); setInclude(false); setError(""); }} />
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
      <div><h2>Everest and Heat Ray</h2><p>Open an SOP with a title, category and ordered checklist. Add optional agent preparation during review.</p></div>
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
        {review.source === "Everest" && <div>
          <label className="flex items-center gap-2">
            <Input type="checkbox" density="compact" checked={assist} onChange={(e) => inspect(text, e.target.checked)} />
            Ask agents to prepare evidence
          </label>
          <small>One human decision per step. Up to 64 steps with preparation or 80 without.</small>
        </div>}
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

export function OperateHandoff({ version, sample }: { version: Version; sample: boolean }) {
  const blocked = checklistLimit(version.plan);
  const [mode, setMode] = useState<Destination["mode"]>(blocked ? "supervision" : "checklist");
  const [listId, setList] = useState(sample ? "sample_list" : "");
  const selected = operateSchema.safeParse({ mode, listId });
  let request: ReturnType<typeof operateProcess> | undefined;
  let warning = "";
  if (selected.success) {
    try { request = operateProcess(version, selected.data, sample); }
    catch (e) { warning = message(e); }
  }
  const gates = request?.steps.filter((s) => "gate" in s && s.gate).length ?? 0;
  return <details>
    <summary>Prepare an Operate handoff</summary>
    <div className="cloud-form">
      <InputGroup label="Process type">
        <Select size="sm" aria-label="Process type" value={mode} onValueChange={(value) => setMode(value as Destination["mode"])}
          options={[{ value: "checklist", label: "Manual checklist", disabled: !!blocked }, { value: "supervision", label: "Project supervision" }]} />
      </InputGroup>
      {blocked && <small>{blocked} Use supervision to track the original project.</small>}
      {mode === "checklist" ? <p>Transfer the steps and human gates. Assign roles in Operate. Execution settings stay here.</p>
        : <p>Track the brief, project and outcome. The full system runs here. Private inputs and task details stay in Fabric1.</p>}
      {sample ? <small>This example uses a sample list and omits the live source reference.</small>
        : <InputGroup label="Operate list ID" description="Use a verified list in the same organization.">
          <Input density="compact" autoComplete="off" maxLength={128} value={listId} onChange={(e) => setList(e.target.value)} />
        </InputGroup>}
      {request && <div>
        <h2>{request.steps.length} {request.steps.length === 1 ? "step" : "steps"} · {gates} human {gates === 1 ? "gate" : "gates"}</h2>
        <ol className="mt-2 grid list-decimal gap-1 pl-4">
          {request.steps.map((s, i) => <li key={i}>{s.title.startsWith((i + 1) + ". ") ? s.title.slice(String(i + 1).length + 2) : s.title}
            {"gate" in s && s.gate && gates !== request.steps.length ? <small className="block">Needs approval</small> : null}
          </li>)}
        </ol>
      </div>}
      <Notice>{warning || (listId && !selected.success ? "Use letters, digits, hyphens or underscores." : "")}</Notice>
      <small>Review these arguments before calling <code>create_process</code> with an authorized Operate account. Downloading makes no external changes.</small>
      {request && <div><a className="cloud-action" download={"operate-" + short(version.id) + ".json"}
        href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(request, null, 2))}>Download process</a></div>}
    </div>
  </details>;
}
