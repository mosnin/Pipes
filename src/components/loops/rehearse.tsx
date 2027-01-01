import type { ReactNode } from "react";
import { Action, Facts, Jump, State, cost, short } from "@/components/cloud/ui";
import type { LoopVersion } from "@/domain/loops/types";
import type { ReplaySummary } from "@/domain/observed/service";
import { canonicalJson } from "@/domain/runs/version";

function Difference({ previous, selected }: { previous: LoopVersion; selected: LoopVersion }) {
  const left = previous.content, right = selected.content;
  const changed: [string, ReactNode][] = [];
  function compare(field: keyof typeof left, label: string, format?: (side: typeof left) => string) {
    const raw = (s: typeof left) => s[field] == null ? "None" : canonicalJson(s[field]);
    if (raw(left) === raw(right)) return;
    const display = (s: typeof left) => format ? format(s) : raw(s);
    const value = <>{display(left)} → {display(right)}</>;
    changed.push([label, display(left).length + display(right).length > 70 || display(left) === display(right)
      ? <details><summary className="cursor-pointer">Compare</summary>
        {[previous, selected].map((v) => <div key={v.id}><small>Version {v.seq}</small>
          <pre className="whitespace-pre-wrap break-all text-left">{JSON.stringify(v.content[field] ?? null, null, 2)}</pre></div>)}</details>
      : value]);
  }
  compare("workflow", "Workflow", (v) => short(v.workflow.versionId));
  compare("autonomy", "Autonomy", (v) => v.autonomy.replaceAll("_", " "));
  compare("skills", "Skills", (v) => v.skills.join(", ") || "None");
  compare("measures", "Measures");
  compare("triggers", "Triggers", (v) => v.triggers.map((t) => t.type === "manual" ? "Manual" : t.cron + " / " + t.tz).join(", ") || "None");
  compare("rails", "Limits");
  return <><h2>Version {previous.seq} → Version {selected.seq}</h2><Facts values={changed} /></>;
}

type Props = {
  previous: LoopVersion; selected: LoopVersion; review?: ReplaySummary;
  busy: boolean; run?: () => void;
};

export function Rehearsal({ previous, selected, review, busy, run }: Props) {
  const p = review?.practice;
  return <div className="grid min-w-0 gap-3 border-y border-hairline py-3">
    <Difference previous={previous} selected={selected} />
    {run && <>
      <small>Test both versions on up to 32 recent starts. Uses recorded answers and limits. No tasks run.</small>
      <Action disabled={busy} onClick={run}>{review ? "Check again" : "Rehearse version"}</Action>
    </>}
    {review && p && <div className="grid min-w-0 gap-2" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>Paired review</h3><State value={review.releasable ? "passed" : "held"} label={review.releasable ? "Ready for approval" : "On hold"} />
      </div>
      <p>{review.comparison.verdict.replaceAll("_", " ")} · {review.comparison.delta.costMicros === 0 ? "No cost change" :
        cost(Math.abs(review.comparison.delta.costMicros)) + (review.comparison.delta.costMicros < 0 ? " saved" : " extra")}</p>
      {p.verifierConfigured && review.grade.state === "ungraded" && !!p.paired && <small>{review.grade.reason} Check again after 30 seconds.</small>}
      <Facts values={[[ "Starts reviewed", p.admitted + (p.more ? " most recent" : "") ], ["Paired", p.paired],
        ["Recovered / lost", p.recovered + " / " + p.lost], ["Open / canceled", p.open + " / " + p.canceled],
        ["Cost increases", p.increasedCost], ["Corrections", p.corrected]]} />
      {p.holds.length > 0 && <ul className="grid list-disc gap-1 pl-4">
        {p.holds.map((hold) => <li key={hold}>{hold}</li>)}
      </ul>}
      {p.example && <small>{p.example.before} → {p.example.after} / {p.example.reason.replaceAll("_", " ")}</small>}
      <div className="cloud-actions">
        <Jump href={"/systems/" + review.systemId + "/observed?replay=" + encodeURIComponent(review.id)}>Review pairs</Jump>
        {p.example && <Jump href={"/runs/" + p.example.id}>Inspect case</Jump>}
      </div>
    </div>}
  </div>;
}
