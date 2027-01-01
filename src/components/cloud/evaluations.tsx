"use client";

import useSWR from "swr";
import { StressStudy, ChallengeSource } from "./stress/study";
import { StudyBatch } from "./stress/batch";
import { AgentStudy } from "./stress/agent-study";
import { comparisonQuery } from "./stress/study-form";
import { inWorker } from "./stress/study-bridge";
import { assignedReport,checkRetest } from "@/domain/cloud/stress/retest";
import { CutoffSource } from "./cutoff-source";

import { testable } from "@/domain/cloud/benchmark";
import { TestAccess, TestApproval } from "./test-access";
import { ShadowReview } from "./shadow";
import { shortRule } from "./field-rule";
import { AnswerReport } from "./answer-report";
import { AnswerTests, NewAnswerTest } from "./answer-tests";
import { ReplaySource, ScheduleReplay } from "./schedule-replay";
import { Outcomes } from "./outcomes";
import {WorkMix} from "./mix/page";

import { Select } from "@/components/ui/select";
import { useState } from "react";
import { UpgradeSource } from "./upgrade";
import type { Report, Version } from "@/domain/cloud/catalog";
import type { Overview } from "@/domain/cloud/overview";
import type { Evaluation } from "@/domain/cloud/evaluation";
import { useAction, useCloud, useRecord } from "./data";
import { EvaluateForm } from "./systems";
import {
  Action, canEdit, CloudLink, CloudTitle, cost, duration, Filter, InputGroup, Jump, Loading, Measures, Modes, Notice, percent, Quiet, Section, short, State, time
} from "./ui";

export function EvaluationsView() {
  const { params, go, guest, exampleStress } = useCloud();
  const demo = guest && !!exampleStress && params.get("example") === "recovery" && !params.has("report");
  const lab = useSWR(demo ? "guest:service-recovery" : null, async () => exampleStress!(),
    { shouldRetryOnError: false, revalidateOnFocus: false });
  const id = params.get("report") ?? (demo ? lab.data ?? "" : "");
  const selected = params.get("version") ?? "";
  const workspace = useRecord("overview");
  const result = useRecord("report", id);
  const version = useRecord("version", result.data?.version ?? "");
  const [query, setQuery] = useState("");
  const view = params.get("view");
  const tab = view === "answers" || view === "observed" || view === "schedule" ? view : "sim";
  const benchmark = params.get("benchmark");
  const data = workspace.data;
  if (demo && !id) return <Loading error={lab.error} retry={lab.mutate} />;
  if (!data) return <Loading error={workspace.error} retry={workspace.mutate} />;
  if (view === "mix") return <WorkMix key={data.workspace.id}/>;
  if (view === "batch") {
    if (id && (!result.data || !version.data)) return <Loading error={result.error ?? version.error} retry={result.data ? version.mutate : result.mutate} />;
    return <StudyBatch key={data.workspace.id+id+params.toString()} data={data} report={result.data} source={version.data} />;
  }
  if (view === "agent") {
    if (id && !result.data) return <Loading error={result.error} retry={result.mutate} />;
    return <AgentStudy key={data.workspace.id+id+params.toString()} data={data} report={result.data} />;
  }
  if (benchmark) return <AnswerReport key={benchmark} id={benchmark} edit={canEdit(data.workspace.role)} />;
  if (params.get("new") === "test") {
    const target = params.get("candidate") ?? undefined;
    const state = data.versions.find((v) => v.id === target)?.state;
    return <NewAnswerTest key={params.toString() + state} data={data} target={target} />;
  }
  if (id) {
    if (!result.data || !version.data) return <Loading error={result.error ?? version.error} retry={result.data ? version.mutate : result.mutate} />;
    if (view === "stress") return <StressStudy key={id + params.toString()} entry={result.data} source={version.data} edit={canEdit(data.workspace.role)} />;
    return <EvaluationDetails key={id} result={result.data} version={version.data} data={data} />;
  }
  const lookup = new Map(data.versions.map((v) => [v.id, v]));
  const entries = selected ? data.reports.filter((r) => r.version === selected) : data.reports;
  const list = data.workflows.filter((w) => w.name.toLowerCase().includes(query.toLowerCase()));
  const target = selected || data.versions[0]?.id;
  return <>
    <CloudTitle title="Evaluations" subline="Compare scheduling policies, grade answers and replay workflows.">
      <Jump href="/evaluations?view=mix">Work mix</Jump>
      <Jump href="/evaluations?view=agent">Agent study</Jump>
      <Jump href="/evaluations?view=batch">Study batch</Jump>
      {guest && exampleStress && <Jump href="/evaluations?example=recovery&view=stress">Try a stress test</Jump>}
      <Jump href="/systems">Systems</Jump>
    </CloudTitle>
    <div className="cloud-bar">
      <Modes label="Evidence" value={tab} onSelect={(choice) => go("/evaluations" + (choice === "sim" ? "" : "?view=" + choice))}
        choices={[[ "sim", "Simulations" ], ["answers", "Answer tests"], [ "schedule", "Schedule replay" ], [ "observed", "Workflow replays" ]]}  />
      {tab === "sim" ? <label className="cloud-field"><Select size="sm" aria-label="Filter by version" value={selected}
        onValueChange={(choice) => go("/evaluations" + (choice ? "?version=" + choice : ""))}
        options={[{ value: "", label: "All systems" }, ...data.versions.map((v) => ({ value: v.id, label: v.name + " / " + short(v.id) }))]} /></label> : tab === "observed" && <Filter value={query} change={setQuery} label="Filter workflows" />}
    </div>
    {tab === "schedule" ? <ScheduleReplay data={data} selected={selected} /> : tab === "answers" ? <AnswerTests data={data} /> : tab === "sim" ? <div className="cloud-split">
      <div>
        {!entries.length ? <Quiet>There are no simulations for this selection.</Quiet> : <div className="cloud-table">
          <table><thead><tr><th>System version</th><th>Pass rate</th><th>95% lower bound</th><th>Estimated cost</th><th>Evaluated</th></tr></thead>
            <tbody>{entries.map((r) => <tr key={r.id}>
              <td><CloudLink href={"/evaluations?report=" + r.id}>{lookup.get(r.version)?.name ?? short(r.version)}</CloudLink>
                <small className="summary">{short(r.version)} / {r.trials} trials</small></td>
              <td>{percent(r.passed / r.trials)}</td><td>{percent(r.lower)}</td><td>{cost(r.costMicros)}</td><td>{time(r.createdAt)}</td>
            </tr>)}</tbody></table>
        </div>}
      </div>
      <div className="cloud-panel">
        {target && canEdit(data.workspace.role) ? <>
          <CloudLink className="ref" href={"/systems?version=" + target}>{lookup.get(target)?.name} / {short(target)}</CloudLink>
          <EvaluateForm version={target} />
        </> : !target ? <><p>Save a system version to start evaluating it.</p><Jump primary href="/systems?new=1">Build a system</Jump></> : <p>Editors can run evaluations.</p>}
      </div>
    </div> : <Section title="Recorded workflows">
      <Quiet>Replay recorded decisions through a proposed workflow. Review route coverage and changes in approvals without repeating external actions.</Quiet>
      {list.map((w) => <div className="cloud-bar" key={w.id}>
        <CloudLink href={"/systems/" + w.id}>{w.name}</CloudLink>
        <div className="cloud-actions">{guest ? <Jump href={"/systems/" + w.id + "/runs"}>Simulate route</Jump> : <>
          <Jump href={"/systems/" + w.id + "/runs"}>Run history</Jump><Jump href={"/systems/" + w.id + "/observed"}>Observed and replay</Jump>
        </>}</div>
      </div>)}
      {!list.length && <Quiet>No matching workflows.</Quiet>}
    </Section>}
  </>;
}

type Metrics = Evaluation["control"];
const interval = (s: Metrics) => percent(s.interval.lower) + " to " + percent(s.interval.upper);
const difference = (n: number) => (n > 0 ? "+" : "") + +(n * 100).toFixed(2) + " pp";
const costPer = (s: Metrics) => cost(s.perSuccessMicros);

function Reliability({ label, score, target }: { label: string; score: Metrics; target: number }) {
  return <div className="reliability">
    <span>{label}</span>
    <div className="range" aria-label={label + " 95% interval " + interval(score)}>
      <i className="target" style={{ left: target * 100 + "%" }} title={"Target " + percent(target)} />
      <i className="band" style={{ left: score.interval.lower * 100 + "%", width: (score.interval.upper - score.interval.lower) * 100 + "%" }} />
      <i className="estimate" style={{ left: score.interval.estimate * 100 + "%" }} />
    </div>
    <span>{percent(score.interval.estimate)}</span>
  </div>;
}

export function EvaluationDetails({ result, version, data }: { result: Report; version: Version; data: Overview }) {
  const { report: r } = result;
  const decisions = useRecord("shadow", version.threshold ? version.id : "");
  const mismatch = decisions.data?.exceptions.length ?? 0;
  const { submit, busy, error } = useAction();
  const { go } = useCloud();
  const [confirm, setConfirm] = useState(false);
  const [testing, setTesting] = useState(false);
  const [view, setView] = useState<"comparison" | "search" | "failures">("comparison");
  const { plan } = version;
  const target = plan.policy.target;
  const held = r.byPath?.filter((p) => !p.control.meets) ?? [];
  const currentPasses = r.control.interval.lower >= target && r.control.passed > 0 && !held.length;
  const registered=version.stress?.retest;
  const scope=version.stress;
  const matches=assignedReport(version,result);
  const fresh=useSWR(registered&&matches?["retest",data.workspace.id,version.id,result.id,scope?.expected]:null,
    ()=>inWorker(version,result,{mix:scope!.mix,shift:scope!.shift,comparisons:scope!.comparisons}),{shouldRetryOnError:false,revalidateOnFocus:false});
  const issue=registered&&fresh.data?checkRetest(version,result,fresh.data):undefined;
  const reviewed=!registered||!!(matches&&fresh.data&&!fresh.error&&!issue);
  const canRelease=currentPasses&&reviewed&&version.state!=="retired";
  const recheck=async()=>{
    if(!registered)return;
    const next=await submit("evaluate",{version:version.id,options:{...registered,rounds:1}});
    if(next)go("/evaluations?report="+next.id);
  };
  const change = r.baseline.parallelism !== r.selected.parallelism || r.baseline.attempts !== r.selected.attempts;
  const canApply = r.verdict === "review" && change;
  const comparison: [string, (s: Metrics) => string | number][] = [
    ["Passes", (s) => s.passed + " / " + s.samples], ["95% interval", interval],
    ["Three consecutive passes", (s) => percent(s.passThree)], ["P95 duration", (s) => duration(s.p95Ms)],
    ["Mean cost", (s) => cost(s.meanCostMicros)], ["Cost per success", costPer], ["Task attempts", (s) => s.attempts]
  ];
  if(r.control.freshness)comparison.push(
    ["Expired signal rounds",s=>s.freshness?.expired??0],
    ["Passes with a review",s=>s.freshness?.reviewedPasses??0],
    ["P05 time left at review",s=>s.freshness?.p05MarginMs==null?"No reviews":duration(s.freshness.p05MarginMs)]
  );
  const refine = async () => {
    const next = await submit("refine", { report: result.id });
    if (next) go("/evaluations?report=" + next.evaluation.id);
  };
  const publish = async () => {
    const value = await submit("review", { version: version.id, decision: "publish", report: result.id });
    if (value) go("/systems?version=" + value.id + (version.upgrade ? "" : "&launch=1"));
  };
  const failures = Object.entries(r.control.failures).sort((a, b) => b[1] - a[1]);
  return <>
    <CloudTitle title={plan.name} subline={"Simulation / " + short(version.id) + " / " + r.trials + " held-out cases / " + time(result.createdAt)}>
      <Jump href={"/evaluations?report="+result.id+"&view=stress"}>Stress test</Jump>
      <Jump href="/evaluations">All reports</Jump>
      <Jump href={"/systems?version=" + version.id}>Open version</Jump>
      <a className="cloud-action" download={"fabric1-eval-" + short(result.id) + ".json"}
        href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(result, null, 2))}>Export JSON</a>
    </CloudTitle>
    <ChallengeSource value={version.stress} />
    <UpgradeSource version={version} />
    <Measures values={[[ "Version pass rate", percent(r.control.interval.estimate), r.control.passed + " passed" ],
      [ "95% lower bound", percent(r.control.interval.lower), percent(target) + " target" ], [ "P95 duration", duration(r.control.p95Ms), "Simulated wall time" ],
      [ "Cost per success", costPer(r.control), "Estimated USD" ]]} />
    <ReplaySource version={version} />
    <div className="cloud-split">
      <div>
        <div className="cloud-pad"><Modes label="Report view" value={view} onSelect={setView} choices={[[ "comparison", "Comparison" ], [ "search", "Policy search" ], [ "failures", "Failures" ]]} /></div>
        {view === "comparison" ? <>
          {version.threshold && <ShadowReview version={version} />}
          {r.byPath && <Section title="Path checks" actions={<small>{r.byPath.length - held.length} of {r.byPath.length} meet target</small>}>
            <div className="cloud-table"><table aria-label="Path checks">
              <thead><tr><th>Route</th><th>Passes</th><th>95% lower</th><th>P95</th><th>Mean cost</th><th>Candidate</th></tr></thead>
              <tbody>{r.byPath.map((path) => <tr key={path.number}>
                <td>{path.decisions.map((d) => d.route).join(" → ")}
                  <small className="block">{path.skips} skipped{path.control.failure && " / " + path.control.failure}</small></td>
                <td>{path.control.passed} / {path.trials}</td>
                <td><State value={path.control.meets ? "passed" : "hold"} label={percent(path.control.lower)} /></td>
                <td>{duration(path.control.p95Ms)}</td><td>{cost(path.control.costMicros)}</td>
                <td><State value={path.candidate.meets && !path.regressions ? "passed" : "hold"} label={percent(path.candidate.lower)} />
                  {!!path.regressions && <small className="block">{path.regressions} regressed</small>}</td>
              </tr>)}</tbody>
            </table></div>
            <Quiet>Each path has {r.byPath[0].trials} additional scenarios for both policies. Every path must clear the {percent(target)} target.
              Overall results sample possible paths equally. Routing accuracy requires a separate answer test.</Quiet>
          </Section>}
          <Section title="Reliability" actions={<small>95% Wilson interval / target {percent(target)}</small>}>
            <div className="cloud-pad grid gap-3"><Reliability label="This version" score={r.control} target={target} /><Reliability label="Candidate" score={r.candidate} target={target} /></div>
            <div className="cloud-table"><table><thead><tr><th>Measure</th><th>This version</th><th>Candidate</th></tr></thead>
              <tbody>{comparison.map(([name, measure]) => <tr key={name}><td>{name}</td><td>{measure(r.control)}</td><td>{measure(r.candidate)}</td></tr>)}</tbody></table></div>
          </Section>
          {version.state === "published" && <Outcomes version={version} />}
          {r.control.freshness&&<Section title="Observation lifetime">
            <Quiet>Each reading starts at the beginning of its successful collection attempt. A trial fails if any review ends too late for the required hold. The fifth percentile uses the smallest margin per passing trial with a review. Simulated delays include retries. Evidence quality is outside this test.</Quiet>
          </Section>}
          <Section title="Paired outcomes"><Quiet>Pass rate change {difference(r.delta.estimate)}. The paired 95% interval spans {difference(r.delta.lower)} to {difference(r.delta.upper)}.
            {" "}{r.gains} gains and {r.regressions} regressions across the same inputs.</Quiet></Section>
          <Section title="Candidate under stress"><div className="cloud-table"><table><thead><tr><th>Conditions</th><th>Cases</th><th>Passes</th><th>Pass rate</th></tr></thead>
            <tbody>{r.profiles.map((p) => <tr key={p.profile}><td>{p.profile}</td><td>{p.samples}</td><td>{p.passed}</td><td>{p.samples ? percent(p.passed / p.samples) : "No cases"}</td></tr>)}</tbody></table></div></Section>
        </> : view === "search" ?
          <Section title="Training results">
            <Quiet>The search prioritizes the reliability target. It then ranks by {r.objective === "balanced" ? "equal relative changes in cost per success and P95 duration" : r.objective ?? "cost"}. The winning policy runs on a separate held-out set.</Quiet>
            <div className="cloud-table"><table><thead><tr><th>Round</th><th>Parent</th><th>Parallel</th><th>Attempts</th><th>95% lower</th><th>Cost per success</th><th>P95</th></tr></thead>
              <tbody>{r.history.map(({ score, parent, settings }, i) => <tr key={i}>
                <td>{i + 1}</td><td>{parent == null ? "Original" : parent + 1}</td><td>{settings.parallelism}</td><td>{settings.attempts}</td>
                <td>{percent(score.interval.lower)}</td><td>{costPer(score)}</td><td>{duration(score.p95Ms)}</td>
              </tr>)}</tbody></table></div>
          </Section> : <>
            <Section title="Failures in this version">
              {failures.map(([reason, count]) => {
                const [why, key] = reason.split("/");
                return <div className="cloud-bar" key={reason}><span>{plan.tasks.find((t) => t.id === key)?.title ?? key} / {why}</span><span>{count}</span></div>;
              })}
              {!failures.length && <Quiet>No failures in the held-out cases.</Quiet>}
            </Section>
            <Section title="Candidate counterexamples">
              {!r.examples.length ? <Quiet>No failed or changed cases.</Quiet> : <div className="cloud-table"><table>
                <thead><tr><th>Case seed</th><th>Profile</th><th>Task</th><th>This version</th><th>Candidate</th></tr></thead>
                <tbody>{r.examples.map((item, i) => <tr key={i}><td>{item.seed}</td><td>{item.profile}</td><td>{item.task ?? "Complete"}</td><td>{item.control}</td><td>{item.reason}</td></tr>)}</tbody>
              </table></div>}
            </Section>
          </>}
      </div>
      <div className="cloud-panel">
        <h2>Release decision</h2>
        <State value={!canRelease || mismatch ? "hold" : "passed"}
          label={version.state==="retired"?"Retired":!currentPasses ? "Below target" : !reviewed?"Check assigned range":mismatch ? "Review changed decisions" : version.threshold || version.cutoff ? "Simulation passed" : "Eligible for review"} />
        {registered&&scope&&<div className="cloud-form" aria-label="Draft confirmation" role="region">
          <strong>Draft confirmation</strong>
          <p>Same {scope.mix.join(" / ")} mix · {scope.shift} pp shift · {registered.trials} holdout trials · Seed {registered.seed}</p>
          {!matches?<><Notice>This report uses a different evaluation. Open the assigned retest before release.</Notice>
            {canEdit(data.workspace.role)&&version.state!=="retired"&&<Action disabled={!!busy} onClick={recheck}>Run assigned retest</Action>}</>:
          fresh.error?<><Notice>Could not verify the range.</Notice><Action onClick={()=>void fresh.mutate()}>Check again</Action></>:
          !fresh.data?<Notice role="status">Rechecking every path under the assigned conditions…</Notice>:<>
            {issue?<Notice>{issue}</Notice>:<p>Every path clears the target. The lowest bound is {percent(fresh.data.current.least)} on path {fresh.data.current.path}.</p>}
            <Jump href={"/evaluations?report="+result.id+"&view=stress&mix="+scope.mix.join(",")+"&shift="+scope.shift+comparisonQuery(scope.comparisons)+"&expected="+fresh.data.expected}>Inspect draft evidence</Jump>
          </>}
        </div>}
        {version.threshold && <Notice role="status">{decisions.error ? "The comparison with the parent is unavailable. Refresh it before release."
          : !decisions.data ? "Reading the parent decisions…"
          : !decisions.data.compared ? "No parent decisions to compare yet. Run a test with fresh cases before release."
          : mismatch ? decisions.data.changed + " changed routes and " + decisions.data.stopped + " stops in " + decisions.data.compared +
            " parent projects. Inspect them in Comparison before publishing." : ""}</Notice>}
        {!!held.length && <Notice>{held.length} of {r.byPath?.length} paths missed the target. Check individual costs, deadlines and failures.</Notice>}
        <p>Version <code>{short(version.id)}</code> allows up to {r.baseline.parallelism} {r.baseline.parallelism === 1 ? "task" : "parallel tasks"} and {r.baseline.attempts - 1} {r.baseline.attempts === 2 ? "retry" : "retries"} per read task.</p>
        {version.cutoff && <CutoffSource data={data} version={version} />}
        {version.threshold && <p>Decision <code>{version.threshold.task}</code> now checks <code>{shortRule(version.threshold)}</code>.
          {" "}<CloudLink className="ref" href={"/evaluations?benchmark=" + version.threshold.benchmark}>Source answer test</CloudLink>
          {" "}Verify the input type and units. Missing or invalid values stop the project.</p>}
        {version.voting && <p>Decision <code>{version.voting.task}</code> uses up to {version.voting.limit} votes.
          {" "}<CloudLink className="ref" href={"/evaluations?benchmark=" + version.voting.benchmark}>Source answer test</CloudLink></p>}
        {version.plan.tasks.some((t) => t.voteLimit) && <p className="quiet">
          The simulation charges for every allowed vote. It assumes agreement on each path. Measure splits on new cases before rollout.
        </p>}
        <p className="quiet">This simulation estimates scheduling reliability. It does not measure answer quality, tool correctness or deployed performance.</p>
        {version.state === "testing" && <TestAccess data={data} version={version} edit={canEdit(data.workspace.role)} />}
        {canEdit(data.workspace.role) && <>
          {canRelease && !confirm && version.state !== "published" && version.state !== "testing" && testable(plan) &&
            (testing ? <TestApproval version={version} report={result.id} cancel={() => setTesting(false)} />
              : <Action onClick={() => setTesting(true)}>Allow tests only</Action>)}
          {version.state === "published" ? <Jump primary href={"/systems?version=" + version.id + "&launch=1"}>Start a project</Jump>
            : canRelease && !testing && (confirm ? <>
              <p>Publishing permits authorized people and agents to start projects using this version and its pinned workflows.
                {version.testing && " This ends test-only access. Finish registered tests first."}</p>
              <div className="cloud-actions"><Action onClick={() => setConfirm(false)}>Cancel</Action><Action primary disabled={!!busy} onClick={publish}>Confirm publication</Action></div>
            </> : <Action primary onClick={() => setConfirm(true)}>Publish this version</Action>)}
          {version.state === "published" && <Jump href={"/evaluations?new=test&candidate=" + version.id}>{version.voting || version.threshold || version.cutoff ? "Compare fresh cases" : "Test answers"}</Jump>}
          <Jump href={"/systems?from=" + version.id}>Edit as new version</Jump>
        </>}
        <Notice>{error}</Notice>
        <h3>Proposed policy</h3>
        <small>Optimization goal / {r.objective ?? "cost"}</small>
        {change ? <>
          <p>Allow {r.selected.parallelism} parallel tasks and {r.selected.attempts} attempts per read.</p>
          {canApply && canEdit(data.workspace.role) ? <Action onClick={refine} disabled={!!busy}>Create candidate and retest</Action> :
            <small>{canApply ? "An editor can create a candidate." : "The proposal missed the target, worsened the objective or regressed on a held-out case."}</small>}
        </> : <p className="quiet">The search retained the existing policy.</p>}
        <details><summary>Method and reproducibility</summary>
          <p>Seed {r.seed}. Model <code>{r.model}</code>. Each case samples normal, slow or outage conditions. Attempts use the task failure assumption and cost cap. Approvals use the estimated delay.</p>
          <p className="mt-2">Three consecutive passes counts disjoint groups of three. The cost per success includes failed attempts. Results use unadjusted, per-report intervals.</p>
        </details>
        {canEdit(data.workspace.role) && <details><summary>New simulation</summary><EvaluateForm version={version.id} /></details>}
      </div>
    </div>
  </>;
}
