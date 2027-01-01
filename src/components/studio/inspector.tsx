"use client";

import { useState } from "react";
import { Action, Filter, InputGroup } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkmark, ChevronDown, ChevronRight, Dismiss, Warning } from "@/components/ui/icon";
import { formula, type Scope } from "@/domain/studio/assemble";
import { join, parentOf, within } from "@/domain/studio/format";
import { applySettings, isolate, occurrences, rawLink, setConnection } from "@/domain/studio/composition";
import { health, unitOf, type Reading } from "@/domain/studio/evaluate";
import { describe, scopeWires, trail } from "@/domain/studio/projection";
import { ink, number, Pick, range, reading, terms, Tool, useStudio } from "./context";
import { Spark } from "./plot";
import { LevelPanel } from "./levels/navigator";

export function Status({ value }: { value?: boolean }) {
  return value === undefined ? null : <span className="st-status" data-ok={value} title={value ? "Within limits" : "Outside limits"}>
    {value ? <Checkmark animate="none" /> : <Warning animate="none" />}<span className="sr-only">{value ? "Pass" : "Miss"}</span>
  </span>;
}

function Results({ items }: { items: Reading[] }) {
  const { report: r, plot } = useStudio();
  return items.map((m, i) => <SurfaceButton key={i} surface="studioMetric" title={m.variable + " · " + range(m, m.unit)}
    onClick={() => plot(m.variable)}>
    <span>{m.name}</span><Spark values={r?.run.series[m.variable]} index={i} />
    <small>{reading(m.value, m.unit, true)}</small><Status value={m.pass} />
  </SurfaceButton>);
}

function Overview() {
  const { a, scope, report, change: go, enter, save, select } = useStudio();
  const tests = report && health(report, scope.path);
  const direct = report?.readings.filter((m) => m.scope === scope.path) ?? [];
  const children = [...scope.children.values()];
  const uses = occurrences(a, scope.definition.id);
  return <>
    <div className="st-block st-caption"><h2>{scope.name}</h2>
      {scope.definition.note && <p>{scope.definition.note}</p>}
      {scope.path && <div className="st-inline">
        <Action onClick={() => save(scope.path)}>Save component</Action>
        <SurfaceButton onClick={() => select(scope.path)}>Ports</SurfaceButton>
      </div>}
    </div>
    {tests && <div className="st-block">
      <div className="st-strip"><h3>Measurements</h3>
        <SurfaceButton onClick={() => go("Checks")}>{tests.tests.length ? (tests.tests.length - tests.misses.length) + " / " + tests.tests.length + " passed" : "Add a check"} <ChevronRight /></SurfaceButton>
      </div>
      {!!tests.timing.length && <div className="st-strip"><h3>Timing</h3>
        <SurfaceButton onClick={()=>go("Timing")}>{tests.timing.filter(r=>r.status==="pass").length} / {tests.timing.length} passed <ChevronRight /></SurfaceButton>
      </div>}
      <Results items={direct.slice(0, 8)} />
      {!direct.length && <p>Choose a variable and set a target in Checks.</p>}
    </div>}
    {!!children.length && <div className="st-block">
      <div className="st-strip"><h3>Subsystems</h3><span>{children.length}</span></div>
      {children.map((s, i) => <SurfaceButton key={s.path} surface="studioRow" onClick={() => enter(s.path)}>
        <span className="st-key" style={{ color: ink(i) }} />
        <span className="st-clip">{s.name}</span>
        <small>{s.definition.parts.length} parts</small><ChevronRight />
      </SurfaceButton>)}
    </div>}
    <div className="st-block">
      <div className="st-strip"><h3>Structure</h3><SurfaceButton onClick={() => go("Build")}>Edit parts</SurfaceButton></div>
      <dl className="st-pairs">
        <dt>Variables</dt><dd>{[...a.variables.values()].filter((v) => v.part.kind !== "cloud" && within(v.path, scope.path)).length}</dd>
        <dt>Connections</dt><dd>{a.wires.filter((w) => within(w.scope, scope.path)).length}</dd>
        <dt>Feedback loops</dt><dd><SurfaceButton onClick={() => go("Feedback")}>{report ? report.feedback.loops.filter((l) => l.nodes.some((p) => within(p, scope.path))).length : "–"} <ChevronRight /></SurfaceButton></dd>
        <dt>Ports</dt><dd>{scope.ports.length}</dd>
        <dt>Instances</dt><dd>{uses.length}</dd>
      </dl>
    </div>
  </>;
}

function Tree({ scope, q }: { scope: Scope; q: string }) {
  const { report, selected, enter, select, step } = useStudio();
  const [closed, toggle] = useState<Set<string>>(new Set());
  return scope.definition.parts.map((part) => {
    const path = join(scope.path, part.id);
    const child = scope.children.get(part.id);
    const visible = !closed.has(path) || !!q;
    const label = [path, part.kind, part.name, formula(part), part.note].join(" ").toLowerCase();
    if (!child && !label.includes(q)) return null;
    return <div key={path} className="st-branch">
      <div className="st-outline-row" data-current={selected.path === path}>
        {child && <Tool title={(visible ? "Fold " : "Unfold ") + part.name} onClick={() => {
          const next = new Set(closed);
          if (visible) next.add(path); else next.delete(path);
          toggle(next);
        }}>{visible ? <ChevronDown /> : <ChevronRight />}</Tool>}
        <SurfaceButton surface="studioLine" title={path} onClick={() => child ? enter(path) : select(path)}>
          <span className="st-clip">{part.name}</span>
          <small>{child ? child.definition.parts.length + " parts" : report?.run.series[path] ? number(report.run.series[path][step], true) : terms[part.kind]}</small>
        </SurfaceButton>
      </div>
      {child && visible && <Tree scope={child} q={q} />}
    </div>;
  });
}

export function Outline() {
  const { a, scope, enter } = useStudio();
  const [filter, query] = useState("");
  return <>
    <div className="st-block"><Filter label="Find a part" value={filter} change={query} /></div>
    <div className="st-block st-tree">
      <SurfaceButton surface="studioRoot" onClick={() => enter("")}>{filter ? a.root.name : scope.name}</SurfaceButton>
      <Tree scope={filter ? a.root : scope} q={filter.trim().toLowerCase()} />
    </div>
  </>;
}

function Properties() {
  const { a, scope, selected, step, report, update, change: go, edit, enter, plot, save, choose } = useStudio();
  const { path, wire } = selected;
  const connection = wire && a.wires.find((w) => w.id === wire);
  const child = a.scopes.get(path), variable = a.variables.get(path);
  const part = variable?.part;
  const owner = child ?? a.scopes.get(parentOf(path)) ?? scope;
  const uses = occurrences(a, owner.definition.id);
  const links = scopeWires(a, path);
  const series = report?.run.series[path];
  const adjustable = a.controls.has(path);
  const expression = part && (formula(part) ?? (part.kind === "stock" ? part.initial : ""));
  const binding=a.sharing?.members.get(path);
  if (connection && connection.shared) return <div className="st-block st-list">
    <h2>Shared stock</h2>
    <p>The same quantity is available at both addresses. Changing a delay would create a different model.</p>
    <h3>Physical stock</h3><Pick path={connection.source}>{connection.source}</Pick>
    <h3>Reads through</h3><Pick path={connection.target}>{connection.target}</Pick>
    <Action onClick={()=>enter(parentOf(connection.source),"Sharing")}>Inspect sharing</Action>
  </div>;
  if (connection) return <>
    <div className="st-block st-caption"><h2>{connection.label ?? "Connection"}</h2>
      <p>{connection.kind} · {connection.implicit ? "From equation" : "Explicit link"}</p>
    </div>
    <div className="st-block st-list">
      <h3>Source</h3><Pick path={connection.source}>{connection.source}</Pick>
      <h3>Destination</h3><Pick path={connection.target}>{connection.target}</Pick>
      <dl className="st-pairs">
        <dt>Sign</dt><dd>{connection.polarity ?? "Automatic"}</dd>
        <dt>Delay</dt><dd>{connection.delay ? reading(connection.delay.time, a.book.time.unit) : "None"}</dd>
        {connection.delay && <><dt>Order</dt><dd>{connection.delay.order}</dd></>}
      </dl>
      <Action onClick={() => connection.initial ? edit(connection.target) : edit(undefined, connection)}>{connection.initial ? "Edit initial value" : "Edit connection"}</Action>
      {connection.kind !== "material" && !connection.initial && <form className="st-list" onSubmit={(e) => {
        e.preventDefault();
        const time = Number(new FormData(e.currentTarget).get("delay"));
        update(() => setConnection(a, connection.scope, { ...rawLink(connection),
          delay: time ? { order: connection.delay?.order ?? 1, time } : undefined }, connection), "Connection updated");
      }}>
        <InputGroup label={"Delay (" + a.book.time.unit + ")"}><Input type="number" density="compact" name="delay" min={0} step="any" defaultValue={connection.delay?.time ?? 0} required /></InputGroup>
        <Action type="submit">Apply delay</Action>
      </form>}
    </div>
  </>;
  return <>
    <div className="st-block st-caption">
      <div className="st-strip"><h2>{describe(a, path)}</h2><Tool title="Close selection" onClick={() => choose("overview")}><Dismiss /></Tool></div>
      <span className="st-muted">{child ? "System" : part && terms[part.kind]}</span><code>{path || "root"}</code>
      {part?.note && <p>{part.note}</p>}
      {binding&&<div className="st-list">
        <h3>Shared at</h3><Pick path={binding.owner}>{binding.owner}</Pick>
        <p>The local initial value of {binding.fallback} applies only when this instance runs separately.</p>
        <Action onClick={()=>enter(parentOf(binding.via),"Sharing")}>Inspect sharing</Action>
      </div>}
      {a.sharing?.byOwner.has(path)&&<Action onClick={()=>enter(owner.path,"Sharing")}>Inspect sharing</Action>}
      {variable && scope.path !== owner.path && <div className="st-inline">
        <SurfaceButton onClick={() => enter(owner.path)}>Open {owner.name} <ChevronRight /></SurfaceButton>
      </div>}
      {child && <div className="st-inline">
        {child !== scope && <Action onClick={() => enter(child.path)}>Open system</Action>}
        <Action onClick={() => save(child.path)}>Save component</Action>
      </div>}
    </div>
    {series && <div className="st-block">
      <div className="st-strip"><h3>At {number(report!.run.times[step])} {a.book.time.unit}</h3><SurfaceButton onClick={() => plot(path)}>Plot <ChevronRight /></SurfaceButton></div>
      <div className="st-strip"><strong>{reading(series[step], unitOf(a, path))}</strong><Spark values={series} /></div>
      {expression && <code>{expression}</code>}
      {adjustable && <form className="st-inline" onSubmit={(e) => {
        e.preventDefault();
        const value = Number(new FormData(e.currentTarget).get("value"));
        update(() => applySettings(a, { [path]: value }), "Updated " + part!.name);
      }}>
        <Input key={a.controls.get(path)} type="number" name="value" step="any" required defaultValue={a.controls.get(path)} aria-label={"Value of " + part?.name} density="compact" />
        <Action type="submit">Apply</Action>
      </form>}
      {part?.kind === "constant" && !adjustable && <p>A connected input supplies this value.</p>}
      <div className="st-inline"><Action onClick={() => { plot(path); go("Checks"); }}>Set target</Action>
        {adjustable && <Action onClick={() => { plot(path); go("Experiment"); }}>Sweep</Action>}</div>
    </div>}
    {child && child.definition.ports.length > 0 && <div className="st-block">
      <div className="st-strip"><h3>Ports</h3><span>{child.ports.length}</span></div>
      {child.ports.map((p) => <div key={p.id} className="st-link"><Pick path={join(path, p.binds)}>{p.name}</Pick>
        <small>{p.kind.replace("_", " ")} · {p.unit}</small></div>)}
    </div>}
    <div className="st-block st-list">
      <h3>Definition</h3>
      <span className="st-muted">{owner.definition.name} · {uses.length} {uses.length === 1 ? "instance" : "instances"}</span>
      {uses.length > 1 && <><p>Edits to this definition affect every instance. Parameter values can vary by instance.</p>
        <Action onClick={() => update(() => isolate(a, owner.path), "Separated " + owner.name)}>Edit this instance separately</Action>
        {uses.map((s) => <Pick open path={s.path} key={s.path}>{trail(a, s.path).slice(1).map((x) => x.name).join(" / ")}</Pick>)}
      </>}
      <Action onClick={() => path ? edit(path) : go("Build")}>{variable ? "Edit definition" : path ? "Edit instance" : "Edit parts"}</Action>
      {child && <Action onClick={() => enter(path, "Build")}>Edit internal parts</Action>}
    </div>
    {[["Receives from", links.incoming, "source"], ["Sends to", links.outgoing, "target"]].map(([name, wires, side]) => {
      const rows = wires as typeof links.incoming;
      if (!rows.length) return null;
      return <div className="st-block" key={String(name)}><div className="st-strip"><h3>{String(name)}</h3><span>{rows.length}</span></div>
        {rows.map((w) => <div key={w.id} className="st-link">
          <Pick path={w[side as "source" | "target"]} /><small>{w.kind}{w.delay ? " · " + w.delay.time + " " + a.book.time.unit : ""}</small>
        </div>)}
      </div>;
    })}
  </>;
}

export function Inspector({ tab }: { tab: "overview" | "outline" | "properties" | "levels" }) {
  const { choose, selected, scope, mode } = useStudio();
  return <aside className="st-inspector" aria-label="System inspector">
    <div className="st-tabs">
      <SurfaceButton aria-pressed={tab === "overview"} onClick={() => choose("overview")}>Overview</SurfaceButton>
      <SurfaceButton aria-pressed={tab === "outline"} onClick={() => choose("outline")}>Outline</SurfaceButton>
      {mode==="Map"&&scope.children.size>0&&<SurfaceButton surface="levelTab" aria-pressed={tab==="levels"} onClick={()=>choose("levels")}>Levels</SurfaceButton>}
      <SurfaceButton aria-pressed={tab === "properties"} onClick={() => choose("properties")}>Inspector</SurfaceButton>
    </div>
    <div className="st-scroll" key={tab + (tab === "properties" ? (selected.wire ?? selected.path) : "")}>
      {tab === "overview" ? <Overview /> : tab === "outline" ? <Outline /> : tab==="levels" ? <LevelPanel /> : <Properties />}
    </div>
  </aside>;
}
