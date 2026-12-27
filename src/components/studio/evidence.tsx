"use client";

import { useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { requested } from "@/domain/studio/study";
import type { Recheck } from "@/domain/studio/ledger";
import { Action, canEdit, CloudLink } from "@/components/cloud/ui";
import { useAction, useCloud } from "@/components/cloud/data";
import { useShell } from "@/components/shell/preferences";
import { callApi } from "@/components/runs/run-format";
import type { StudyRecord } from "@/domain/studio/release";
import { evidence, legend, optOut } from "@/domain/studio/evidence";
import { CheckTabs } from "./checks";
import { Head, saveFile } from "./controls";
import { message, useStudio } from "./context";

export function Evidence() {
  const { a, report, study, session, record, remember, change, notify, saved, dirty, save } = useStudio();
  const { guest, params, go } = useCloud();
  const review = useAction();
  const { role,workspaceId } = useShell();
  const {mutate}=useSWRConfig();
  const [check,show]=useState<Recheck>();
  const current=useRef(false);
  useEffect(()=>{ current.current=true; return ()=>{ current.current=false; }; },[]);
  const [busy, wait] = useState(false);
  const names = legend(a);
  async function post<T>(body:Record<string,unknown>) {
    const response = await callApi<T>("/api/studio", { method: "POST", body });
    if (!response.ok) throw new Error(response.message);
    return response.data;
  }
  async function archive() {
    if (!saved || dirty || !study || busy) return;
    wait(true);
    try {
      const receipt=guest ? await session?.archive(saved,requested(study)) : await post<StudyRecord>({release:saved,spec:requested(study)});
      if(!receipt) throw new Error("This workspace is unavailable.");
      void mutate(guest?"guest:/api/cloud":"/api/cloud");
      if(!guest) void mutate(["/api/studio?history",workspaceId]);
      if(current.current) {
        remember(receipt.study,receipt);
        notify(guest?"Experiment saved in this tab.":"Experiment saved to the workspace library.");
      }
    } catch (error) { notify(message(error), true); }
    finally { wait(false); }
  }
  async function commission() {
    if (!record || dirty || busy || review.busy) return;
    const draft = await review.submit("commission", { experiment:record.id });
    if (draft && current.current) go("/systems?version=" + draft.id);
  }
  async function compare() {
    if(!record || busy) return;
    wait(true);
    try {
      const result=guest ? await session?.check(record.id) : await post<Recheck>({recheck:record.id});
      if(!result) throw new Error("This workspace is unavailable.");
      show(result);
    } catch(error) { show(undefined); notify(message(error),true); }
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
      {study ? <Action primary disabled={busy || !report} onClick={() => take(true)}>Study · {study.resilience?.simulations??study.trials.length} runs</Action> :
        <Action onClick={() => change("Experiment")}>New experiment</Action>}
    </Head>
    <div className="st-two">
      <div>
        {study && <div className="st-block st-list">
          <h3>{guest ? "Evidence in this tab" : "Workspace evidence"}</h3>
          {record ? <>
            <p>{record.engine} · {record.challenge?.simulations??record.trials} runs · {record.selected ? "Candidate "+record.selected : "Baseline"} · {record.confirmed ? "Confirmed" : "Unconfirmed"}</p>
            <div className="st-actions">
              <Action primary disabled={busy || !!review.busy} onClick={compare}>Recheck results</Action>
              <CloudLink className="ref" href={"/map?focus="+encodeURIComponent("experiment:"+record.id)}>View evidence in graph</CloudLink>
            </div>
            {check && check.id===record.id && (check.status==="matched" ?
              <p role="status">Matched {check.cases} cases and the recorded selection. The original acceptance criteria still apply.</p> :
              <p role="alert">{check.status==="unsupported"?"This solver version is unavailable.":"Results differ in "+check.issues.join(", ")+"."}
              {check.first!==undefined && " First difference at case "+(check.first+1)+"."}</p>)}
            <CloudLink className="ref" href={"/studio?study=" + record.id} onClick={e=>{ if(params.get("study")===record.id && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); change(record.study.schedules ? "Schedules" : record.study.resilience ? "Resilience" : record.study.fit ? "Calibration" : record.study.search ? "Architecture" : "Experiment"); } }}>Open the recorded experiment</CloudLink>
            {(guest || canEdit(role)) && !dirty && <>
              <h3>Independent review</h3>
              <p>Replay the recorded cases and draft parallel checks for a team. A person reviews the findings. Nothing starts automatically.</p>
              <Action onClick={commission} disabled={busy || !!review.busy}>{review.busy ? "Checking evidence…" : "Create review system"}</Action>
              {review.error && <p role="alert">{review.error}</p>}
            </>}
          </> : <>
            <p>{guest ? "Save this version and repeat the experiment in this tab. Download evidence before reloading." :
              "Save this version and have the server repeat the experiment. The library keeps the conditions and results together."}</p>
            {(guest || canEdit(role)) && (saved && !dirty ? <Action primary onClick={archive} disabled={busy}>Record experiment</Action> :
              <Action onClick={() => save("")}>Save system first</Action>)}
          </>}
        </div>}
        <div className="st-block st-list"><h3>Included in the export</h3>
          <p>Method, step size, seed, version fingerprints, structure, numeric conditions, readings, limits and test results. {optOut}</p>
          {study?.resilience && <>
            <p>{study.trials.length} case runs and {study.resilience.simulations-study.trials.length} search simulations. Includes stock offsets, output scales, fixed targets and signed challenge summaries.</p>
            <Action onClick={()=>change("Resilience")}>Inspect resilience</Action>
          </>}
          {study?.spec.calibration && <p>The study includes observed timestamps, readings, tolerances and predictions. Keep sensor records private. The current simulation download excludes calibration data.</p>}
          {study?.schedules && <p>Includes numeric streams, case order, controller timing, event outcomes and simulation limits. Conditional trigger expressions stay in the model.</p>}
          {study?.spec.exercise && <p>The study includes numeric event outcomes, times, missed expectations and rule counts for {study.spec.exercise}.</p>}
          <h3>Local import</h3>
          <p>With the Fabric1 MLflow connector installed, run this from the repository. The default destination is a local SQLite database.</p>
          <code className="st-code">python connectors/mlflow/import_evidence.py fabric1-evidence.json --traces</code>
          <p>Each case is a run under its candidate. Traces reconstruct the hierarchy. Span duration is import time.</p>
        </div>
        <div className="st-block"><h3>Measurement index</h3>
          {names.criteria.map((text, i) => <div key={i} className="st-result"><code>m{i}</code><div>{text}</div></div>)}
          {study?.resilience && <>
            <div className="st-result"><code>m{names.criteria.length}</code><div>Peak deviation</div></div>
            <div className="st-result"><code>m{names.criteria.length+1}</code><div>Deviation after deadline</div></div>
          </>}
          {!study?.resilience && !names.criteria.length && <p>No measurements in this revision.</p>}
        </div>
      </div>
      <div className="st-block st-list"><h3>Private index</h3>
        <p>Match codes to paths in this revision. The separate index contains names.</p>
        <Action onClick={() => saveFile("fabric1-private-index.json", JSON.stringify(names, null, 2))}>Download index</Action>
        {names.timing && <details><summary>Timing · {names.timing.length}</summary>
          <dl className="st-proof">{names.timing.map((text,j)=><div key={j}><dt>{j}</dt><dd>{text}</dd></div>)}</dl></details>}
        {names.scenarios?.map(({scenario,commands},i) => <details key={scenario}><summary>Scenario {i} · {scenario}</summary>
          <dl className="st-proof">{commands.map((text,j)=><div key={j}><dt>{j}</dt><dd>{text}</dd></div>)}</dl></details>)}
        {(["systems", "variables", "pools", "links", "signals"] as const).map((label, i) => <details key={label}>
          <summary>{["Systems", "Parameters", "Resources", "Links", "Signals"][i]} · {names[label].length}</summary>
          <dl className="st-proof">{names[label].map((item, j) => <div key={j}><dt>{["s", "p", "reserve", "link", "signal"][i]}{j}</dt><dd>{item || "Root"}</dd></div>)}</dl>
        </details>)}
      </div>
    </div>
  </div>;
}
