"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Add } from "@/components/ui/icon";
import { BOUNDARY_LIMITS, composeSystems, measurePart, parseComposition, ports, shape, type Wiring } from "@/domain/cloud/hierarchy";
import { policySchema, type Policy } from "@/domain/cloud/plan";
import type { Version } from "@/domain/cloud/catalog";
import type { Overview } from "@/domain/cloud/overview";
import { Limits } from "./composer";
import { useAction, useCloud } from "./data";
import { PlanGraph, TaskDetail } from "./plan-graph";
import { Action, CloudLink, CloudTitle, cost, duration, Filter, InputGroup, Jump, Modes, Notice, Quiet, Section, short } from "./ui";
import "./combine.css";

type Draft = { name: string; goal: string; wiring: Wiring; policy: Policy };
type Part = Wiring["parts"][number];
type Edge = Wiring["links"][number];
type Library = Overview["versions"];
type Page = "parts" | "links" | "preview" | "json";
const describe = (error: unknown) => error instanceof Error ? error.message : "Check this composition.";
const count = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");
const sharedInput = "Every component can read the project input. Use connections to control which task results it can read.";
const initial = (from?: Version, reuse = false): Draft => {
  if (!reuse && from?.hierarchy?.wiring)
    return { name: from.plan.name, goal: from.plan.goal, policy: from.plan.policy, wiring: from.hierarchy.wiring };
  const parts = from?.state === "published" ? [{ id:"unit1", version: from.id }] : [];
  return { name: "Untitled system", goal: "", wiring: { parts, links: [] }, policy: from?.plan.policy ?? policySchema.parse({}) };
};

type Editor = { wiring: Wiring; change: (wiring: Wiring) => void; loaded: Map<string, Version> };

function Components({ wiring, change, loaded, library }: Editor & { library: Library }) {
  const [query, search] = useState("");
  const { guest } = useCloud();
  const { parts, links } = wiring;
  const full = parts.length === BOUNDARY_LIMITS.parts;
  const options = library.map(v => ({value: v.id, label: v.name + " / " + short(v.id)}));
  const matches = library.filter(v => [v.name, v.goal, v.id].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  function add(version: string, label?: string) {
    let i = 1;
    while (parts.some(p => p.id === "unit" + i)) i++;
    change({ parts: [...parts, { id: "unit" + i, version, label }], links });
  }
  function replace(part: Part, next: Part) {
    change({ parts: parts.map(p => p === part ? next : p),
      links: part.version === next.version ? links : links.map(l => l.from === part.id || l.to === part.id ?
        { from:l.from, to:l.to, mode:"wait" } : l) });
  }
  return <>
    <Section title={"Components (" + parts.length + "/" + BOUNDARY_LIMITS.parts + ")"}>
      {parts.map(p => {
        const v = loaded.get(p.version);
        const boundary = v && ports(v.plan);
        const cut = links.filter(l => l.to !== p.id && l.from !== p.id);
        return <div className="join-row" key={p.id}>
          <div className="join-top">
            <div className="cloud-actions">
              <code>{p.id}</code>
              {v && boundary && <small>{count(v.plan.tasks.length, "task")} · {count(boundary.inputs.length,"entry point")} · {count(boundary.outputs.length,"exit")}</small>}
            </div>
            <div className="cloud-actions">
              <Action aria-label={"Duplicate " + p.id} disabled={full} onClick={() => add(p.version, p.label)}>Duplicate</Action>
              <Action aria-label={"Remove " + p.id} title={"Also removes " + count(links.length - cut.length, "connection")}
                onClick={() => change({ parts: parts.filter(part => part !== p), links: cut })}>Remove</Action>
            </div>
          </div>
          <div className="join-fields">
            <InputGroup label="Instance label">
              <Input density="compact" aria-label={"Instance label " + p.id} maxLength={80} value={p.label ?? ""} placeholder={v?.plan.name}
                onChange={e => replace(p, { ...p, label:e.target.value || undefined })} />
            </InputGroup>
            <InputGroup label="Published version">
              <Select size="sm" aria-label={"Published version " + p.id} value={p.version} placeholder={v ? v.plan.name + " / " + v.state : short(p.version)}
                options={options} onValueChange={version => replace(p, { ...p, version })} />
            </InputGroup>
          </div>
          {v && <small>{v.plan.goal}</small>}
        </div>;
      })}
      {!parts.length && <Quiet>Add published systems below. Each instance has its own state, results and costs.</Quiet>}
    </Section>
    <Section title="Published systems" actions={<Filter label="Find a system" value={query} change={search} />}>
      {!library.length && <div className="cloud-pad cloud-form"><p>Publish a system before reusing it here.</p>
        <div className="cloud-actions"><Jump href="/systems?new=1">Build a system</Jump>
          {guest && <Jump href="/systems?network=research">Explore a nested example</Jump>}</div>
      </div>}
      {!!library.length && !matches.length && <Quiet>No matching versions.</Quiet>}
      {matches.map(v => <div className="join-line" key={v.id}>
        <div className="min-w-0">
          {guest ? <span title={v.goal}>{v.name}</span> : <CloudLink href={"/systems?version=" + v.id} target="_blank" rel="noopener" className="ref">{v.name}</CloudLink>}
          <small className="block"><code>{short(v.id)}</code> · {count(v.count,"task")}{v.structure ? " · " + count(v.structure.instances, "instance") : ""}</small>
        </div>
        <Action disabled={full} aria-label={"Add " + v.name + " " + short(v.id)} onClick={() => add(v.id)}><Add />Add</Action>
      </div>)}
    </Section>
  </>;
}

function PortList({ version, side, selected, change }: {
  version: Version; side: "inputs" | "outputs"; selected?: string[]; change: (ids?: string[]) => void;
}) {
  const available = ports(version.plan)[side];
  const keys = selected ?? available;
  return <fieldset className="cloud-checks">
    <legend className="cloud-legend mb-2">{side === "inputs" ? "Receive at" : "Send from"}</legend>
    {available.map(key => <label key={key}>
      <Input density="compact" type="checkbox" checked={keys.includes(key)} disabled={keys.length === 1 && keys[0] === key}
        onChange={e => {
          const next = available.filter(id => id === key ? e.target.checked : keys.includes(id));
          change(next.length === available.length ? undefined : next);
        }} />
      <span>{version.plan.tasks.find(t => t.id === key)?.title} <small> / {key}</small></span>
    </label>)}
    {keys.some(k => !available.includes(k)) && <Action onClick={() => change()}>Reset to all {side}</Action>}
  </fieldset>;
}

// Include only unconnected pairs which would keep the dependency graph acyclic.
function validPairs({ parts, links }: Wiring, editing?: Edge) {
  const active = links.filter(l => l !== editing);
  return parts.flatMap(({id: from}) => {
    const blocked = new Set([from]);
    for (let i = 0; i < parts.length; i++) {
      const size = blocked.size;
      for (const l of active) if (blocked.has(l.to)) blocked.add(l.from);
      if (size === blocked.size) break;
    }
    for (const l of active) if (l.from === from) blocked.add(l.to);
    return parts.filter(p => !blocked.has(p.id)).map(p => ({from, to:p.id}));
  });
}

function Connections({ wiring, change, loaded }: Editor) {
  const { parts, links } = wiring;
  const first = validPairs(wiring)[0];
  const choices = parts.map(p => ({ value:p.id, label:(p.label || loaded.get(p.version)?.plan.name || short(p.version)) + " / " + p.id }));
  const version = (id: string) => loaded.get(parts.find(p => p.id === id)!.version);
  return <>
    <Section title={"Connections (" + links.length + ")"} actions={
      <Action disabled={!first || links.length === BOUNDARY_LIMITS.links}
        onClick={() => change({parts, links:[...links, { ...first, mode:"wait" }]})}><Add />Connect</Action>}>
      <div className="cloud-pad"><p>All entry tasks wait for all exits on the other side. A wait-only connection shares no answers.</p>
        <small>{sharedInput}</small></div>
      {!links.length && <Quiet>{parts.length < 2 ? "Add at least two components first." : "These components can run in parallel."}</Quiet>}
      {links.map((l, index) => {
        const left = version(l.from), right = version(l.to);
        const pairs = validPairs(wiring, l);
        const patch = (next: Partial<Edge>) => change({ parts, links:links.map(link => link === l ? { ...l, ...next } : link) });
        const options = choices.map(c => ({ ...c, disabled:!pairs.some(p => p.from === c.value) }));
        const order = index + 1;
        return <div className="join-row" key={index}>
          <div className="join-top">
            <Modes label={"Connection " + order} choices={[[ "wait", "Wait only" ], [ "results", "Share results" ]]} value={l.mode}
              onSelect={mode => { if (l.mode !== mode) patch({mode, send:undefined, receive:undefined}); }} />
            <Action aria-label={"Remove connection " + order} onClick={() => change({parts,links:links.filter(v => v !== l)})}>Remove</Action>
          </div>
          <div className="join-fields">
            <InputGroup label="From">
              <Select size="sm" aria-label={"From " + order} value={l.from} options={options} onValueChange={from => {
                if (from === l.from) return;
                const to = pairs.find(p => p.from === from && p.to === l.to)?.to ?? pairs.find(p => p.from === from)!.to;
                patch({from, to, send:undefined, receive:undefined, mode:"wait"});
              }} />
            </InputGroup>
            <InputGroup label="To">
              <Select size="sm" aria-label={"To " + order} value={l.to}
                options={choices.map(c => ({ ...c, disabled:!pairs.some(p => p.from === l.from && p.to === c.value) }))}
                onValueChange={to => {if (to !== l.to) patch({to, send:undefined, receive:undefined, mode:"wait"});}} />
            </InputGroup>
          </div>
          {l.mode === "results" && left && right && <div className="join-fields">
            <PortList version={left} side="outputs" selected={l.send} change={send => patch({ send })} />
            <PortList version={right} side="inputs" selected={l.receive} change={receive => patch({ receive })} />
          </div>}
        </div>;
      })}
    </Section>
    <Quiet>Changing an endpoint resets sharing. Circular dependencies and duplicate connections are unavailable.</Quiet>
  </>;
}

export function Combination({ from, data, reuse = false }: { from?: Version; data: Overview; reuse?: boolean }) {
  const { read, go, guest } = useCloud();
  const { submit, busy, error } = useAction();
  const parent = reuse || !from?.hierarchy?.wiring ? undefined : from.id;
  const [spec, update] = useState(() => initial(from, reuse));
  const [mode, setMode] = useState<Page>("parts");
  const [json, source] = useState("");
  const [message, explain] = useState("");
  const [task, choose] = useState("");
  const ids = [...new Set(spec.wiring.parts.map(p => p.version))];
  const key = ids.length ? [guest ? "guest:components" : "components", data.workspace.id, ...ids] : null;
  const versions = useSWR(key, () => Promise.all(ids.map(id => read("/api/cloud?version=" + encodeURIComponent(id)) as Promise<Version>)),
    { shouldRetryOnError:false, revalidateOnFocus:!guest });
  const loaded = new Map(versions.data?.map(v => [v.id, v]));
  const library = data.versions.filter(v => v.state === "published");
  for (const v of loaded.values()) if (v.state === "published" && !library.some(record => record.id === v.id)) {
    library.push({ ...v, name:v.plan.name, goal:v.plan.goal, policy:v.plan.policy, count:v.plan.tasks.length, structure:shape(v.hierarchy) });
  }
  const assembled = useMemo(() => {
    if (!versions.data) return {};
    try {
      const v = composeSystems(spec, versions.data);
      return { v, m:measurePart(v.plan), size:shape(v.hierarchy) };
    } catch (e) {
      return { issue:describe(e) };
    }
  }, [spec, versions.data]);
  const { v, size, m } = assembled;
  const picked = v?.plan.tasks.find(t => t.id === task);
  const modify = (patch: Partial<Draft>) => update(s => ({...s, ...patch}));
  const props = { wiring:spec.wiring, change:(wiring: Wiring) => modify({wiring}), loaded };
  const save = async () => {
    if (!v || mode === "json") return;
    const saved = await submit("combine", { spec, parent });
    if (saved) go("/systems?version=" + saved.id);
  };
  const select = (next: Page) => {
    if (mode === next) return;
    if (next === "json") source(JSON.stringify(spec,null,2));
    setMode(next);
    explain("");
    choose("");
  };
  const apply = () => {
    try {
      if (json.length > 100000) throw new Error("Keep this definition under 100,000 characters.");
      const parsed = parseComposition(JSON.parse(json));
      update({ ...parsed, policy:policySchema.parse(parsed.policy ?? {}) });
      select("parts");
    } catch (e) { explain(describe(e)); }
  };
  const missing = !ids.length ? "Choose a published component to start." :
    versions.error ? "A source is unavailable. Check the chosen versions." :
    !versions.data ? "Loading versions…" : !spec.name.trim() ? "Give this system a name." :
    !spec.goal.trim() ? "Describe what this system should accomplish." : assembled.issue;
  const unsaved = mode === "json" && json !== JSON.stringify(spec,null,2);
  return <div className="system-builder join-editor">
    <CloudTitle title={parent ? "Edit composition" : "Combine systems"}
      subline={parent ? "New version of " + from!.plan.name + " / " + short(parent) : "Name each instance, connect its tasks and evaluate the resulting system."}>
      <Jump href={from ? "/systems?version=" + from.id : "/systems?library=1"}>Cancel</Jump>
      <Action primary disabled={!!busy || !v || !!missing || mode === "json"} onClick={save}>{busy ? "Saving…" : "Save draft"}</Action>
    </CloudTitle>
    <div className="cloud-bar">
      {unsaved ? <small>Apply or discard the JSON changes to continue.</small> :
        <Modes label="Composition" choices={[[ "parts", "Components" ], [ "links", "Connections" ], [ "preview", "Preview" ], [ "json", "JSON" ]]}
          value={mode} onSelect={select} />}
      {m && size && !unsaved && <small>{count(size.instances,"instance")} · {count(size.depth,"level")} · {count(m.tasks,"task")}</small>}
    </div>
    <div className="cloud-split">
      <div className="join-body" key={mode}>
        {mode === "parts" && <Components {...props} library={library} />}
        {mode === "links" && <Connections {...props} />}
        {mode === "preview" && (v && !missing ? <PlanGraph plan={v.plan} hierarchy={v.hierarchy} selected={task} choose={choose} /> :
          <Quiet>{missing}</Quiet>)}
        {mode === "json" && <div className="cloud-form cloud-pad">
          <InputGroup label="Composition JSON" description="Use published version IDs in this workspace. Instance IDs and connection endpoints must match.">
            <Textarea density="compact" rows={22} spellCheck={false} value={json} onChange={e => source(e.target.value)} />
          </InputGroup>
          <Notice>{message}</Notice>
          <div className="cloud-actions"><Action primary onClick={apply}>Apply JSON</Action>
            <Action onClick={() => select("parts")}>Discard changes</Action></div>
        </div>}
      </div>
      <aside className="cloud-panel">
        <Notice>{error}</Notice>
        {mode === "preview" && picked && <><TaskDetail task={picked} /><Action onClick={() => choose("")}>System settings</Action></>}
        {!(mode === "preview" && picked) && <>
          <fieldset disabled={mode === "json"} className="cloud-form">
            <InputGroup label="System name"><Input density="compact" value={spec.name} maxLength={100} onChange={e => modify({name:e.target.value})} /></InputGroup>
            <InputGroup label="Goal"><Textarea density="compact" rows={3} maxLength={1200} placeholder="Describe the expected outcome"
              value={spec.goal} onChange={e => modify({goal:e.target.value})} /></InputGroup>
            <Limits policy={spec.policy} change={patch => update(s => ({ ...s, policy:{ ...s.policy, ...patch } }))} />
          </fieldset>
          {mode !== "json" && (missing ? <Notice role="status">{missing}</Notice> : m && <>
            <div className="join-totals">
              <div>Nominal path <span>{duration(m.nominalPathMs)}</span></div>
              <div>One pass <span>{cost(m.onePassMicros)}</span></div>
              <div>All attempts <span>{cost(m.reserveMicros)}</span></div>
              <div>Human approvals <span>{m.approvals}</span></div>
              <div>External actions <span>{m.effects}</span></div>
            </div>
            {m.reserveMicros > spec.policy.budgetMicros && <Notice role="status">Some attempts could exhaust the project budget.</Notice>}
          </>)}
          <small>One policy covers the whole project. Read attempts must respect every component’s limit. Each source keeps its workflows, approvals and access requirements.</small>
          <small>{sharedInput}</small>
        </>}
      </aside>
    </div>
  </div>;
}
