"use client";

import { useState } from "react";
import { Action, canEdit, CloudLink } from "@/components/cloud/ui";
import { useCloud } from "@/components/cloud/data";
import { useShell } from "@/components/shell/preferences";
import { callApi } from "@/components/runs/run-format";
import type { StudyRecord } from "@/domain/studio/release";
import { evidence, legend, optOut } from "@/domain/studio/evidence";
import { CheckTabs } from "./checks";
import { Head, saveFile } from "./controls";
import { message, useStudio } from "./context";

export function Evidence() {
  const { a, report, study, change, notify, saved, dirty, save } = useStudio();
  const { guest } = useCloud();
  const { role } = useShell();
  const [record, set] = useState<StudyRecord>();
  const [busy, wait] = useState(false);
  const names = legend(a);
  async function archive() {
    if (!saved || dirty || !study || guest) return;
    wait(true);
    try {
      const response = await callApi<StudyRecord>("/api/studio", { method: "POST", body: { release: saved, spec: study.spec } });
      if (!response.ok) throw new Error(response.message);
      set(response.data);
      notify("Recorded an independent replay in the workspace library.");
    } catch (error) { notify(message(error), true); }
    finally { wait(false); }
  }
  async function take(complete: boolean) {
    if (!report) return;
    wait(true);
    try {
      const packet = await evidence(a, report, complete ? study : undefined);
      saveFile("fabric1-evidence.json", JSON.stringify(packet));
      notify("Downloaded numeric evidence. Keep the index private.");
    } catch (e) { notify(message(e), true); }
    finally { wait(false); }
  }
  return <div className="st-scroll">
    <CheckTabs />
    <Head title="Evidence" detail="Download a numeric record for MLflow. Nothing is sent to a tracker from this page.">
      <Action onClick={() => take(false)} disabled={busy || !report}>{a.book.scenarios?.length ? "Without events" : "Current simulation"}</Action>
      {study ? <Action primary disabled={busy || !report} onClick={() => take(true)}>Study · {study.trials.length} runs</Action> :
        <Action onClick={() => change("Experiment")}>New experiment</Action>}
    </Head>
    <div className="st-two">
      <div>
        {!guest && study && <div className="st-block st-list">
          <h3>Workspace evidence</h3>
          {record ? <>
            <p>{record.engine} · {record.trials} runs · Candidate {record.selected} · {record.confirmed ? "Confirmed" : "Unconfirmed"}</p>
            <CloudLink href={"/studio?study=" + record.id}>Open the recorded experiment</CloudLink>
          </> : <>
            <p>Save this version and have the server repeat the experiment. The library keeps the conditions and results together.</p>
            {canEdit(role) && (saved && !dirty ? <Action primary onClick={archive} disabled={busy}>Record experiment</Action> :
              <Action onClick={() => save("")}>Save system first</Action>)}
          </>}
        </div>}
        <div className="st-block st-list"><h3>Included in the export</h3>
          <p>Method, step size, seed, version fingerprints, structure, numeric conditions, readings, limits and test results. {optOut}</p>
          {study?.spec.exercise && <p>The study includes numeric event outcomes, times, missed expectations and rule counts for {study.spec.exercise}.</p>}
          <h3>Local import</h3>
          <p>With the Fabric1 MLflow connector installed, run this from the repository. The default destination is a local SQLite database.</p>
          <code className="st-code">python connectors/mlflow/import_evidence.py fabric1-evidence.json --traces</code>
          <p>Each case is a run under its candidate. Traces reconstruct the hierarchy. Span duration is import time.</p>
        </div>
        <div className="st-block"><h3>Measurement index</h3>
          {names.criteria.map((text, i) => <div key={i} className="st-result"><code>m{i}</code><div>{text}</div></div>)}
          {!names.criteria.length && <p>No measurements in this revision.</p>}
        </div>
      </div>
      <div className="st-block st-list"><h3>Private index</h3>
        <p>Match codes to paths in this revision. The separate index contains names.</p>
        <Action onClick={() => saveFile("fabric1-private-index.json", JSON.stringify(names, null, 2))}>Download index</Action>
        {names.scenarios?.map(({scenario,commands},i) => <details key={scenario}><summary>Scenario {i} · {scenario}</summary>
          <dl className="st-proof">{commands.map((text,j)=><div key={j}><dt>{j}</dt><dd>{text}</dd></div>)}</dl></details>)}
        {(["systems", "variables", "pools", "links"] as const).map((label, i) => <details key={label}>
          <summary>{["Systems", "Parameters", "Resources", "Links"][i]} · {names[label].length}</summary>
          <dl className="st-proof">{names[label].map((item, j) => <div key={j}><dt>{["s", "p", "reserve", "link"][i]}{j}</dt><dd>{item || "Root"}</dd></div>)}</dl>
        </details>)}
      </div>
    </div>
  </div>;
}
