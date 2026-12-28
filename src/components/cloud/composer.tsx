"use client";

import { Select } from "@/components/ui/select";
import { Input, Textarea } from "@/components/ui/input";
import { useMemo, useState } from "react";
import type { Version } from "@/domain/cloud/catalog";
import { examples, linePlan, planOf, type Plan, type Task, type Policy } from "@/domain/cloud/plan";
import type { Overview } from "@/domain/cloud/overview";
import { Action, CloudTitle, InputGroup, Jump, Modes, Notice, Quiet, short } from "./ui";
import { useAction, useCloud } from "./data";
import { sampleRoute, type SampleInput } from "./field-rule";
import { ImportSystem } from "./system-exchange";
import { RouteEditor } from "./route-editor";
import { PlanGraph } from "./plan-graph";

const blank = () => planOf({ name: "Untitled system", goal: "Describe the outcome", tasks: [{ id: "t1", title: "Define the outcome" }] });
const describe = (e: unknown) => e instanceof Error ? e.message : "This plan needs a change.";
const starter = "@Planner Define acceptance criteria\n@Researcher Collect evidence + @Reviewer Find contradictions\n@Analyst Write a recommendation\napprove: Review the recommendation";

function NumberField({ label, value, change, min = 0, max, step = 1 }: {
  label: string; value: number; change: (n: number) => void; min?: number; max: number; step?: number;
}) {
  return <InputGroup label={label}><Input density="compact" type="number" key={value} defaultValue={value} min={min} max={max} step={step}
    onBlur={(event) => {
      const field = event.currentTarget;
      const n = field.valueAsNumber;
      if (!Number.isFinite(n) || !field.validity.valid) {
        field.value = String(value);
        return;
      }
      change(n);
    }} /></InputGroup>;
}

export function Limits({ policy, change }: { policy: Policy; change: (patch: Partial<Policy>) => void }) {
  return <>
    <h3>Execution limits</h3>
    <div className="cloud-duo">
      <NumberField label="Parallel tasks" value={policy.parallelism} min={1} max={32} change={(parallelism) => change({ parallelism })} />
      <NumberField label="Attempts per read" value={policy.attempts} min={1} max={4} change={(attempts) => change({ attempts })} />
      <NumberField label="Budget (USD)" value={policy.budgetMicros / 1e6} max={1e6} step={0.000001} change={(n) => change({ budgetMicros: Math.round(n * 1e6) })} />
      <NumberField label="Deadline (min)" value={+(policy.deadlineMs / 60_000).toFixed(4)} min={0.0001} max={43_200} step={0.0001} change={(n) => change({ deadlineMs: Math.round(n * 60_000) })} />
    </div>
    <InputGroup label={"Reliability target " + +(policy.target * 100).toFixed(2) + "%"} description="The lower bound of the 95% confidence interval must meet this target before publication.">
      <Input density="compact" type="range" min={0} max={99.2} step={0.1} value={policy.target * 100} onChange={(e) => change({ target: Number(e.target.value) / 100 })} />
    </InputGroup>
  </>;
}

function TaskEditor({ plan, task, workflows, patch, remove, close, apply, sample }: {
  sample: SampleInput;
  apply: (next: Plan) => void;
  plan: Plan; task: Task; workflows: Overview["workflows"]; patch: (change: Partial<Task>) => void; remove: () => void; close: () => void;
}) {
  const descendants = new Set([task.id]);
  for (let pass = 0; pass < plan.tasks.length; pass++) {
    const prior = descendants.size;
    for (const t of plan.tasks) if (t.needs.some((id) => descendants.has(id))) descendants.add(t.id);
    if (descendants.size === prior) break;
  }
  const choices = plan.tasks.filter((t) => !descendants.has(t.id));
  return <>
    <div className="flex items-center justify-between gap-2"><h2>Task <code>{task.id}</code></h2><Action onClick={close}>System settings</Action></div>
    <InputGroup label="Task name"><Input density="compact" value={task.title} maxLength={120} onChange={(e) => patch({ title: e.target.value })} /></InputGroup>
    {!task.rule && <InputGroup label="Performer">
      <Select size="sm" aria-label="Performer" value={task.kind} onValueChange={(choice) => {
        const kind = choice as Task["kind"];
        patch({ kind, toolkit:kind==="agent"?task.toolkit:undefined, role: kind === "workflow" ? "Runner" : kind === "approval" ? "Reviewer" : "General",
          workflowId: kind === "workflow" ? workflows[0]?.id : undefined,
          effect: "read", failureRate: kind === "approval" ? 0 : 0.05, costMicros: kind === "approval" ? 0 : 10000 });
      }}
        options={[
          { value: "agent", label: "Agent or teammate" },
          { value: "workflow", label: "Saved workflow", disabled: !workflows.length || !!task.routes },
          { value: "approval", label: "Human approval", disabled: !!task.routes },
          { value:"merge", label:"Pass through one result", disabled:!task.merge || task.needs.length!==task.merge.length || !!task.waitOnly?.length || !!task.routes || !!task.when || !!task.skills.length }
        ]} />
    </InputGroup>}
    {task.kind === "workflow" && <InputGroup label="Workflow" description="Saving a version pins this workflow to its current graph.">
      <Select size="sm" aria-label="Workflow" value={task.workflowId ?? ""} onValueChange={(choice) => patch({ workflowId: choice })} placeholder="Choose a workflow"
        options={workflows.map((w) => ({ value: w.id, label: w.name }))} />
    </InputGroup>}
    {task.kind === "agent" && <>
      <InputGroup label="Role"><Input density="compact" value={task.role} maxLength={48} onChange={(event) => patch({ role: event.target.value })} /></InputGroup>
      <InputGroup label="Access"><Select size="sm" aria-label="Access" value={task.effect} onValueChange={(choice) => patch({ effect: choice as Task["effect"] })}
        options={[
          { value: "read", label: "Read only" },
          { value: "external", label: "External action after approval" }
        ]} /></InputGroup>
      {!task.turn&&!task.measurement&&!task.voteLimit&&<InputGroup label="Workspace toolkit" description="Optional Admetos connection slug. A missing grant holds this task.">
        <Input density="compact" value={task.toolkit??""} maxLength={64} placeholder="e.g. slack" autoCapitalize="none" spellCheck={false}
          onChange={e=>patch({toolkit:e.target.value||undefined})}/>
      </InputGroup>}
    </>}
    {(!task.rule || task.instructions || task.doneWhen) && <>
    <InputGroup label="Instructions"><Textarea density="compact" rows={3} maxLength={2000} value={task.instructions ?? ""} onChange={(event) => patch({ instructions: event.target.value || undefined })} /></InputGroup>
    <InputGroup label="Acceptance criteria"><Textarea density="compact" rows={2} maxLength={500} value={task.doneWhen ?? ""} onChange={(event) => patch({ doneWhen: event.target.value || undefined })} /></InputGroup>
    </>}
    {choices.length > 0 && <fieldset className="cloud-checks">
      <legend className="cloud-legend mb-2">Depends on</legend>
      {choices.map((t) => <label key={t.id}>
        <Input density="compact" type="checkbox" disabled={task.rule?.source === t.id} checked={task.needs.includes(t.id)}
          onChange={(event) => patch({ needs: event.target.checked ? [...task.needs, t.id] : task.needs.filter((v) => v !== t.id),
            when: task.when?.task === t.id ? undefined : task.when, merge: task.merge?.filter((v) => v !== t.id),
            waitOnly: task.waitOnly?.filter((v) => v !== t.id) })} />
        <span>{t.title}{task.waitOnly?.includes(t.id) && <small> / Wait only</small>}</span>
      </label>)}
    </fieldset>}
    {task.needs.length > 0 && <details>
      <summary>Input sharing{task.waitOnly?.length ? " / " + task.waitOnly.length + " withheld" : ""}</summary>
      <p className="quiet my-2">Wait for each dependency. Choose which answers this task can read. Route conditions still apply.</p>
      <fieldset className="cloud-checks">
        <legend className="cloud-legend mb-2">Share answers from</legend>
        {choices.filter((t) => task.needs.includes(t.id)).map((t) => <label key={t.id}>
          <Input density="compact" type="checkbox" disabled={task.rule?.source === t.id} checked={!task.waitOnly?.includes(t.id)}
            onChange={(event) => patch({ waitOnly: event.target.checked ? task.waitOnly?.filter((v) => v !== t.id) : [...(task.waitOnly ?? []), t.id] })} />
          <span>{t.title}</span>
        </label>)}
      </fieldset>
    </details>}
    <RouteEditor {...{ task, plan, patch, apply, sample }} />
    {task.kind==="merge" && <p>Fabric1 forwards the one completed alternative. No worker, additional cost or approval is added.</p>}
    {!task.rule && task.kind!=="merge" && <details>
      <summary>Skills, cost and simulation assumptions</summary>
      <div className="cloud-form">
        <InputGroup label="Skills, separated by commas"><Input density="compact" key={task.id} defaultValue={task.skills.join(", ")}
          onBlur={(event) => patch({ skills: event.target.value.split(",").map((s) => s.trim()).filter(Boolean) })} /></InputGroup>
        {task.kind !== "approval" && <NumberField label="Cost per attempt (USD)" value={task.costMicros / 1e6} max={1e6} step={0.000001}
          change={(value) => patch({ costMicros: Math.round(value * 1e6) })} />}
        <NumberField label="Expected seconds" value={task.durationMs / 1000} min={0.001} max={86400} step={0.001}
          change={(value) => patch({ durationMs: Math.round(value * 1000) })} />
        {task.priorityMs != null && <>
          <NumberField label="Queue weight in seconds" value={task.priorityMs / 1000} min={0.001} max={86400} step={0.001}
            change={(value) => patch({ priorityMs: Math.round(value * 1000) })} />
          <Action onClick={() => patch({ priorityMs: undefined })}>Use expected duration as weight</Action>
        </>}
        <NumberField label="Failure probability (%)" value={+(task.failureRate * 100).toFixed(4)} max={100} step={0.0001}
          change={(value) => patch({ failureRate: value / 100 })} />
      </div>
    </details>}
    <div className="cloud-actions">
      <Action onClick={close}>Done</Action>
      <Action danger disabled={plan.tasks.length === 1} onClick={remove}>Remove task</Action>
    </div>
  </>;
}

export function Composer({ data, from, workflow }: { data: Overview; from?: Version; workflow?: string }) {
  const { go, params } = useCloud();
  const { submit, busy, error, clear } = useAction();
  const source = data.workflows.find((w) => w.id === workflow);
  const [plan, setPlan] = useState<Plan>(() => from?.plan ?? (source
    ? planOf({ name: source.name, goal: "Run " + source.name, tasks: [{ id: "flow", kind: "workflow", role: "Runner", title: source.name, workflowId: source.id }] })
    : planOf(examples[params.get("example") === "rule" ? "Invoice policy" : params.get("example") === "routing" ? "Support routing" : "Research review"])));
  const [choice, selectTask] = useState("");
  const [input, setInput] = useState<string>();
  const setChoice = (id: string) => { selectTask(id); setInput(undefined); };
  const [mode, setMode] = useState<"visual" | "procedure" | "json" | "import">(params.has("import") ? "import" : "visual");
  const [procedure, setProcedure] = useState(starter);
  const [json, setJson] = useState("");
  const [feedback, setFeedback] = useState("");
  const task = plan.tasks.find((item) => item.id === choice);
  const actual = useMemo(() => {
    try { return { value: planOf(plan) }; } catch (e) { return { error: describe(e) }; }
  }, [plan]);
  const replace = (next: Plan) => { setPlan(next); setChoice(""); setMode("visual"); clear(); setFeedback(""); };
  const patch = (values: Partial<Task>) => setPlan((prev) => ({ ...prev, tasks: prev.tasks.map((t) => t.id === choice ? { ...t, ...values } : t) }));
  const add = () => {
    const taken = new Set(plan.tasks.map((t) => t.id));
    let i = plan.tasks.length + 1;
    while (taken.has("t" + i)) i++;
    const id = "t" + i;
    const needs = choice ? [choice] : plan.tasks.filter((t) => !plan.tasks.some((other) => other.needs.includes(t.id))).map((t) => t.id).slice(0, 32);
    const item = planOf({ name: "Task", goal: "Task", tasks: [{ id, title: "New task" }] }).tasks[0];
    setPlan((prev) => ({ ...prev, tasks: [...prev.tasks, { ...item, needs }] }));
    setChoice(id);
  };
  const remove = () => {
    if (!task) return;
    const tasks = plan.tasks.filter((t) => t.id !== choice).map((t) => {
      const needs = [...new Set(t.needs.flatMap((id) => id === choice ? task.needs : [id]))];
      const barriers = new Set([...(t.waitOnly ?? []), ...(t.waitOnly?.includes(choice) ? task.needs : [])]);
      return { ...t, needs, ...(barriers.size ? { waitOnly: needs.filter((id) => barriers.has(id)) } : {}) };
    });
    setPlan({ ...plan, tasks });
    setChoice("");
  };
  const save = async () => {
    if (!actual.value) return;
    const draft = await submit("draft", { plan: actual.value, parent: from?.id });
    if (draft) go("/systems?version=" + draft.id);
  };
  const apply = () => {
    try {
      replace(mode === "json" ? planOf(JSON.parse(json)) : linePlan({ name: plan.name, goal: plan.goal, policy: plan.policy, steps: procedure }));
    } catch (e) {
      setFeedback(describe(e));
    }
  };
  return <div className="system-builder">
    <CloudTitle title={from ? "New version" : "New system"} subline={from ? from.hierarchy ? "Editing a flat copy of " + from.plan.name + ". Saving removes the system boundaries." : "Based on " + from.plan.name + " / " + short(from.id) : "Combine tasks, approvals and saved workflows into a reusable plan."}>
      <Jump href={from ? "/systems?version=" + from.id : "/systems?library=1"}>Cancel</Jump>
      <Jump href="/systems?design=1">Build from goal</Jump>
      <Action primary disabled={mode !== "visual" || !!busy || !actual.value} onClick={save}>{busy ? "Saving…" : "Save version"}</Action>
    </CloudTitle>
    <div className="cloud-bar">
      <Modes label="Builder" choices={[[ "visual", "Visual" ], [ "procedure", "Procedure" ], [ "json", "JSON" ], [ "import", "Import" ]]} value={mode} onSelect={(next) => {
        if (next === "json") setJson(JSON.stringify(plan, null, 2));
        setMode(next); setChoice(""); setFeedback("");
      }} />
      {mode !== "import" && <div className="cloud-actions">
        <label className="cloud-field"><Select size="sm" aria-label="Start from" value="" onValueChange={(choice) => replace(choice === "blank" ? blank() : planOf(examples[choice]))} placeholder="Start from…"
        options={[{ value: "blank", label: "Blank system" }, ...Object.keys(examples).map((name) => ({ value: name, label: name }))]} /></label>
      </div>}
    </div>
    {mode === "import" ? <ImportSystem showChecklist={params.get("example") === "sop"} replace={replace} workflows={data.workflows} cancel={() => setMode("visual")} /> :
    <div className="cloud-split">
      <div>
        {mode === "visual" ? actual.value
          ? <PlanGraph plan={actual.value} probe={sampleRoute(task, input)} selected={choice} choose={setChoice} onAdd={plan.tasks.length < 128 ? add : undefined} />
          : <Quiet><Notice>{actual.error}</Notice>
            <div className="cloud-actions">{plan.tasks.map((t) => <Action key={t.id} onClick={() => setChoice(t.id)}>{t.title || t.id}</Action>)}</div>
          </Quiet>
        : <div className="cloud-pad cloud-form">
          <InputGroup label={mode === "procedure" ? "One stage per line" : "System definition"}>
            <Textarea density="code" spellCheck={false} value={mode === "procedure" ? procedure : json}
              onChange={(e) => (mode === "procedure" ? setProcedure : setJson)(e.target.value)} />
          </InputGroup>
          {mode === "procedure" && <>
            <p>Separate parallel tasks with <code> + </code>. Use <code>@Role</code> to route work and <code>approve:</code> to require a person. Put <code>external:</code> immediately after a review.</p>
            {!!data.workflows.length && <div className="cloud-actions">{data.workflows.slice(0, 10).map((w) => <Action key={w.id}
              onClick={() => setProcedure((value) => value.trimEnd() + "\nworkflow: " + w.id)}>Append {w.name}</Action>)}</div>}
          </>}
          <div className="cloud-actions"><Action primary onClick={apply}>Replace tasks and preview</Action><Action onClick={() => setMode("visual")}>Discard text edits</Action></div>
          <Notice>{feedback}</Notice>
        </div>}
      </div>
      <div key={choice || "settings"} className="cloud-panel">
        <Notice>{error}</Notice>
        {task ? <TaskEditor sample={{ input, setInput }} key={task.id} apply={setPlan} {...{ task, plan, patch, remove }} close={() => setChoice("")} workflows={data.workflows} />
          : <>
            <h2>System settings</h2>
            <InputGroup label="Name"><Input density="compact" maxLength={100} value={plan.name} onChange={(event) => setPlan({ ...plan, name: event.target.value })} /></InputGroup>
            <InputGroup label="Goal"><Textarea density="compact" rows={3} maxLength={1200} value={plan.goal} onChange={(event) => setPlan({ ...plan, goal: event.target.value })} /></InputGroup>
            <Limits policy={plan.policy} change={(values) => setPlan((prev) => ({ ...prev, policy: { ...prev.policy, ...values } }))} />
            <small>Publication requires an evaluation of this exact version and a person’s approval. Put credentials in Connections.</small>
          </>}
      </div>
    </div>}
  </div>;
}
