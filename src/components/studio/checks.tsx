"use client";

import { useState } from "react";
import {EvaluationRail} from "./evaluation-rail";
import { Action, Filter } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Add, Checkmark, ChevronRight, TaskList } from "@/components/ui/icon";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup,
  DropdownMenuLabel, DropdownMenuItem
} from "@/components/ui/dropdown-menu";
import { change, occurrences } from "@/domain/studio/composition";
import { READINGS, type Measure, unprefix, within } from "@/domain/studio/format";
import { describe } from "@/domain/studio/projection";
import { unitOf, type Reading } from "@/domain/studio/evaluate";
import { Field, Head, Menu, useChoices, usePanelFocus } from "./controls";
import { useStudio, range, reading, readings } from "./context";
import { Spark } from "./plot";
import { Status } from "./inspector";

const sections=[
  {title:"System requirements",items:[
    ["Checks","Measure outcomes"],["Sensitivity","Trace a measurement"],["Tuning","Tune settings together"],["Continuous","Check between readings"],["Choice","Choose an operating policy"],["Timing","Check deadlines"],["Capacity","Verify resources"],["Reliability","Trace failures"],["Invariance","Check operating limits"],["Adaptive","Design a measurement policy"]
  ]},
  {title:"System design",items:[
    ["Architecture","Compose alternatives"],["Sizing","Allocate shared limits"],["Joint","Coordinate controls"],["Signals","Price information"],["Stability","Check feedback stability"],["Sweep","Search many designs"],["Placement","Place tasks"]
  ]},
  {title:"Behavior",items:[
    ["Experiment","Compare changes"],["Contributions","Explain change"],["Transition","Plan changes"],["Schedules","Test event orders"],["Resilience","Stress operating limits"],["Calibration","Fit measurements"]
  ]},
  {title:"Review",items:[["Decisions","Plan measurements"],["Evidence","Replay studies"]]}
] as const;

export function CheckTabs() {
  const { mode, change } = useStudio();

  return <div className="st-tools-row">
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SurfaceButton type="button" surface="icon" title="All evaluation tools" aria-label="All evaluation tools">
          <TaskList/>
        </SurfaceButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" studioTools collisionPadding={10} outline>
        {sections.map(({title,items})=><DropdownMenuGroup key={title}>
          <DropdownMenuLabel>{title}</DropdownMenuLabel>
          {items.map(([name,action])=><DropdownMenuItem key={name} onSelect={()=>change(name)} textValue={name}>
            <span className="st-tool-name">{name==="Choice"?"Policy":name}</span><span className="st-tool-action">{action}</span>
            {mode===name&&<Checkmark/>}
          </DropdownMenuItem>)}
        </DropdownMenuGroup>)}
      </DropdownMenuContent>
    </DropdownMenu>
    <EvaluationRail/>
  </div>;
}

type Edit = { scope: string; index: number };
function GoalEditor({ edit, done }: { edit: Edit; done: () => void }) {
  const { a, active, update } = useStudio();
  const { vars } = useChoices();
  const scope = a.scopes.get(edit.scope)!;
  const def = scope.definition;
  const measure = def.measures[edit.index];
  const options = vars.filter((v) => within(v.value, scope.path));
  const [path, select] = useState(measure ? (scope.path ? scope.path + "." : "") + measure.path :
    options.find((v) => v.value === active)?.value ?? options[0]?.value ?? "");
  const [rule, method] = useState(measure?.reading ?? "end");
  const count = occurrences(a, def.id).length;
  const apply = (item?: Measure) => {
    const ok = update(() => change(a.book, def.id, (d) => {
      if (edit.index < 0 && item) d.measures.push(item);
      else if (item) d.measures[edit.index] = item;
      else d.measures.splice(edit.index, 1);
    }), item ? "Measurement updated" : "Measurement removed");
    if (ok) done();
  };
  return <form className="st-list" onSubmit={(e) => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const optional = (name: string) => fields.get(name) ? Number(fields.get(name)) : undefined;
    apply({ name: String(fields.get("name") || describe(a, path)), path: unprefix(path, scope.path),
      reading: rule, from: optional("from"), until: optional("until"), min: optional("min"), max: optional("max") });
  }}>
    <h3>{measure ? "Edit measurement" : "New measurement"}</h3>
    <small>{def.name}{count > 1 ? " · affects all " + count + " instances" : ""}</small>
    <Field label="Name" maxLength={120} name="name" defaultValue={measure?.name} placeholder={describe(a, path)} />
    <Menu label="Variable" options={options} value={path} choose={select} />
    <Menu label="Reading" options={READINGS.map((key) => ({ label: readings[key], value: key }))} value={rule} choose={(x) => method(x as Measure["reading"])} />
    <div className="st-halves">
      <Field label="From" name="from" type="number" defaultValue={measure?.from} placeholder={String(a.book.time.start)} />
      <Field label="Until" name="until" type="number" defaultValue={measure?.until} placeholder={String(a.book.time.stop)} />
    </div>
    <div className="st-halves">
      <Field label="Minimum" name="min" type="number" defaultValue={measure?.min} placeholder="No limit" />
      <Field label="Maximum" name="max" type="number" defaultValue={measure?.max} placeholder="No limit" />
    </div>
    <small>Leave both limits empty to observe without a pass or fail.</small>
    <div className="st-actions"><Action primary type="submit" disabled={!path}>Save measurement</Action><Action onClick={done}>Cancel</Action>
      {measure && <Action danger onClick={() => apply()}>Remove</Action>}</div>
  </form>;
}

export function Checks() {
  const { report, reference, scope, change, plot, select, a, notify, seek } = useStudio();
  const panel = usePanelFocus<Edit>();
  const [filter, query] = useState("");
  const [misses, show] = useState(false);
  const counts = new Map<string, number>();
  const { focusTiming, exercise, focusSensitivity } = useStudio();
  const timing = report?.timing?.filter((r,i)=>(!misses || r.status!=="pass") &&
    (r.path+" "+a.timing?.[i].contract.name).toLowerCase().includes(filter.toLowerCase()));
  const priority = (pass?: boolean) => pass === false ? 0 : pass === true ? 1 : 2;
  const measures = a.goals.map((g, i) => {
    const owner = a.scopes.get(g.scope)!;
    const index = counts.get(g.scope) ?? 0;
    counts.set(g.scope, index + 1);
    const r = report?.readings[i];
    const prior = reference?.readings.find((v) => v.variable === g.variable && v.name === g.name && v.reading === g.reading &&
      g.from === v.from && g.until === v.until);
    return { i, g, owner, r, prior, index };
  }).filter(({ g, r }) => (!misses || r?.pass === false) &&
    (g.name + " " + g.variable + " " + g.scope).toLowerCase().includes(filter.toLowerCase())).sort((x, y) => priority(x.r?.pass) - priority(y.r?.pass));
  const summary = report ? report.passed + " of " + report.tested + " targets met" + (report.negatives.length ? " · " + report.negatives.length + " negative stocks" : "") : "No simulation results";
  const add = () => {
    if (![...a.variables.values()].some((x) => x.part.kind !== "cloud" && within(x.path, scope.path))) return notify("Add a variable to this system first.", true);
    panel.choose({ scope: scope.path, index: -1 });
  };
  function see(r: Reading) {
    plot(r.variable);
    if (r.at !== undefined && report) seek(Math.round((r.at - a.book.time.start) / report.run.dt));
    else seek(Infinity);
    change("Behavior");
  }
  return <div className="st-scroll">
    <CheckTabs />
    <Head title={summary} detail={a.root.name + " · " + a.scopes.size + " systems" + (report?.demands.some((d) => !d.fits || d.declared < d.shares.length) ? " · Check resource limits" : "")}>
      <Action onClick={add}><Add />Measurement</Action>
      <Action primary onClick={() => change("Experiment")}>Run experiment</Action>
    </Head>
    <div className="st-two" data-editing={!!panel.value}><div>
      <div className="st-block">
        <div className="st-strip"><Filter label="Find a measurement" value={filter} change={query} />
          <SurfaceButton aria-pressed={misses} onClick={() => show(!misses)}>{misses ? "All measurements" : "Misses only"}</SurfaceButton></div>
        {!!timing?.length && <>
          <h3>Timing contracts · {exercise || "No scenario"}</h3>
          {timing.map((r)=><div key={r.path} className="st-result" data-issue={r.status!=="pass"}>
            <div>{a.timing?.find((p)=>p.path===r.path)?.contract.name}<small>{r.path} · {r.status}
              {r.counts.length ? " · "+r.activated+" activations" : ""}</small></div>
            <Action aria-label={"Inspect "+r.path} onClick={()=>{ focusTiming(r.path); change("Timing"); }}>Inspect<ChevronRight/></Action>
          </div>)}
          <h3>Measurements</h3>
        </>}
        {!measures.length && <p>{a.goals.length ? "No matching measurements." : "Add a limit or a reading to track behavior."}</p>}
        {measures.map(({ i, g, owner, r, prior, index }) => <div className="st-result st-measure" key={i} data-issue={r?.pass === false}>
          <div><SurfaceButton surface="studioTraceGoal" aria-label={"Sensitivity of " + g.name + " in " + owner.name}
            title="Trace this measurement on the base system" onClick={() => { focusSensitivity(i); change("Sensitivity"); }}>
            <strong>{g.name}</strong><ChevronRight /></SurfaceButton><small>{owner.name} · {readings[g.reading]}{g.from !== undefined || g.until !== undefined ? " · " + (g.from ?? a.book.time.start) + "–" + (g.until ?? a.book.time.stop) : ""}</small></div>
          <Spark values={report?.run.series[g.variable]} index={i} />
          <span>{reading(r?.value, r?.unit)}<small>{range(g, r?.unit ?? unitOf(a, g.variable))}</small>
            {prior && <small>Was {reading(prior.value, prior.unit)}</small>}</span>
          <span><Status value={r?.pass} /></span>
          <div className="st-actions"><Action disabled={!r} onClick={() => r && see(r)}>Plot</Action>
            <Action aria-label={"Edit " + g.name + " in " + owner.name} onClick={() => panel.choose({ scope: g.scope, index })}>Edit</Action></div>
        </div>)}
      </div>
      {!!report?.negatives.length && <div className="st-block"><h3>Below zero</h3>
        {report.negatives.map((n) => <div className="st-result" key={n.path}>
          <div><strong>{describe(a, n.path)}</strong><small>{n.path}</small></div>
          <span>{reading(n.value, unitOf(a, n.path))} at {reading(n.time, a.book.time.unit)}</span>
          <Action onClick={() => { seek(Math.round((n.time - a.book.time.start) / a.book.time.dt)); select(n.path); }}>Inspect</Action>
        </div>)}</div>}
    </div>
    <div className="st-block st-list" data-edit-focus>
      {panel.value ? <GoalEditor key={panel.value.scope + "/" + panel.value.index} edit={panel.value} done={() => panel.choose()} /> : <>
        <div className="st-strip"><h3>Capacity</h3><SurfaceButton onClick={() => change("Capacity")}>Manage <ChevronRight /></SurfaceButton></div>
        {!a.book.pools?.length && <p>Set shared limits for resources such as review slots, staff or power.</p>}
        {report?.demands.map((d) => <div className="st-result" key={d.id}><div>{d.name}
          <small>{d.peak} / {d.limit} {d.unit} · {d.declared} of {d.shares.length} declared</small></div>
          <Status value={d.fits && d.declared === d.shares.length} /></div>)}
        <h3>Measurement scope</h3><p>Adding a measurement here changes {scope.name}. The list covers the entire system. An observed value has no target.</p>
        {a.network && <><h3>State machines</h3><p>Check {a.network.rules.length} event rules independently of the simulation.</p><Action onClick={() => change("States")}>Check states</Action></>}
        <Action onClick={() => change("Behavior")}>Explore behavior</Action>
        <Action onClick={() => change("Evidence")}>Export for MLflow</Action>
      </>}
    </div></div>
  </div>;
}
