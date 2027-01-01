"use client";

import { useState } from "react";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Overview } from "@/domain/cloud/overview";
import { policySchema } from "@/domain/cloud/plan";
import type { Objective } from "@/domain/cloud/evaluation";
import { suggestedChecks, type Study } from "@/domain/cloud/synthesis";
import { useAction, useCloud } from "./data";
import { Limits } from "./composer";
import { Action, CloudLink, CloudTitle, cost, duration, InputGroup, Jump, Notice, percent, Quiet, Section, short } from "./ui";

type Choice = { label: string; value: string };
export function Components({ label, options, chosen, change }: {
  label: string; options: Choice[]; chosen: string[]; change: (value: string[]) => void;
}) {
  const available = options.filter((c) => !chosen.includes(c.value));
  return <div className="grid gap-2">
    <InputGroup label={label}><Select size="sm" aria-label={label} value="" placeholder={options.length ? "Add a step…" : "None available"}
      disabled={chosen.length >= 6 || !available.length} options={available} onValueChange={(v) => change([...chosen, v])} /></InputGroup>
    {chosen.map((id, index) => <div key={id} className="cloud-actions">
      <small>{index + 1}</small><span className="min-w-0 flex-1">{options.find((c) => c.value === id)?.label ?? id}</span>
      <Action onClick={() => change(chosen.filter((x) => x !== id))}>Remove</Action>
    </div>)}
  </div>;
}

export function Designer({ data }: { data: Overview }) {
  const { go, guest } = useCloud();
  const { submit, error, busy } = useAction();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [checks, setChecks] = useState<string>();
  const [depth, setDepth] = useState(1);
  const [objective, setObjective] = useState<Objective>("balanced");
  const [trials, setTrials] = useState(192);
  const [policy, setPolicy] = useState(() => policySchema.parse({ attempts: 3 }));
  const [systems, setSystems] = useState<string[]>([]);
  const [workflows, setWorkflows] = useState<string[]>([]);
  const suggested = suggestedChecks(goal).join("\n");
  const tasks = (checks ?? suggested).split("\n").map((s) => s.trim()).filter(Boolean);
  const unique = new Set(tasks).size === tasks.length;
  const library = data.versions.filter((v) => v.state === "published");
  const size = 3 + tasks.length + workflows.length + depth * 2 + systems.reduce((n, id) => n + (library.find((v) => v.id === id)?.count ?? 0), 0);
  const issue = !unique ? "Remove duplicate checks." : !tasks.length || tasks.length > 12 ? "Enter 1 to 12 checks." :
    tasks.some((s) => s.length > 240) ? "Limit each check to 240 characters." : size > 128 ? "The design exceeds 128 tasks." : "";
  const create = async () => {
    const result = await submit("design", { intent: { name, goal, depth, checks: tasks, systems, workflows, trials, policy, objective } });
    if (result) go("/systems?version=" + result.version.id + "&study=1");
  };
  return <form onSubmit={(e) => { e.preventDefault(); if (!issue && !busy) void create(); }}>
    <CloudTitle title="Build from a goal" subline="Compare execution orders and test the strongest draft on separate cases.">
      <Jump href="/systems?library=1">Cancel</Jump>
      <Action primary type="submit" disabled={!!busy || !!issue || !name.trim() || !goal.trim()}>{busy ? "Testing…" : "Build and evaluate"}</Action>
    </CloudTitle>
    <div className="cloud-split">
      <div>
        <div className="cloud-form cloud-pad">
          <InputGroup label="Name"><Input density="compact" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Release review" /></InputGroup>
          <InputGroup label="Goal"><Textarea density="compact" required rows={3} value={goal} maxLength={1200} onChange={(e) => setGoal(e.target.value)}
            placeholder="Decide if this release meets the latency target and can be rolled back." /></InputGroup>
        </div>
        <Section title="Reuse existing work">
          <div className="cloud-form cloud-pad">
            <div className="cloud-duo">
              <Components label="Published systems" chosen={systems} change={setSystems} options={library.map((v) => ({ value: v.id, label: v.name + " / " + short(v.id) }))} />
              <Components label="Saved workflows" chosen={workflows} change={setWorkflows} options={data.workflows.map((w) => ({ value: w.id, label: w.name }))} />
            </div>
            <small>Selected systems run in order before the workflows and checks. Each keeps its tasks, approvals and pins. The assembled project uses the limits on this page.</small>
          </div>
        </Section>
        <Section title="Independent checks" actions={checks !== undefined && <Action onClick={() => setChecks(undefined)}>Restore suggestions</Action>}>
          <div className="cloud-pad cloud-form">
            <InputGroup label="One evidence request per line" description="Suggestions come from the goal’s keywords. Editing a check preserves your list when the goal changes.">
              <Textarea density="compact" value={checks ?? suggested} rows={5} onChange={(e) => setChecks(e.target.value)} />
            </InputGroup>
            <small>Each analyst receives the original brief and supporting inputs. Parallel checks do not share answers.</small>
            {issue && <Notice>{issue}</Notice>}
          </div>
        </Section>
        <Section title="Review">
          <div className="cloud-duo cloud-pad">
            <InputGroup label="Critique and revision rounds"><Select size="sm" aria-label="Revision rounds" value={String(depth)} onValueChange={(v) => setDepth(Number(v))}
              options={[0, 1, 2, 3].map((n) => ({ value: String(n), label: n ? String(n) : "No revisions" }))} /></InputGroup>
            <p>After synthesis, each round adds a critic and a writer. A person decides whether to accept the final result.</p>
          </div>
        </Section>
      </div>
      <aside className="cloud-panel">
        <h2>Evaluation</h2>
        <InputGroup label="Priority"><Select size="sm" aria-label="Priority" value={objective} onValueChange={(v) => setObjective(v as Objective)}
          options={[{ value: "balanced", label: "Balance cost and latency" }, { value: "latency", label: "Lowest P95 duration" },
            { value: "cost", label: "Lowest cost per success" }, { value: "reliability", label: "Highest pass rate" }]} /></InputGroup>
        <InputGroup label="Confirmation trials"><Select size="sm" aria-label="Confirmation trials" value={String(trials)}
          onValueChange={(n) => setTrials(Number(n))} options={[96, 192, 384].map((n) => ({ label: String(n), value: String(n) }))} /></InputGroup>
        <Limits policy={policy} change={(p) => setPolicy((prev) => ({ ...prev, ...p }))} />
        <h2>{size} planned tasks</h2>
        <p>Simulations estimate schedule reliability, time and cost. They cannot grade the quality of a response. No models run during design.</p>
        <p>{guest ? "Only this tab can see the draft." : "The draft stays in this workspace until an editor publishes it."}</p>
        {error && <Notice>{error}</Notice>}
        <Action primary type="submit" disabled={!!busy || !!issue || !name.trim() || !goal.trim()}>{busy ? "Testing…" : "Create tested draft"}</Action>
      </aside>
    </div>
  </form>;
}

export function StructureStudy({ study }: { study: Study }) {
  return <Section title="Structure comparison">
    <div className="cloud-pad">
      <p>{study.trials} screening trials per structure. Each variant keeps the same checks. Selection prioritizes the reliability target, then the {study.objective} objective.</p>
      {study.inputs.length > 0 && <div className="cloud-actions mt-3">{study.inputs.map((v) =>
        <CloudLink key={v.version} className="ref" href={"/systems?version=" + v.version}>{v.name} / {short(v.version)}</CloudLink>)}</div>}
    </div>
    <div className="cloud-table"><table>
      <thead><tr><th>Parallel checks</th><th>Passed</th><th>Lower 95%</th><th>P95 time</th><th>Cost per success</th></tr></thead>
      <tbody>{study.candidates.map((row) => <tr key={row.width}>
        <td>{row.width}{study.selected === row.width && <small className="ml-2">Selected</small>}</td>
        <td>{row.passed}/{study.trials}</td><td>{percent(row.lower)}</td><td>{duration(row.p95Ms)}</td><td>{cost(row.costMicros)}</td>
      </tr>)}</tbody>
    </table></div>
    {study.warnings.map((s) => <Quiet key={s}>{s}</Quiet>)}
  </Section>;
}
