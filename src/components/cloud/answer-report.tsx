"use client";

import { useState } from "react";
import type { BenchmarkResult } from "@/domain/cloud/benchmark";
import { AgreementView } from "./agreement-view";
import { FeedbackFlow } from "./feedback-flow";
import { shortRule } from "./field-rule";
import { useAction, useCloud, useRecord } from "./data";
import { Action, CloudLink, CloudTitle, cost, duration, Facts, Jump, Loading, Measures, Modes, Notice, percent, Progress, Quiet, Refresh, Section, short, State, time } from "./ui";

type Arm = NonNullable<BenchmarkResult["candidate"]>;

function VoteReplay({ study, edit }: { study: NonNullable<BenchmarkResult["voting"]>; edit: boolean }) {
  const { go, guest } = useCloud();
  const { busy, submit, error } = useAction();
  const [view, setView] = useState<"fit" | "confirmation">(study.confirmation ? "confirmation" : "fit");
  const selected = study[view];
  const origin = study.origin;
  async function draft() {
    if (!origin) return;
    const next = await submit("voteDraft", { benchmark: origin.benchmark });
    if (next) go("/evaluations?report=" + next.evaluation.id);
  }
  return <Section title="Route voting" actions={edit && origin && <Action primary disabled={!!busy} onClick={draft}>
    {busy ? "Testing…" : "Draft and test " + origin.limit + " votes"}
  </Action>}>
    <Quiet>{study.reason}</Quiet>
    {study.confirmation && <div className="cloud-pad">
      <Modes label="Replay cases" value={view} onSelect={setView}
        choices={[["fit", "Selection"], ["confirmation", "Held out"]]} />
    </div>}
    {selected && <>
      <div className="cloud-table vote-costs"><table aria-label="Decision cost and accuracy">
        <thead><tr><th>Rule</th><th>Correct</th><th>Splits</th><th>Calls</th><th>Saved</th><th>Cost</th><th>Tokens</th></tr></thead>
        <tbody>{selected.map((row) => <tr key={row.limit}>
          <td>{row.limit === 1 ? "One call" : Math.ceil(row.limit / 2) + " of " + row.limit}</td>
          <td>{row.correct} / {row.cases}</td><td>{row.splits}</td><td>{row.calls}<small className="vote-mobile">{row.saved} saved</small></td>
          <td>{row.saved}</td><td>{cost(row.spend)}<small className="vote-mobile">{row.tokens === null ? "Unmetered" : row.tokens + " tokens"}</small></td><td>{row.tokens ?? "Unmetered"}</td>
        </tr>)}</tbody>
      </table></div>
      <Quiet>Odd cases select the size. Even cases check it against the first answer. Saved calls compare early stopping with a full vote.
        Only the entry decision is priced. Repeated answers can share the same mistake.</Quiet>
      {guest && <Quiet>Sample workers use local rules. The costs are illustrative.</Quiet>}
    </>}
    {error && <Notice>{error}</Notice>}
  </Section>;
}

function ThresholdReplay({ result, edit }: { result: BenchmarkResult; edit: boolean }) {
  const { go, guest } = useCloud();
  const { busy, submit, error } = useAction();
  const { info, threshold } = result;
  const t = info.thresholds;
  if (!t) return null;
  const proposed = threshold?.origin;
  const selected = threshold?.confirmation;
  const decision = threshold?.decision;
  async function draft() {
    const next = await submit("decisionDraft", { benchmark: info.id });
    if (next) go("/evaluations?report=" + next.evaluation.id);
  }
  return <Section title={proposed ? shortRule(proposed) : "Field rule test"} actions={edit && proposed &&
    <Action primary disabled={!!busy} onClick={draft}>{busy ? "Testing…" : "Draft and test rule"}</Action>}>
    <Quiet>{threshold?.reason ?? "Scores appear when every project finishes."}
      {threshold && <> A match selects <code>{threshold.routes[0]}</code>. Otherwise select <code>{threshold.routes[1]}</code>.</>}
      {!threshold && <> Comparing {t.values.map((value) => shortRule({ ...t, value })).join(", ")}.</>}
    </Quiet>
    {threshold?.fit && <div className="cloud-table"><table aria-label="Field rule accuracy">
      <thead><tr><th>Group</th><th>Threshold</th><th>Rule</th><th>Agent</th></tr></thead>
      <tbody>{[...threshold.fit, ...(selected ? [selected] : [])].map((row, i) => <tr key={i}>
        <td>{row === selected ? "Held out" : "Selection"}</td>
        <td><code>{shortRule({ ...t, value: row.value })}</code></td>
        <td>{row.correct} / {row.cases}</td><td>{row.agent} / {row.cases}</td>
      </tr>)}</tbody>
    </table></div>}
    {threshold?.interval && <div className="cloud-pad">
      <Facts values={[
        ["Held-out accuracy · 95% Wilson", percent(threshold.interval.lower) + " to " + percent(threshold.interval.upper)],
        ...(decision ? [
          ["Calls replaced", decision.calls] as [string, number],
          ["Decision cost", cost(decision.costMicros)] as [string, string],
          ["Decision tokens", decision.tokens ?? "Unmetered"] as [string, string | number]
        ] : [])
      ]} />
    </div>}
    <Quiet>Sorted by field value, odd cases select one rule. Even cases check it once.
      Each agent case must pass every repetition.{decision && " Costs cover the original decision only. A rule makes no model calls. Later work may change."}
      {guest && " This sample uses simulated agents and prices."}</Quiet>
    {error && <Notice>{error}</Notice>}
  </Section>;
}

function FreshCases({ result, edit }: { result: BenchmarkResult; edit: boolean }) {
  const { review, info, comparison } = result;
  if (!review) return null;
  const descriptions = {
    overlap: "Some inputs or families match the original test or each other. Use this run for debugging and choose new cases before judging improvement.",
    pending: "No matching inputs found. Check that cases reflect current traffic before launching.",
    hold: "Hold for review. Inspect lost cases and execution failures before using this version.",
    improved: "The decision improved these cases without any losses. Check extra cost and latency against your targets.",
    inconclusive: "These cases do not show a clear improvement. Check the cost before expanding the test."
  };
  const delta = review.extraCostMicros;
  return <Section title="Comparison with parent" actions={edit && review.signal === "overlap" ?
    <Jump href={"/evaluations?new=test&candidate=" + info.version}>Compare fresh cases</Jump> :
    <CloudLink className="ref" href={"/systems?version="+info.version}>View candidate</CloudLink>}>
    <Quiet>{descriptions[review.signal]}{review.sharedFamilies ? " Shared families with source · "+review.sharedFamilies+"." : ""}
      {result.baseline && result.candidate && <> On {info.cases} cases, the parent got {result.baseline.consistent} right and the candidate got {result.candidate.consistent} right across every repetition.</>}</Quiet>
    <div className="cloud-pad">
      <Facts values={[
        ["Reused inputs", review.repeated + " / " + info.cases], ["Duplicates in this test", review.duplicates],
        ["Gains / losses", comparison ? comparison.gains + " / " + comparison.losses : "Pending"],
        ["Change in spend", delta === null ? "Pending" : (delta > 0 ? "+" : delta < 0 ? "−" : "") + cost(Math.abs(delta))]
      ]} />
    </div>
    <Quiet>We check {review.field ? <><code>{review.field}</code> values</> : "normalized text"} against the <CloudLink className="ref" href={"/evaluations?benchmark=" + review.source}>source test</CloudLink>.{" "}
      {!review.field && "Paraphrases may pass. "}{info.agreement?"Improvement requires the full family comparison to pass.":"Improvement requires a two-sided paired p-value below 0.05 with no losses or failed runs."} Repeated testing can inflate the result.</Quiet>
  </Section>;
}

function Comparison({ result }: { result: BenchmarkResult }) {
  if (!result.candidate) return null;
  const { candidate, baseline, comparison, info } = result;
  const rows: [string, (a: Arm) => string | number][] = [
    ["Every repetition correct", (a) => a.consistent + " / " + info.cases],
    ...(!info.agreement ? [["95% Wilson interval", (a:Arm) => percent(a.passAll.lower) + " to " + percent(a.passAll.upper)] as [string,(a:Arm)=>string]] : []),
    ["Correct answers", (a) => a.passed + " / " + a.attempts],
    ["Wrong answers", (a) => a.attempts - a.passed - a.executionFailures],
    ["Failed or canceled", (a) => a.executionFailures],
    ["P95 duration", (a) => duration(a.p95Ms)],
    ["Total cost", (a) => cost(a.costMicros)],
    ["Cost per correct answer", (a) => cost(a.costPerPassMicros)],
    ["Measured task attempts", (a) => a.usage.receipts || "Unmetered"],
    ["Input / cached / output tokens", (a) => a.usage.receipts
      ? [a.usage.inputTokens, a.usage.cachedTokens ?? 0, a.usage.outputTokens].map((n) => n.toLocaleString("en-US")).join(" / ") : "Unmetered"]
  ];
  if (candidate.votes || baseline?.votes) rows.push(
    ["Votes received", (a) => a.votes ?? 0], ["Decisions without a majority", (a) => a.splits ?? 0]
  );
  return <Section title="Answer quality">
    <div className="cloud-table test-results"><table><thead><tr><th>Measure</th><th>Candidate</th>{baseline && <th>Baseline</th>}</tr></thead>
      <tbody>{rows.map(([title, fn]) => <tr key={title}><td>{title}</td><td>{fn(candidate)}</td>{baseline && <td>{fn(baseline)}</td>}</tr>)}</tbody>
    </table></div>
    {comparison && <Quiet>Across {info.cases} {info.cases === 1 ? "case" : "cases"}, {comparison.gains} improved, {comparison.losses} regressed and {comparison.ties} stayed the same.
      {info.agreement?" Related cases share a family. Use the family comparison above for inference.":<> The paired change was {comparison.change > 0 ? "+" : ""}{percent(comparison.change)} (two-sided exact p = {Number(comparison.p.toPrecision(3))}).</>}
      {" "}Small tests can miss meaningful differences.</Quiet>}
  </Section>;
}

function CaseGrid({ result }: { result: BenchmarkResult }) {
  const [view, setView] = useState<"all" | "misses" | "losses">("all");
  const { info, trials, candidate, baseline, complete } = result;
  const cases = Array.from({ length: info.cases }, (_, i) => i).filter((i) => view === "all" ||
    (candidate?.counts[i] !== info.repetitions && (view === "misses" || baseline?.counts[i] === info.repetitions)));
  function cell(index: number, control: boolean) {
    return <div className="trial-cells">{trials.filter((t) => t.index === index && t.baseline === control).map((t) => {
      const label = t.pass === undefined ? t.state ?? "Pending" : t.pass ? "Pass" : t.state === "completed" ? "Miss" : t.state;
      return t.project ? <CloudLink key={t.slot} href={"/projects/" + t.project} className="trial-link" data-outcome={t.pass === true ? "pass" : t.pass === false ? "miss" : "open"}
        aria-label={"Case " + (index + 1) + ", " + (control ? "baseline" : "candidate") + ", repetition " + t.repetition + ", " + label}
        title={"Project " + short(t.project) + " / " + cost(t.costMicros)}>{t.repetition} {label}</CloudLink>
        : <span key={t.slot} className="trial-link">{t.repetition} Pending</span>;
    })}</div>;
  }
  return <Section title={"Cases / " + cases.length} actions={complete && <Modes label="Cases" value={view} onSelect={setView}
    choices={baseline ? [["all", "All"], ["misses", "Misses"], ["losses", "Regressions"]] : [["all", "All"], ["misses", "Misses"]]} />}>
    {cases.length ? <div className="cloud-table test-results"><table><thead><tr><th>Case</th><th>Candidate</th>{info.baseline && <th>Baseline</th>}</tr></thead>
      <tbody>{cases.map((i) => <tr key={i}><td>{i + 1}</td><td>{cell(i, false)}</td>{info.baseline && <td>{cell(i, true)}</td>}</tr>)}</tbody>
    </table></div> : <Quiet>No cases match this filter.</Quiet>}
    <Quiet>Open any trial to inspect its input, agent work and receipts. The answer key stays out of the report.</Quiet>
  </Section>;
}

export function AnswerReport({ id, edit }: { id: string; edit: boolean }) {
  const { guest } = useCloud();
  const request = useRecord("benchmark", id);
  const { busy, submit, error } = useAction();
  const [confirm, setConfirm] = useState<number | null>(null);
  const data = request.data;
  if (!data) return <Loading error={request.error} retry={request.mutate} />;
  const { info, candidate, complete, started, closed } = data;
  const start = data.trials.findIndex((t) => !t.project);
  const count = start < 0 ? 0 : Math.min(4, data.trials.slice(start).filter((t) => !t.project).length,
    (data.trials.slice(start).find((t) => t.project)?.slot ?? info.trials) - start);
  async function dispatch() {
    if (confirm !== start || !count) return;
    const result = await submit("trials", { batch: { benchmark: id, start, count, maxCostMicros: info.maxCostMicros } });
    if (result) setConfirm(null);
    void request.mutate().catch(() => undefined);
  }
  const version = (id: string) => <CloudLink href={"/systems?version=" + id} className="ref">{short(id)}</CloudLink>;
  return <>
    <CloudTitle title={info.name} subline={"Answer test / " + short(info.id) + " / " + info.cases + (info.cases === 1 ? " case / " : " cases / ") + time(info.createdAt)}>
      <Jump href="/evaluations?view=answers">All tests</Jump>
      <Refresh run={() => void request.mutate()} />
      {complete && <a className="cloud-action" download={"fabric1-answers-" + short(id) + ".json"}
        href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(data, null, 2))}>Export JSON</a>}
    </CloudTitle>
    <Measures values={data.agreement ? [
      ["Reliable families", percent(data.agreement.all.candidate.interval.estimate), data.agreement.all.candidate.reliable+" of "+data.agreement.all.candidate.families+" passed every trial"],
      ["Holdout", data.agreement.holdout ? percent(data.agreement.holdout.candidate.interval.estimate) : "No sample", data.agreement.holdout ? data.agreement.holdout.candidate.families+" families" : "Check the split"],
      ["Correct answers", data.agreement.all.candidate.correct+"/"+data.agreement.all.candidate.observations, "Candidate projects"],
      ["Total spend",cost(data.costMicros),"Across both versions"]
    ] : candidate ? [
      ["Consistent cases", percent(candidate.passAll.estimate), info.repetitions === 1 ? "Released answer correct" : "All " + info.repetitions + " repetitions correct"],
      ["Correct answers", candidate.passed + "/" + candidate.attempts, "Candidate projects"],
      ["Cost per correct answer", cost(candidate.costPerPassMicros), "Includes failed trials"],
      ["Total spend", cost(data.costMicros), "Across all versions"]
    ] : [
      ["Launched", started + "/" + info.trials, "Projects"], ["Finished", closed, "Including stopped projects"],
      ["Spent", cost(data.costMicros), cost(data.reserved) + " reserved"], ["Max cost", cost(info.maxCostMicros), "All versions and retries"]
    ]} />
    <div className="cloud-split">
      <div>
        {data.agreement && <AgreementView study={data.agreement} key={info.id}/>}
        {info.agreement&&!data.agreement&&<Section title="Case families"><Quiet>Families are fixed. The comparison appears when all projects finish.
          The minimum holdout lower bound is {info.agreement.minimum}%.</Quiet></Section>}
        {data.review && <FreshCases result={data} edit={edit} />}
        {!complete && <Section title="Dispatch" actions={<Progress label="Completed trials" value={closed} total={info.trials} />}>
          <div className="cloud-form cloud-pad">
            <p>{count ? "Launch up to four projects at a time. All projects in this test share the registered spending ceiling."
              : "All trials have started. Scores appear when every project finishes."}</p>
            <p className="quiet">{guest ? "Simulated agents complete read tasks. You decide any approvals." :
              "Connected workers or people can claim read tasks. A person must decide any approvals. Each project counts toward workspace usage."}</p>
            {!!count && edit && <div className="cloud-actions">{confirm !== start ?
              <Action primary disabled={!!busy} onClick={() => setConfirm(start)}>Launch {count} {count === 1 ? "project" : "projects"}</Action> : <>
                <Action disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</Action>
                <Action primary disabled={!!busy} onClick={dispatch}>{busy ? "Launching…" : "Confirm launch"}</Action>
              </>}{started > closed && <Jump href="/agents">Open queue</Jump>}</div>}
            {!count && <div className="cloud-actions"><Jump href="/agents">Open queue</Jump></div>}
            <Notice>{error}</Notice>
          </div>
        </Section>}
        {candidate?.feedback && <FeedbackFlow value={data}/>}
        {info.thresholds && <ThresholdReplay result={data} edit={edit} />}
        {data.voting && <VoteReplay key={id} study={data.voting} edit={edit} />}
        {candidate?.routes && <Section title="Route precision">
          <div className="cloud-table"><table aria-label="Route precision">
            <thead><tr><th>Selected route</th><th>Chosen</th><th>Correct</th><th>Precision</th><th>Mean cost</th></tr></thead>
            <tbody>{[candidate, data.baseline].map((arm, i) => arm?.routes?.map((row) => <tr key={i + "." + row.route}>
              <td>{row.route}{data.baseline && <small className="block">{i ? "Baseline" : "Candidate"}</small>}</td>
              <td>{row.selected}</td><td>{row.correct}</td><td>{percent(row.precision)}</td><td>{cost(row.meanCostMicros)}</td>
            </tr>))}</tbody>
          </table></div>
          <Quiet>Of the completed trials that chose each route, how often did it match the reference? Repeated trials count separately. Failed or canceled projects are reported below.</Quiet>
        </Section>}
        <Comparison result={data} />
        <CaseGrid result={data} />
      </div>
      <aside className="cloud-panel">
        <h2>Test conditions</h2>
        <State value={complete ? "completed" : started ? "running" : "draft"} label={complete ? "Complete" : started ? "In progress" : "Registered"} />
        <Facts values={[
          ["Candidate", version(info.version)], ["Answer task", info.output],
          ...(info.baseline ? [["Baseline", version(info.baseline)], ["Baseline task", info.baselineOutput]] as [string, React.ReactNode][] : []),
          ["Registered by", guest ? "Sample workspace" : info.source === "user" ? "Person" : "Agent"],
          ["Match", info.grader], ["Repetitions", info.repetitions], ["Max cost", cost(info.maxCostMicros)], ["Method", info.method]
        ]} />
        {info.cutoffs && <p className="quiet">Registered review cutoffs · <code>{info.cutoffs.join(", ")}</code></p>}
        {info.testing && <p className="quiet">Registered for test-only access through {time(info.testing.expiresAt)}.
          {" "}<CloudLink className="ref" href={"/systems?version=" + info.version}>Review test access</CloudLink></p>}
        {info.grader === "number" && <p>Absolute tolerance {info.tolerance ?? 0}.</p>}
        {guest && <p className="quiet">Sample workers use local rules. Costs and timings are illustrative.</p>}
        <p className="quiet">{info.agreement?"Each family counts once in the primary comparison. All repetitions of all cases must pass.":"Each case counts once. Every repetition must pass. Intervals assume independent cases."} Use fresh cases to verify a revision.</p>
        {complete && edit && <Jump href={(info.cutoffs || data.review && candidate?.feedback ? "/systems?feedback=1&version=" : "/systems?from=") + info.version}>Draft a revision</Jump>}
      </aside>
    </div>
  </>;
}
