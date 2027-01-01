"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { useHydrated } from "@/lib/hydrated";
import { useCloud } from "@/components/cloud/data";
import { Action, CloudLink, CloudTitle, cost, duration, Facts, InputGroup, Jump, Loading, Measures, Notice, percent,
  Quiet, Refresh, Section, short, State, time } from "@/components/cloud/ui";
import { callApi } from "@/components/runs/run-format";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Loop, LoopMeasure, LoopVersion } from "@/domain/loops/types";
import type { loopResults } from "@/domain/loops/measure";
import type { ReplaySummary } from "@/domain/observed/service";
import { Rehearsal } from "./rehearse";
import { useVersionFields } from "./version-fields";

type Results = ReturnType<typeof loopResults>;
type Props = { loop: Loop; versions: LoopVersion[]; canManage: boolean; edit: boolean; operate: boolean; skills: { name: string }[] };
type Change = { loop?: Loop; version?: LoopVersion; created?: boolean; runId?: string };
const operation = (value: string) => value.replaceAll("_", " ");

function metricValue(measure: LoopMeasure, n?: number | null) {
  if (n == null) return "—";
  if (measure.source.path === "$.metrics.completionRate") return percent(n);
  if (measure.source.path.endsWith("Micros")) return cost(n);
  if (measure.source.path.endsWith("Ms")) return duration(n);
  return n + (measure.unit ? " " + measure.unit : "");
}

function Observations({ data, version, refresh }: { data: Results; version: LoopVersion; refresh: () => void }) {
  const { metrics: m, reliability } = data;
  return <>
    <Measures values={[[ "Settled runs", m.completed + m.failed, m.completed + " completed / " + m.failed + " failed" ],
      ["Completion rate", reliability ? percent(reliability.estimate) : "—", reliability ? percent(reliability.lower) + " – " + percent(reliability.upper) : "No settled runs"],
      [ "P95 time", m.p95Ms === null ? "—" : duration(m.p95Ms) ], [ "Cost per completion", m.costPerCompletionMicros === null ? "—" : cost(m.costPerCompletionMicros) ]]} />
    <Section title="Measures" actions={<Refresh run={refresh} />}>
      {version.content.measures.length ? <div className="cloud-table"><table>
        <thead><tr><th>Measure</th><th>Observed</th><th>Target or prior</th><th>Window</th><th>Status</th></tr></thead>
        <tbody>{version.content.measures.map((measure, i) => {
          const row = data.observations[i];
          return <tr key={measure.id}><td>{measure.label}<small className="summary">{measure.source.tool} / {measure.source.path}</small></td>
            <td>{metricValue(measure, row && "observed" in row ? row.observed : null)}</td><td>{operation(measure.direction)} {metricValue(measure, row && "benchmark" in row ? row.benchmark : measure.target)}</td>
            <td>{measure.horizon === "P7D" ? "7 days" : measure.horizon}</td><td><State value={row?.state ?? "pending"} /></td></tr>;
        })}</tbody>
      </table></div> : <Quiet>This version has no targets. Propose a target to track a change.</Quiet>}
      {data.observations.some((o) => o.state === "external") && <Quiet>External measures need evidence from their source. This view never calls arbitrary tools.</Quiet>}
      {data.more && <Quiet>The 150 most recently updated runs are shown. Target checks are partial.</Quiet>}
    </Section>
    <Section title="Runs on this version" actions={<small>{m.open} in progress / {m.canceled} canceled</small>}>
      {data.runs.length ? <div className="cloud-table"><table>
        <thead><tr><th>Run</th><th>Trigger</th><th>State</th><th>Steps</th><th>Cost</th><th>Started</th></tr></thead>
        <tbody>{data.runs.map((run) => <tr key={run.id}><td><CloudLink className="ref" href={"/runs/" + run.id}>{short(run.id)}</CloudLink></td>
          <td>{run.trigger}</td><td><State value={run.status} /></td><td>{run.steps}</td><td>{cost(run.costMicros)}</td><td>{time(run.startedAt)}</td></tr>)}</tbody>
      </table></div> : <Quiet>No runs on this version yet.</Quiet>}
      <Quiet>Completion and cost use completed and failed runs. Rate ranges are 95% Wilson intervals. Targets use the selected window of run start times.</Quiet>
    </Section>
  </>;
}

function Proposal({ selected, skills, busy, save, close }: {
  selected: LoopVersion; skills: Props["skills"]; busy: boolean; save: (value: object) => Promise<void>; close: () => void;
}) {
  const { fields, read } = useVersionFields(skills, selected.content);
  const [refreshPin, setPin] = useState(false);
  const [error, setError] = useState("");
  return <>
    <h2>Propose a version</h2>
    <small>Based on version {selected.seq}. The objective stays fixed until you create a new loop.</small>
    <InputGroup label="Workflow snapshot"><Select size="sm" aria-label="Workflow snapshot" value={refreshPin ? "latest" : "pinned"}
      options={[{ value: "pinned", label: "Keep " + short(selected.content.workflow.versionId) }, { value: "latest", label: "Pin current workflow" }]}
      onValueChange={(value) => setPin(value === "latest")} /></InputGroup>
    {fields}
    <Notice>{error}</Notice>
    <div className="cloud-actions">
      <Action primary disabled={busy} onClick={() => {
        try {
          const version = read(selected.content.objective);
          setError("");
          void save({ action: "propose", version: { ...version, ...(!refreshPin ? { workflow: selected.content.workflow } : {}) } });
        } catch (e) { setError(e instanceof SyntaxError ? "Check the JSON in measures and limits." : e instanceof Error ? e.message : "Check the version."); }
      }}>Save proposal</Action>
      <Action onClick={close}>Cancel</Action>
    </div>
  </>;
}

export function LoopView(props: Props) {
  const { go, actor } = useCloud();
  const ready = useHydrated();
  const panel = useRef<HTMLDivElement>(null);
  const base = "/api/loops/" + encodeURIComponent(props.loop.id);
  const live = useSWR<{ loop: Loop; versions: LoopVersion[] }>(base, { fallbackData: props });
  const { loop, versions } = live.data ?? props;
  const [focus, focusOn] = useState("");
  const [proposing, propose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retiring, archive] = useState(false);
  const [input, setInput] = useState("");
  const startKey = useRef<string | undefined>(undefined);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [sample, setSample] = useState("20");
  const [policy, setPolicy] = useState("");
  const [checked, setChecked] = useState<{ revision: number; replay: ReplaySummary }>();
  const [consent, setConsent] = useState(false);
  const selected = versions.find((v) => v.id === (focus || loop.activeVersionId)) ?? versions.at(-1)!;
  const details = useSWR<Results>(base + "?measure=1&version=" + encodeURIComponent(selected.id), { shouldRetryOnError: false });
  const current = loop.activeVersionId === selected.id && loop.state === "active";
  const schedules = selected.content.triggers.filter((t) => t.type === "schedule");
  const open = loop.state !== "archived";

  const prior = loop.activationId && !current && open ? versions.find((v) => v.id === loop.activeVersionId && v.id !== selected.id) : undefined;
  const canPair = prior && props.edit;
  const mode = policy || (canPair ? "paired" : "manual");
  const proof = prior && checked?.revision === loop.rev && checked.replay.practice?.activationId === loop.activationId &&
    checked.replay.candidate.loopVersionId === selected.id && checked.replay.baseline.loopVersionId === prior.id ? checked.replay : undefined;
  async function rehearse() {
    if (busy || !canPair) return;
    setBusy(true); setPolicy("paired"); setError(""); setNote(""); setChecked(undefined);
    try {
      const result = await callApi<{ replay: ReplaySummary }>(`/api/systems/${loop.systemId}/replays`,
        { method: "POST", body: { scope: "activation", loopVersionId: selected.id } });
      if (!result.ok) return setError(result.message);
      setChecked({ revision: loop.rev, replay: result.data.replay });
    } catch { setError("The paired review could not finish. Check the connection and try again."); }
    finally { setBusy(false); }
  }

  function choose(id: string) {
    setSample("20"); focusOn(id); propose(false); archive(false); setNote(""); setError(""); setPolicy(""); setChecked(undefined);
    setInput(""); startKey.current = undefined; setConsent(false);
    if (panel.current && panel.current.getBoundingClientRect().top < 0) panel.current.scrollIntoView({ block: "start" });
  }
  async function act(body: object) {
    if (busy) return;
    setBusy(true); setError(""); setNote("");
    if ("action" in body && body.action === "activate" && mode === "paired") setChecked(undefined);
    try {
      const result = await callApi<Change>(base, { method: "POST", body });
      if (!result.ok) return setError(result.message);
      if (result.data.runId) return go("/runs/" + result.data.runId);
      const version = result.data.version;
      if (result.data.loop) await live.mutate();
      if (version) {
        choose(version.id);
        setNote(result.data.created ? "Proposal saved. The active version is unchanged." : "Identical content already exists. Showing that version.");
      } else {
        archive(false); setConsent(false); setPolicy(""); setChecked(undefined);
      }
    } catch { setError("Refresh to check the current state before retrying."); }
    finally { setBusy(false); }
  }

  return <>
    <CloudTitle title={loop.name} subline={<><State value={loop.state} /> / {loop.objective}</>}>
      <Jump href="/agents?tab=loops">All loops</Jump>
      <Jump href={"/systems/" + loop.systemId}>Workflow</Jump>
      {loop.activationId && <Jump href={"/loops/" + loop.id + "?activation=" + loop.activationId}>Activation review</Jump>}
      {props.canManage && loop.state === "active" && <Action disabled={busy} onClick={() => act({ action: "pause" })}>Pause</Action>}
    </CloudTitle>
    <div className="cloud-bar"><div className="cloud-actions">
      <Select aria-label="Version" size="sm" disabled={!ready || busy} value={selected.id} onValueChange={choose}
        options={[...versions].reverse().map((v) => ({ value: v.id, label: "Version " + v.seq + (v.id === loop.activeVersionId ? " / " + loop.state : "") }))} />
      <small>Proposed {time(selected.proposedAt)} by {actor === selected.proposedBy.id ? "you" : short(selected.proposedBy.id)}</small>
    </div>{props.edit && open && <Action disabled={busy || proposing} onClick={() => propose(true)}>Propose version</Action>}</div>
    {(note || error || live.error) && <div className="cloud-bar"><Notice role="status">{note}</Notice><Notice>{error || (live.error ? "Live version data is unavailable." : "")}</Notice></div>}
    <div className="cloud-split loop-editor">
      <div>
        <Section title="Version history">
          <div className="cloud-table max-h-60"><table><thead><tr><th>Version</th><th>Workflow pin</th><th>Autonomy</th><th>Proposed</th></tr></thead>
            <tbody>{[...versions].reverse().map((v) => <tr key={v.id}>
              <td><Action className="ref" disabled={!ready || busy} aria-pressed={v.id === selected.id} onClick={() => choose(v.id)}>Version {v.seq}</Action>
                {v.id === loop.activeVersionId && <small> / {loop.state}</small>}</td>
              <td><code>{short(v.content.workflow.versionId)}</code></td><td>{operation(v.content.autonomy)}</td><td>{time(v.proposedAt)}</td>
            </tr>)}</tbody></table></div>
        </Section>
        {details.data ? <Observations data={details.data} version={selected} refresh={() => void details.mutate()} /> : <Loading error={details.error} retry={details.mutate} />}
      </div>
      <div className="cloud-panel" ref={panel}>
        {proposing ? <Proposal key={selected.id} selected={selected} skills={props.skills} busy={busy} save={act} close={() => propose(false)} /> : <>
          <h2>Version {selected.seq}</h2>
          <Facts values={[[ "Workflow pin", short(selected.content.workflow.versionId) ], [ "Autonomy", operation(selected.content.autonomy) ],
            [ "Skills", selected.content.skills.join(", ") || "None" ], [ "Schedule", current && loop.scheduleBlocked ? "Access changed" : current && loop.schedulesEnabled ? "Enabled" : "Off" ]]} />
          {current && loop.scheduleBlocked && <>
            <Notice>Scheduled starts are on hold. An administrator must review the trigger and authorize it again.</Notice>
            {props.canManage && <Action disabled={busy} onClick={() => act({ action: "activate", versionId: selected.id, schedules: true, expectedRev: loop.rev })}>Authorize schedule</Action>}
          </>}
          {schedules.map((t, i) => <small key={i}>{t.cron} / {t.tz}</small>)}
          {selected.content.rails && <details><summary className="cursor-pointer">Additional limits</summary>
            <pre className="whitespace-pre-wrap break-all">{JSON.stringify(selected.content.rails, null, 2)}</pre></details>}
          <Jump href={"/systems/" + loop.systemId + "/observed"}>Replay evidence</Jump>
          {prior && <Rehearsal previous={prior} selected={selected} review={proof} busy={busy} run={canPair ? rehearse : undefined} />}
          {current && props.operate && <>
            <InputGroup label="Run input"><Textarea density="compact" maxLength={16384} rows={4} value={input}
              onChange={(e) => { setInput(e.target.value); startKey.current = undefined; }} placeholder="Context for the performer" /></InputGroup>
            <Action primary disabled={busy} onClick={() => {
              startKey.current ??= crypto.randomUUID();
              void act({ action: "start", versionId: selected.id, activationId: loop.activationId, key: startKey.current, input });
            }}>Start run</Action>
          </>}
          {props.canManage && open && !current && <>
            {canPair || mode === "paired" ? <InputGroup label="Activation evidence"
              description={mode === "paired" ? "Requires a passing paired review on the current starts." : mode === "aggregate" ? "Requires an improved replay when the workflow pin changes." : "You are approving this change without a replay requirement."}>
              <Select aria-label="Activation evidence" size="sm" value={mode} onValueChange={setPolicy} disabled={busy}
                options={[{ value: "paired", label: "Paired review" }, { value: "aggregate", label: "Aggregate replay" }, { value: "manual", label: "Manual approval" }]} />
            </InputGroup> : <label className="flex items-center gap-2"><Input density="compact" type="checkbox" checked={mode === "aggregate"} onChange={(e) => setPolicy(e.target.checked ? "aggregate" : "manual")} />Require replay evidence for a new pin</label>}
            {!!schedules.length && <label className="flex items-center gap-2"><Input density="compact" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />Enable scheduled starts</label>}
            <InputGroup label="Follow-up window" description="Compare this many starts on each side of the change.">
              <Select aria-label="Follow-up window" size="sm" value={sample} onValueChange={setSample}
                options={["5", "10", "20", "50", "100"].map((value) => ({ value, label: value + " starts" }))} />
            </InputGroup>
            <Action primary disabled={busy || !!live.error || (mode === "paired" && !proof?.releasable)} onClick={() => {
              if (mode === "paired" && !proof?.releasable) return;
              void act({ action: "activate", versionId: selected.id,
                ...(mode === "paired" ? { rehearsalId: proof!.id } : { requireReplay: mode === "aggregate" }),
                schedules: consent, sample: Number(sample), expectedRev: loop.rev });
            }}>{mode === "paired" ? "Activate with evidence" : "Activate"}</Action>
            <small>Activation replaces the version used by future runs. Scheduled starts also require a configured scheduler.</small>
          </>}
          {props.canManage && open && (retiring ? <>
            <small>Archiving prevents new runs and proposals. Versions and run history remain available.</small>
            <div className="cloud-actions"><Action disabled={busy} onClick={() => archive(false)}>Keep loop</Action>
              <Action danger disabled={busy} onClick={() => act({ action: "archive" })}>Confirm archive</Action></div>
          </> : <Action disabled={busy} onClick={() => archive(true)}>Archive loop</Action>)}
        </>}
      </div>
    </div>
  </>;
}
