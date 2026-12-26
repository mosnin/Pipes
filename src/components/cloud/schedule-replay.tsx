"use client";

import { useState } from "react";
import { Select } from "@/components/ui/select";
import type { Learning } from "@/domain/cloud/learning";
import type { Overview } from "@/domain/cloud/overview";
import type { Version } from "@/domain/cloud/records";
import { useAction, useCloud, useRecord } from "./data";
import { Action, canEdit, CloudLink, duration, Facts, Jump, Loading, Measures, Notice, percent, Quiet, Section, short, State, time } from "./ui";

const path = (id: string) => "/evaluations?view=schedule&version=" + id;
type Study = NonNullable<Learning["test"]>;

export function ReplaySource({ version }: { version: Version }) {
  if (!version.replay) return null;
  return <div className="cloud-bar">
    <span>Priorities from {version.replay.rule === "median" ? "median" : "90th percentile"} task times <code>{version.replay.snapshot.slice(0, 8)}</code></span>
    <CloudLink className="ref" href={path(version.replay.source)}>Replay source version</CloudLink>
  </div>;
}

function TraceChart({ study, version }: { study: Study; version: Version }) {
  const titles = new Map(version.plan.tasks.map((t) => [t.id, t.title]));
  const rows = study.weights;
  const end = Math.max(...rows.map((t) => Math.max(t.beforeStart, t.afterStart) + t.priorityMs));
  const bar = (at: number, width: number) => ({ marginLeft: at * 100 / end + "%", width: width * 100 / end + "%" });
  return <Section title="Task order" actions={<small>{version.plan.policy.parallelism} worker slots</small>}>
    <div className="cloud-table"><table className="schedule-chart">
      <thead><tr><th>Task</th><th>Current / proposed</th><th>Start time</th><th>Weight</th></tr></thead>
      <tbody>{rows.map((t) => <tr key={t.id}>
        <td>{titles.get(t.id)}
          <small className="schedule-small">Start {duration(t.beforeStart)} → {duration(t.afterStart)}</small>
          <small className="schedule-small">Weight {duration(t.priorMs)} → {duration(t.priorityMs)}</small>
        </td>
        <td><div className="schedule-bars" aria-hidden="true">
          <i style={bar(t.beforeStart, t.priorityMs)} /><i style={bar(t.afterStart, t.priorityMs)} />
        </div></td>
        <td>{duration(t.beforeStart)} → {duration(t.afterStart)}</td>
        <td>{duration(t.priorMs)} → {duration(t.priorityMs)}</td>
      </tr>)}</tbody></table></div>
    <Quiet>The upper bar shows the current order. The lower bar uses the proposed order. Both use the same {study.rule === "median" ? "median" : "90th percentile"} task durations from the earlier projects.</Quiet>
  </Section>;
}

function Compare({ study }: { study: Study }) {
  const { fit, holdout } = study;
  const display = (x: number) => (x < 0 ? "−" : "") + duration(Math.abs(x));
  return <Section title="Replay results">
    <div className="cloud-table"><table className="schedule-comparison"><thead><tr><th>Projects</th><th>Mean time</th><th>P95 time</th><th>Faster</th><th>Slower</th></tr></thead>
      <tbody>{[fit, holdout].map((row, i) => <tr key={i}>
        <td><span>{i === 0 ? "Earlier" : "Held back"} ({row.n})</span>
          <small className="schedule-small">{row.faster} faster · {row.slower} slower</small>
        </td>
        <td>{duration(row.beforeMs)} → {duration(row.afterMs)}
          <small className="schedule-small">P95 {duration(row.beforeP95Ms)} → {duration(row.afterP95Ms)}</small>
        </td>
        <td>{duration(row.beforeP95Ms)} → {duration(row.afterP95Ms)}</td>
        <td>{row.faster}</td><td>{row.slower}</td>
      </tr>)}</tbody></table></div>
    <Quiet>Mean time saved on the newer projects was {display(holdout.savedMs.estimate)}.
      {" "}The 95% bootstrap interval spans {display(holdout.savedMs.lower)} to {display(holdout.savedMs.upper)}.
      {" "}Related projects or repeated checks can make this estimate too optimistic.</Quiet>
  </Section>;
}

function Details({ id, edit }: { id: string; edit: boolean }) {
  const { guest, go } = useCloud();
  const version = useRecord("version", id);
  const query = useRecord("learning", id);
  const { busy, error, submit } = useAction();
  const result = query.data;
  if (!version.data || !result) return <Loading error={query.error ?? version.error} retry={query.data ? version.mutate : query.mutate} />;
  const { test, origin } = result;
  const apply = async () => {
    if (!origin) return;
    const next = await submit("reprioritize", { version: id, snapshot: origin.snapshot });
    if (next) go("/evaluations?report=" + next.evaluation.id);
    else void query.mutate();
  };
  return <>
    <div className="cloud-bar">
      <div className="cloud-actions"><CloudLink className="ref" href={"/systems?version=" + id}>{version.data.plan.name}</CloudLink>
        <State value={result.state} label={result.state === "candidate" ? "Ready to test" : result.state === "keep" ? "Keep schedule" : result.state === "insufficient" ? "More data needed" : "On hold"} /></div>
      <a className="cloud-action" href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(result, null, 2))}
        download={"schedule-" + short(id) + ".json"}>Export JSON</a>
    </div>
    {test && <Measures values={[
      ["Usable projects", result.usable + " / " + result.projects, guest ? "Simulated cases" : "Latest closed projects"],
      ["Current mean", duration(test.holdout.beforeMs), test.holdout.n + " held back"],
      ["Proposed mean", duration(test.holdout.afterMs), "Same task timings"],
      ["Time saved", percent(test.holdout.reduction), "Estimated by replay"]
    ]} />}
    <div className="cloud-split">
      <div>
        <div className="cloud-bar">
          <div className="max-w-prose">{result.reason}</div>
          {origin && edit && <Action disabled={!!busy} primary onClick={apply}>{busy ? "Testing…" : "Draft and evaluate"}</Action>}
        </div>
        <Notice>{error}</Notice>
        {test && <><TraceChart study={test} version={version.data} /><Compare study={test} /></>}
        {!test && <Quiet>Run a published system with parallel read-only tasks. Fabric1 compares two schedules after at least 18 projects qualify. At least 80% of closed projects must qualify.</Quiet>}
      </div>
      <aside className="cloud-panel">
        <h2>{guest ? "Sample evidence" : "Evidence"}</h2>
        <Facts values={[[ "Closed", (result.more ? "Latest " : "") + result.projects ], [ "Usable", result.usable ],
          [ "Independent accepts", result.independent ], [ "Held back since", test ? time(test.splitAt) : "—" ]]} />
        <Jump href={"/systems?version=" + id + "&outcomes=1"}>View outcomes</Jump>
        <h2>What changes</h2>
        <p>Only task priorities change. The draft keeps every dependency, role, budget, deadline and simulation assumption. A person reviews the release.</p>
        <h2>Replay limits</h2>
        <p>Replay assumes available workers can handle any ready task. It excludes retries, incomplete timings and rejected outcomes. It cannot predict wait times, answer quality or savings in production.</p>
      </aside>
    </div>
  </>;
}

export function ScheduleReplay({ data, selected }: { data: Overview; selected: string }) {
  const { go, exampleReplay, sampleReplay } = useCloud();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const versions = data.versions.filter((v) => v.state === "published" || v.id === selected);
  const id = selected || versions.find((v) => v.testable && v.count > v.policy.parallelism)?.id || versions[0]?.id;
  async function run() {
    if (!exampleReplay) return;
    setBusy(true);
    try { go(path(await exampleReplay())); }
    catch { setError("The example could not start. Reload this tab and try again."); }
    finally { setBusy(false); }
  }
  return <>
    <div className="cloud-bar">
      <div className="cloud-field">{!!versions.length && <Select size="sm" aria-label="Version to replay" value={id}
        options={versions.map((v) => ({ value: v.id, label: v.name + " / " + short(v.id) }))} onValueChange={(value) => go(path(value))} />}</div>
      {sampleReplay && id === sampleReplay ? <small>24 simulated projects</small> : exampleReplay && <Action disabled={busy} onClick={run}>{busy ? "Running…" : sampleReplay ? "Open sample replay" : "Try 24 sample projects"}</Action>}
    </div>
    <Notice>{error}</Notice>
    {id ? <Details key={id} id={id} edit={canEdit(data.workspace.role)} /> :
      <Quiet>Choose a published system to compare its current task priorities with a schedule learned from completed projects.</Quiet>}
  </>;
}
