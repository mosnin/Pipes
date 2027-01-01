"use client";

import { useState } from "react";
import { Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Version } from "@/domain/cloud/records";
import type { Command, Project } from "@/domain/cloud/runtime";
import type { Interval } from "@/domain/evals/estimators";
import { useCloud, useRecord } from "./data";
import { Action, CloudLink, cost, duration, InputGroup, Loading, percent, Quiet, Section, short, time } from "./ui";

type Grade = NonNullable<Project["assessment"]>["outcome"];
const choices = [
  { value: "accepted", label: "Accepted" },
  { value: "needs_changes", label: "Needs changes" },
  { value: "unsafe", label: "Unsafe" }
];

export function Assessment({ project, edit, busy, act }: {
  project: Project; edit: boolean; busy: boolean; act: (command: Command) => Promise<void>;
}) {
  const [notes, setNotes] = useState("");
  const [outcome, setOutcome] = useState<Grade>();
  const a = project.assessment;
  if (project.state !== "completed") return null;
  return <Section title="Result review" actions={<CloudLink className="ref" href={"/systems?version=" + project.version + "&outcomes=1"}>Outcomes</CloudLink>}>
    {a ? <div className="cloud-pad grid gap-2">
      <strong>{choices.find((c) => c.value === a.outcome)?.label}</strong>
      <div className="whitespace-pre-wrap break-words">{a.notes}</div>
      <small>{a.independent ? "Independent review" : "Team review"} / {short(a.reviewer)} / {time(a.at)}</small>
    </div> : edit ? <form className="cloud-form cloud-pad" onSubmit={(e) => {
      e.preventDefault();
      if (outcome && notes.trim()) void act({ op: "assess", outcome, notes });
    }}>
      <InputGroup label="Quality of the result"><Select aria-label="Quality of the result" size="sm" placeholder="Choose an outcome"
        options={choices} value={outcome ?? ""} onValueChange={(v) => setOutcome(v as Grade)} /></InputGroup>
      <InputGroup label="Review notes"><Textarea rows={3} density="compact" required value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)}
        placeholder="Which criteria did the result meet or miss?" /></InputGroup>
      <small>One final grade per project. Notes stay in this workspace. The grade contributes to this version’s outcomes.</small>
      <Action primary type="submit" disabled={busy || !notes.trim() || !outcome}>Record outcome</Action>
    </form> : <Quiet>Awaiting a review</Quiet>}
  </Section>;
}

function interval(x?: Interval | null) {
  return x ? percent(x.estimate) + " (" + percent(x.lower) + "–" + percent(x.upper) + ")" : "—";
}

export function Outcomes({ version }: { version: Version }) {
  const { guest } = useCloud();
  const { data, error, mutate } = useRecord("evidence", version.id);
  if (!data) return <Loading error={error} retry={mutate} />;
  const { reviews, forecast } = data;
  const titles = new Map(version.plan.tasks.map((t) => [t.id, t.title]));
  return <Section title={guest ? "Sample outcomes" : "Observed outcomes"} actions={!!data.projects &&
    <a className="ref" download={"outcomes-" + short(version.id) + ".json"}
      href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(data, null, 2))}>Export JSON</a>}>
    {!data.projects ? <Quiet>Once a project ends, its timing, cost and review appear here.</Quiet> : <>
      <Quiet>{data.more ? "Latest " : ""}{data.projects} closed · {data.completed} completed · {data.failed} failed · {data.canceled} canceled.
        {" "}Timing includes review gates and waits. Cancellations are excluded. Ranges show 95% Wilson intervals.</Quiet>
      <div className="cloud-table"><table><thead><tr><th>Measure</th><th>{guest ? "Sample" : "Observed"}</th>
        <th>{forecast ? <CloudLink className="ref" href={"/evaluations?report=" + forecast.report}>Release forecast</CloudLink> : "Release forecast"}</th></tr></thead>
        <tbody>
          <tr><td>Completion</td><td>{interval(data.reliability)}</td><td>{interval(forecast?.reliability)}</td></tr>
          <tr><td>95th percentile time</td><td>{duration(data.p95Ms ?? undefined)}</td><td>{duration(forecast?.p95Ms)}</td></tr>
          <tr><td>Mean cost</td><td>{cost(data.meanCostMicros)}</td><td>{cost(forecast?.meanCostMicros)}</td></tr>
          <tr><td>Cost per completion</td><td>{cost(data.costPerCompletionMicros)}</td><td>—</td></tr>
          <tr><td>Accepted by reviewers</td><td>{interval(reviews.acceptance)}</td><td>—</td></tr>
          <tr><td>Independent acceptance</td><td>{interval(reviews.independentAcceptance)}</td><td>—</td></tr>
        </tbody></table></div>
      <Quiet>{reviews.graded} of {data.completed} completed projects graded · {reviews.independent} independent · {reviews.accepted} accepted · {reviews.needsChanges} need changes · {reviews.unsafe} unsafe.
        {" "}Review rates only describe graded results. Repeated inputs and reviewer selection can bias them.
        {data.canceledCostMicros > 0 && " Canceled spend " + cost(data.canceledCostMicros) + "."}
        {data.unresolvedMicros > 0 && " Unsettled reservations " + cost(data.unresolvedMicros) + "."}</Quiet>
      {data.calibration && <Quiet>Completion forecast gap {(data.calibration.absoluteGap * 100).toFixed(1)} percentage points across {data.calibration.n} projects.
        {" "}Brier score {data.calibration.brier.toFixed(3)}. Lower is better.</Quiet>}
      {data.paths && <details className="cloud-pad" open>
        <summary className="cursor-pointer">Observed paths ({data.paths.filter((p) => p.seen).length} of {data.paths.length})</summary>
        <div className="cloud-table"><table aria-label="Observed paths">
          <thead><tr><th>Path</th><th>Completed</th><th>Accepted</th><th>Unsafe</th><th>Mean cost</th><th>P95</th></tr></thead>
          <tbody>{data.paths.map((p) => <tr key={p.number}>
            <td>{p.number} / {p.decisions.map((d) => d.route).join(" → ")}</td>
            <td>{p.seen ? p.completed + " / " + p.seen : "—"}</td><td>{p.graded ? p.accepted + " / " + p.graded : "—"}</td>
            <td>{p.graded ? p.unsafe : "—"}</td><td>{p.meanCostMicros !== null ? cost(p.meanCostMicros) : "—"}</td>
            <td>{p.p95Ms !== null ? duration(p.p95Ms) : "—"}</td>
          </tr>)}</tbody>
        </table></div>
        <small>Acceptance covers graded projects. {data.unresolvedPaths} ended before the full path was known. The forecast assumed equally likely paths.</small>
      </details>}
      {version.state === "published" && !data.paths && <div className="cloud-bar"><CloudLink className="ref" href={"/evaluations?view=schedule&version=" + version.id}>Compare task priorities</CloudLink></div>}
      {!!data.usage?.receipts && <Quiet>Worker reports cover {data.usage.receipts} of {data.attempts} task attempts.
        {" "}{data.usage.inputTokens.toLocaleString()} input tokens · {(data.usage.cachedTokens ?? 0).toLocaleString()} cached · {data.usage.outputTokens.toLocaleString()} output.
        {" "}Cached tokens are included in the input count.</Quiet>}
      {!!data.tasks.length && <details className="cloud-pad">
        <summary className="cursor-pointer">Task history ({data.tasks.length})</summary>
        <Quiet>Retries count tasks that needed another attempt. Elapsed time runs from first claim to successful completion, including retry waits.</Quiet>
        <div className="cloud-table"><table><thead><tr><th>Task</th><th>Seen</th><th>Failed</th><th>Retried</th><th>Median</th><th>P95</th><th>Cost</th>{!!data.usage?.receipts && <th>Tokens</th>}</tr></thead>
          <tbody>{data.tasks.map((s) => <tr key={s.id}><td>{titles.get(s.id) ?? s.id}</td><td>{s.seen}</td><td>{s.failed}</td><td>{s.retried}</td>
            <td>{s.measured ? duration(s.p50Ms!) : "—"}</td><td>{s.measured ? duration(s.p95Ms!) : "—"}</td><td>{cost(s.costMicros)}</td>
            {!!data.usage?.receipts && <td>{s.usage ? (s.usage.inputTokens + s.usage.outputTokens).toLocaleString() : "—"}</td>}</tr>)}</tbody>
        </table></div>
      </details>}
    </>}
  </Section>;
}
