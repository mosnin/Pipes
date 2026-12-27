"use client";

import { CapacityView } from "./capacity";
import { useVersionFields } from "@/components/loops/version-fields";

import { Select } from "@/components/ui/select";
import { Input, Textarea } from "@/components/ui/input";
import { useState } from "react";
import useSWR from "swr";
import { callApi } from "@/components/runs/run-format";
import type { Overview, queue } from "@/domain/cloud/overview";
import { BuilderPolicy, BuilderRecords, assistant } from "./agent-records";
import { useCloud, useRecord } from "./data";
import { Action, canEdit, CloudLink, CloudTitle, Filter, InputGroup, Jump, Loading, Measures, Modes, Notice, Quiet, Refresh, Section, short, State, time } from "./ui";

type Skills = { name: string; description: string }[];
const tabs = [["work", "Fleet"], ["capacity", "Capacity"], ["builder", "Builder"], ["loops", "Loops"], ["skills", "Skills"]] as const;
type Tab = typeof tabs[number][0];

function Fleet({ data }: { data: Overview }) {
  const { guest } = useCloud();
  const [queueType,select]=useState<"standard"|"measurements">("standard");
  const backlog = useSWR<Awaited<ReturnType<typeof queue>>>(guest ? null : "/api/cloud?queue="+queueType, { shouldRetryOnError: false, refreshInterval: 15000 });
  const available = data.projects.filter((p) => p.state === "running" && p.ready.length);
  const open = data.projects.filter((p) => ["running", "paused"].includes(p.state));
  const pool = backlog.data?.ready.map((r) => ({ id: r.id, roles: r.roles, at: r.updatedAt }))
    ?? (guest ? available.map((p) => ({ id: p.id, roles: p.ready, at: p.updatedAt })) : []);
  const names = new Map(data.projects.map((p) => [p.id, p.name]));
  return <>
    <Measures values={[
      ["Active projects", open.filter((p) => p.state === "running").length],
      ["Work in progress", open.reduce((sum, p) => sum + p.active, 0), "Active tasks"],
      ["Awaiting review", open.reduce((sum, p) => sum + p.reviews.length + p.uncertain.length, 0)],
      ["Active loops", data.loops.filter((l) => l.state === "active").length]
    ]} />
    <div className="cloud-split"><div>
      <Section title="Ready for dispatch" actions={<CloudLink href="/projects" className="ref">All projects</CloudLink>}>
        {!guest && <div className="cloud-bar"><Modes label="Queue" choices={[["standard","General"],["measurements","Measurements"]]} value={queueType} onSelect={select}/></div>}
        {!guest && !backlog.data ? <Loading error={backlog.error} retry={backlog.mutate} /> :
          pool.length ? <div className="cloud-table"><table><thead><tr><th>Project</th><th>{guest ? "Tasks" : "Roles"}</th><th>Updated</th></tr></thead>
            <tbody>{pool.map((p) => <tr key={p.id}>
              <td><CloudLink href={"/projects/" + p.id}>{names.get(p.id) ?? short(p.id)}</CloudLink></td>
              <td className="whitespace-normal">{p.roles.join(", ")}</td><td>{time(p.at)}</td>
            </tr>)}</tbody></table></div>
          : <Quiet>No work is ready. Launch a project from a published system to assign tasks.</Quiet>}
        {!!backlog.data?.due.length && <div className="cloud-pad">
          <h3>Check lease or child run</h3>
          {backlog.data.due.map((id) => <CloudLink className="ref block" key={id} href={"/projects/" + id}>{names.get(id) ?? short(id)}</CloudLink>)}
        </div>}
        {backlog.data?.more && <Quiet>Showing the first ten projects in each queue.</Quiet>}
      </Section>
      <Section title="Workflows" actions={<CloudLink href="/dashboard" className="ref">All workflows</CloudLink>}>
        {data.workflows.length ? <div className="cloud-table"><table><thead><tr><th>Workflow</th><th>Updated</th><th>Build</th></tr></thead>
          <tbody>{data.workflows.slice(0, 8).map((w) => <tr key={w.id}>
            <td><CloudLink href={"/systems/" + w.id}>{w.name}</CloudLink></td><td>{time(w.updatedAt)}</td>
            <td><CloudLink className="ref" href={guest ? "/systems?workflow=" + w.id : assistant(w.id)}>{guest ? "Use in system" : "Open assistant"}</CloudLink></td>
          </tr>)}</tbody></table></div> : <Quiet>Start a workflow in Workflows or choose a template.</Quiet>}
      </Section>
    </div>
    <div className="cloud-panel">
      <h2>Assign work</h2>
      <p>Set a role and instructions for each task. Workers claim one lease at a time and return a result before the lease expires.</p>
      <Jump href="/systems?design=1">Build from goal</Jump>
      {!guest && <Jump href="/settings/agents">Connect through Admetos MCP</Jump>}
      <h2>Measurement requests</h2>
      <p>Observers retrieve trial records. Fabric1 checks the reading against the model and selects the next task.</p>
      <Jump href="/studio?example=cooling&view=decisions">Plan measurements</Jump>
      <h2>Approval boundaries</h2>
      <p>People publish versions and resolve uncertain actions. Leaving an approval pending holds its dependent tasks.</p>
      <Jump href={guest ? "/projects" : "/approvals"}>Review work</Jump>
      <Jump href="/monitor">Monitor execution</Jump>
      <small>Counts cover the last {data.window} records of each type. Dispatch checks task availability again when a lease is requested.</small>
    </div></div>
  </>;
}

function Loops({ data, skills, refresh }: { data: Overview; skills: Skills; refresh: () => void }) {
  const { go } = useCloud();
  const [workflow, setWorkflow] = useState(data.workflows[0]?.id ?? "");
  const [name, setName] = useState("");
  const [objective, setObjective] = useState("");
  const versionFields = useVersionFields(skills);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const version = versionFields.read(objective);
      const result = await callApi<{ loop: { id: string } }>("/api/loops", { method: "POST", body: { version, name, systemId: workflow } });
      if (!result.ok) return setError(result.message);
      refresh();
      go("/loops/" + result.data.loop.id);
    } catch (e) {
      setError(e instanceof SyntaxError ? "Check the JSON in measures and limits." : e instanceof Error ? e.message : "Check the version details.");
    } finally { setBusy(false); }
  }

  return <div className="cloud-split">
    <Section title="Standing objectives">
      {data.loops.length ? <div className="cloud-table"><table><thead><tr><th>Loop</th><th>Status</th><th>Versions</th><th>Updated</th></tr></thead>
        <tbody>{data.loops.map((l) => <tr key={l.id}>
          <td><CloudLink href={"/loops/" + l.id}>{l.name}</CloudLink><small className="summary">{l.objective}</small></td>
          <td><State value={l.state} /></td><td>{l.versionCount}</td><td>{time(l.updatedAt)}</td>
        </tr>)}</tbody></table></div> : <Quiet>No loops yet. A loop pins a workflow version to an objective and its measures.</Quiet>}
    </Section>
    {canEdit(data.workspace.role) && <div className="cloud-panel">
      <h2>New loop</h2>
      <InputGroup label="Workflow"><Select size="sm" aria-label="Workflow" value={workflow} onValueChange={(choice) => setWorkflow(choice)} placeholder="Choose a workflow"
        options={data.workflows.map((w) => ({ value: w.id, label: w.name }))} /></InputGroup>
      <InputGroup label="Loop name"><Input density="compact" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></InputGroup>
      <InputGroup label="Objective"><Textarea density="compact" value={objective} rows={3} maxLength={500} onChange={(e) => setObjective(e.target.value)} /></InputGroup>
      {versionFields.fields}
      <Notice>{error}</Notice>
      <Action primary disabled={!workflow || !name.trim() || !objective.trim() || busy} onClick={create}>Save draft loop</Action>
      <small>A person must activate this version before it can run.</small>
    </div>}
  </div>;
}

export function Agents({ skills }: { skills: Skills }) {
  const { guest, params } = useCloud();
  const { data, error, mutate } = useRecord("overview");
  const choices = guest ? tabs.filter(([id]) => id === "work" || id === "capacity" || id === "skills") : tabs;
  const [tab, setTab] = useState<Tab>(choices.find(([id]) => id === params.get("tab"))?.[0] ?? "work");
  const [search, setSearch] = useState("");
  if (!data) return <Loading error={error} retry={mutate} />;
  const filtered = skills.filter((s) => (s.name + " " + s.description).toLowerCase().includes(search.toLowerCase()));
  return <>
    <CloudTitle title="Agents" subline="Task dispatch, builder sessions and reusable instructions">
      {!guest && <Jump href="/settings/agents">Connect an agent</Jump>}
      {canEdit(data.workspace.role) && <Jump primary href="/systems?new=1">New system</Jump>}
      <Refresh run={mutate} />
    </CloudTitle>
    <div className="cloud-bar"><Modes label="Agent views" choices={choices} value={tab} onSelect={setTab} />
      <CloudLink className="ref" href="/map?view=product&area=protocol">Product map</CloudLink>
    </div>
    {tab === "work" && <Fleet data={data} />}
    {tab === "capacity" && <CapacityView data={data} />}
    {tab === "builder" && <div className="cloud-split">
      <div><BuilderRecords overview={data} /></div>
      <div className="cloud-panel"><BuilderPolicy /></div>
    </div>}
    {tab === "loops" && <Loops data={data} skills={skills} refresh={() => void mutate()} />}
    {tab === "skills" && <>
      <div className="cloud-bar"><Filter label="Search skills" value={search} change={setSearch} /><small>{filtered.length} skills</small></div>
      <Section title="On-demand instructions" actions={<><a className="t-link" href={guest ? "https://docs.admetos.si/pipes/fabric1-agent-kit.zip" : "/api/skills?kit=agent"} download>Agent kit</a>
        {!guest && <a className="t-link" href="/api/skills" download>All skills</a>}</>}>
        {filtered.length ? <div className="cloud-table"><table><thead><tr><th>Skill</th><th>Use when</th></tr></thead>
          <tbody>{filtered.map((s) => <tr key={s.name}><td>{guest ? <a className="t-link" href={"https://docs.admetos.si/skills/" + encodeURIComponent(s.name) + "/SKILL.md"} target="_blank" rel="noreferrer"><code>{s.name}</code></a> : <a className="t-link" href={"/api/skills?name=" + encodeURIComponent(s.name)} download title={"Download " + s.name}><code>{s.name}</code></a>}</td>
            <td><p className="max-w-[95ch] whitespace-normal">{s.description}</p></td></tr>)}</tbody>
        </table></div> : <Quiet>No skills match that search.</Quiet>}
      </Section>
    </>}
  </>;
}
