"use client";

import { CutoffSource } from "./cutoff-source";

import useSWR from "swr";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { ProjectRules, sampleRoute, shortRule } from "./field-rule";
import { Input, Textarea } from "@/components/ui/input";
import { useState } from "react";
import type { Objective } from "@/domain/cloud/evaluation";
import type { Version } from "@/domain/cloud/catalog";
import type { Overview } from "@/domain/cloud/overview";
import { Add } from "@/components/ui/icon";
import { TurnSource } from "./turns";
import { MeasurementSource } from "./measurements";
import { PlacementSource, ReviewSource } from "./review-origin";
import { placementSummary } from "@/domain/cloud/records";
import { useAction, useCloud, useRecord } from "./data";
import { ExportSystem, OperateHandoff } from "./system-exchange";
import { ChangeView, UpgradeSource, Usages } from "./upgrade";
import { FeedbackBuilder } from "./feedback-builder";
import { Combination } from "./combine";
import { Composer } from "./composer";
import { Designer, StructureStudy } from "./design";
import { Action, canEdit, CloudLink, CloudTitle, cost, duration, Facts, Filter, InputGroup, Jump, Loading, Modes, Notice, percent, Quiet, Refresh, Section, short, State, time } from "./ui";
import { TestAccess } from "./test-access";
import { ChallengeSource } from "./stress/study";
import { ReplaySource } from "./schedule-replay";
import { Outcomes } from "./outcomes";
import { PlanGraph, TaskDetail } from "./plan-graph";

export function SystemsView() {
  const { params,guest,exampleDelivery,exampleNetwork,exampleDispatch,examplePlants } = useCloud();
  const overview = useRecord("overview");
  const wantsDelivery=guest&&!!exampleDelivery&&params.get("network")==="delivery";
  const delivery=useSWR(wantsDelivery?"guest:delivery":null,async()=>exampleDelivery!(),{shouldRetryOnError:false,revalidateOnFocus:false});
  const wantsPlants=guest&&!!examplePlants&&params.get("network")==="plants";
  const plants=useSWR(wantsPlants?"guest:plants":null,async()=>examplePlants!(),{shouldRetryOnError:false,revalidateOnFocus:false});
  const wantsExample=guest && !!exampleNetwork && params.get("network")==="research";
  const demo=useSWR(wantsExample ? "guest:network" : null,async()=>exampleNetwork!(),{shouldRetryOnError:false,revalidateOnFocus:false});
  const wantsDispatch=guest && !!exampleDispatch && params.get("network")==="dispatch";
  const dispatch=useSWR(wantsDispatch ? "guest:dispatch" : null,async()=>exampleDispatch!(),{shouldRetryOnError:false,revalidateOnFocus:false});
  const id = params.get("version") || params.get("from") || (wantsDelivery?delivery.data:wantsPlants?plants.data:wantsExample ? demo.data : wantsDispatch?dispatch.data:"") || "";
  const version = useRecord("version", id);
  const [filter, setFilter] = useState("");
  const [state, setState] = useState(params.get("state")==="published" ? "published" : "all");
  const data = overview.data;
  if (!data) return <Loading error={overview.error} retry={overview.mutate} />;
  if(wantsDelivery&&!delivery.data)return <Loading error={delivery.error} retry={delivery.mutate}/>;
  if(wantsPlants&&!plants.data)return <Loading error={plants.error} retry={plants.mutate}/>;
  if(wantsDispatch && !dispatch.data) return <Loading error={dispatch.error} retry={dispatch.mutate}/>;
  if(wantsExample && !demo.data) return <Loading error={demo.error} retry={demo.mutate} />;
  if (id && !version.data) return <Loading error={version.error} retry={version.mutate} />;
  const edit = canEdit(data.workspace.role);
  if (version.data && params.has("usages")) return <Usages value={version.data} />;
  if (version.data && params.has("impact")) return <ChangeView root={version.data} data={data} key={params.toString()} />;
  if (edit && params.has("feedback")) return <FeedbackBuilder key={params.toString()} from={version.data} data={data} />;
  if (edit && params.has("compose")) return <Combination key={params.toString()} from={version.data} data={data} reuse={params.has("reuse")} />;
  if (edit && params.has("design")) return <Designer data={data} />;
  if (edit && (params.has("from") || params.has("new") || params.has("workflow") || (!data.versions.length && !id && !params.has("library")))) {
    return <Composer key={params.toString()} from={version.data} data={data} workflow={params.get("workflow") ?? undefined} />;
  }
  if (version.data && id) return <SystemVersion key={id+":"+(params.get("task")??"")} value={version.data} data={data} />;
  const list = data.versions.filter((v) => (state === "all" || v.state === state) &&
    (v.name + " " + v.id + " " + v.goal).toLowerCase().includes(filter.toLowerCase()));
  return <>
    <CloudTitle title="Systems" subline="Versioned plans for people, agents and workflows.">
      <Jump href="/map">Graph of work</Jump>
      {guest && <Jump href="/systems?network=research">Nested example</Jump>}
      {guest && <Jump href="/systems?network=plants">Two plants</Jump>}
      {guest && <Jump href="/systems?network=dispatch">Feedback example</Jump>}
      {guest && <Jump href="/systems?network=delivery&view=connections">Release desk</Jump>}
      {edit && <Jump href="/systems?new=1&import=1">Import</Jump>}
      {edit && <Jump href="/systems?compose=1">Combine systems</Jump>}
      {edit && <Jump href="/systems?feedback=1">Add feedback</Jump>}
      {edit && <Jump href="/systems?design=1">Build from goal</Jump>}
      {edit && <Jump primary href="/systems?new=1"><Add />New system</Jump>}
    </CloudTitle>
    <div className="cloud-bar">
      <Filter label="Filter systems" value={filter} change={setFilter} />
      <div className="cloud-actions"><Modes label="Release state" value={state} onSelect={setState}
        choices={[[ "all", "All" ], [ "draft", "Drafts" ], [ "testing", "Testing" ], [ "published", "Published" ], [ "retired", "Retired" ]]} /><Refresh run={overview.mutate} /></div>
    </div>
    <div className="cloud-table"><table>
      <thead><tr><th>System</th><th>Version</th><th>State</th><th>Tasks</th><th>Latest simulation</th><th>Edited</th></tr></thead>
      <tbody>{list.map((item) => {
        const report = data.reports.find((r) => r.version === item.id);
        return <tr key={item.id}>
          <td><CloudLink href={"/systems?version=" + item.id}>{item.name}</CloudLink><small className="summary">{item.goal}</small></td>
          <td><code>{short(item.id)}</code></td><td><State value={item.state} /></td>
          <td>{item.count}{item.structure && <small className="block">{item.structure.instances} instances</small>}</td>
          <td>{report ? <CloudLink href={"/evaluations?report=" + report.id}>{percent(report.passed / report.trials)} passed</CloudLink> : "No results"}</td>
          <td>{time(item.reviewedAt ?? item.createdAt)}</td>
        </tr>;
      })}</tbody>
    </table></div>
    {!list.length && <Quiet>{data.versions.length ? "No systems match this filter." : "This workspace has no versions yet."}</Quiet>}
    {data.versions.length === data.window && <Quiet>Showing the {data.window} most recently updated versions.</Quiet>}
  </>;
}

export function EvaluateForm({ version }: { version: string }) {
  const { submit, busy, error } = useAction();
  const { go } = useCloud();
  const [objective, setObjective] = useState<Objective>("balanced");
  const [trials, setTrials] = useState(192);
  const [rounds, setRounds] = useState(8);
  const [seed, setSeed] = useState(20261226);
  const run = async () => {
    const report = await submit("evaluate", { version, options: { trials, rounds, seed, objective } });
    if (report) go("/evaluations?report=" + report.id);
  };
  return <form className="cloud-form" onSubmit={(e) => { e.preventDefault(); void run(); }}>
    <h3>Simulate this version</h3>
    <InputGroup label="Optimization goal">
      <Select size="sm" aria-label="Objective" value={objective} onValueChange={(choice) => setObjective(choice as Objective)}
        options={[
          { value: "balanced", label: "Balance cost and latency" },
          { value: "latency", label: "Lowest P95 duration" },
          { value: "cost", label: "Lowest cost per success" },
          { value: "reliability", label: "Highest pass rate" }
        ]} />
    </InputGroup>
    <div className="cloud-duo">
      <InputGroup label="Held-out trials"><Input density="compact" type="number" min={24} max={512} value={trials} required onChange={(e) => setTrials(Number(e.target.value))} /></InputGroup>
      <InputGroup label="Search rounds"><Input density="compact" type="number" min={1} max={16} value={rounds} required onChange={(e) => setRounds(Number(e.target.value))} /></InputGroup>
    </div>
    <InputGroup label="Seed"><Input density="compact" type="number" min={0} max={4294967295} value={seed} required onChange={(e) => setSeed(Number(e.target.value))} /></InputGroup>
    <small>Search uses a separate set of {trials} training cases. Simulations use the plan’s estimates and call no external tools.</small>
    <Notice>{error}</Notice>
    <Action type="submit" primary disabled={!!busy}>{busy ? "Evaluating…" : "Run evaluation"}</Action>
  </form>;
}

function SystemVersion({ value, data }: { value: Version; data: Overview }) {
  const { params, go, guest, dispatchInput } = useCloud();
  const { submit, busy, error } = useAction();
  const [task, choose] = useState(() => value.plan.tasks.some(t => t.id === params.get("task")) ? params.get("task")! : "");
  const [retiring, setRetiring] = useState(false);
  const [planning,showPool]=useState(params.get("view")==="pool" && value.plan.tasks.some(t=>t.turn?.table));
  const original=planning&&!value.pool&&!value.plan.tasks.some(t=>t.turn?.agreement);
  const [input, setInput] = useState(()=>dispatchInput?.(value.id)??"");
  const edit = canEdit(data.workspace.role);
  const { plan, id } = value;
  const picked = plan.tasks.find((t) => t.id === task);
  const current = data.reports.filter((r) => r.version === id);
  const published = value.state === "published";
  const launch = async () => {
    const started = await submit("launch", { version: id, input });
    if (started) go("/projects/" + started.id);
  };
  return <>
    <CloudTitle title={plan.name} subline={value.placement ?
      "Reproduce the model and check channel costs, local rank and outages before human review." : plan.goal}>
      <Jump href="/systems?library=1">All systems</Jump>
      <ExportSystem plan={plan} version={id} />
      {edit && published && <Jump href={"/systems?compose=1&reuse=1&version=" + id}>Use as component</Jump>}
      {edit && (value.hierarchy?.wiring || value.hierarchy?.feedback) && <Jump href={"/systems?from=" + id}>Edit as tasks</Jump>}
      {edit && <Jump href={(value.hierarchy?.feedback ? "/systems?feedback=1&version=" : value.hierarchy?.wiring ? "/systems?compose=1&version=" : "/systems?from=") + id}>New version</Jump>}
      {edit && !published && <Action primary onClick={() => {
        choose("");
        requestAnimationFrame(() => document.getElementById("system-action")?.scrollIntoView({ block: "nearest" }));
      }}>{value.testing ? "Review access" : "Evaluate"}</Action>}
    </CloudTitle>
    <div className="cloud-bar">
      <div className="cloud-actions"><State value={value.state} /><code className="ml-2" title={id}>{short(id)}</code>
        {value.parent && <CloudLink className="ref ml-2" href={"/systems?version=" + value.parent}>Parent {short(value.parent)}</CloudLink>}</div>
      <div className="cloud-actions">
        {value.hierarchy && <Jump href={guest && params.get("network") === "research" ? "/systems?network=research&impact=1" : "/systems?version=" + id + "&impact=1"}>Change impact</Jump>}
        <Jump href={"/systems?version=" + id + "&usages=1"}>Where used</Jump>
        <small>{time(value.createdAt)}</small>
      </div>
    </div>
    <UpgradeSource version={value} />
    <div className="cloud-split">
      <div>
        {value.placement && <PlacementSource review={placementSummary(value.placement)} version={id} />}
        {value.turns && <TurnSource origin={value.turns}/>}
        {value.measuring && <MeasurementSource origin={value.measuring} plan={plan} spec={value.measurementSpec}/>}
        {value.reviewing && <ReviewSource origin={value.reviewing} />}
        {(value.voting || value.threshold) && <div className="cloud-bar">
          {value.threshold ? <span>Field rule · <code>{shortRule(value.threshold)}</code> on <code>{value.threshold.task}</code></span> :
            value.voting && <span>Route voting · {Math.ceil(value.voting.limit / 2)} of {value.voting.limit} votes on <code>{value.voting.task}</code></span>}
          <div className="cloud-actions">
            <CloudLink className="ref" href={"/evaluations?benchmark=" + (value.threshold ?? value.voting)!.benchmark}>Source answer test</CloudLink>
            {edit && value.state === "published" && <Jump href={"/evaluations?new=test&candidate=" + id}>Compare fresh cases</Jump>}
          </div>
        </div>}
        <ChallengeSource value={value.stress} />
        <ReplaySource version={value} />
        {params.has("outcomes") && <Outcomes version={value} />}
        {params.has("study") && value.study && <StructureStudy study={value.study} />}
        <PlanGraph plan={plan} version={id} inspectConnections={edit} connectionView={params.get("view")==="connections"} initialTask={params.get("task")??undefined} pool={value.pool} editPool={edit&&value.state!=="retired"}
          poolView={params.get("view")==="pool"} onPoolChange={showPool} examplePool={guest&&params.get("network")==="plants"&&!params.has("version")}
          limits={params.get("view")==="limits"} hierarchy={value.hierarchy} selected={task} choose={choose}
          probe={input ? sampleRoute(plan.tasks.find((t) => t.rule && !t.rule.source && !t.needs.length), input) : undefined} />
        <Section title="Evaluation history" actions={<CloudLink className="ref" href={"/evaluations?version=" + id}>Compare</CloudLink>}>
          {!current.length ? <Quiet>Run a simulation to assess this version before publication.</Quiet> :
            <div className="cloud-table"><table><thead><tr><th>Report</th><th>Passed</th><th>95% lower bound</th><th>Result</th></tr></thead>
              <tbody>{current.slice(0, 6).map((r) => <tr key={r.id}><td><CloudLink href={"/evaluations?report=" + r.id}>{time(r.createdAt)}</CloudLink></td>
                <td>{r.passed}/{r.trials}</td><td>{percent(r.lower)}</td><td><State value={!r.heldPaths && r.lower >= plan.policy.target && r.passed ? "review" : "hold"} /></td></tr>)}</tbody>
            </table></div>}
        </Section>
        {value.state !== "draft" && value.state !== "testing" && !params.has("outcomes") && <Outcomes version={value} />}
        {!params.has("study") && value.study && <StructureStudy study={value.study} />}
        {Object.keys(value.pins).length > 0 && <Section title="Pinned workflows">
          {Object.entries(value.pins).map(([key, hash]) => <div className="cloud-bar" key={key}>
            <CloudLink className="ref" href={"/systems/" + key}>{data.workflows.find((w) => w.id === key)?.name ?? key}</CloudLink>
            <code title={hash}>{short(hash)}</code></div>)}
        </Section>}
      </div>
      <div className="cloud-panel" id="system-action">
        {picked ? <>
          <TaskDetail task={picked} />
          <Facts values={[[ "Requires", picked.needs.join(", ") || "Nothing" ], [ "Cost limit", cost(picked.costMicros) ],
            [ "Expected duration", duration(picked.durationMs) ], [ "Queue weight", duration(picked.priorityMs ?? picked.durationMs) ], [ "Failure assumption", percent(picked.failureRate) ]]} />
          <Action onClick={() => choose("")}>Back to version</Action>
        </> : <>
          <h2>Execution policy</h2>
          <Facts values={[[ "Parallel tasks", plan.policy.parallelism ], [ "Read attempts", plan.policy.attempts ], [ "Budget", cost(plan.policy.budgetMicros) ],
            [ "Deadline", duration(plan.policy.deadlineMs) ], [ "Reliability target", percent(plan.policy.target) ]]} />
          {value.cutoff && <CutoffSource data={data} version={value} />}
          {value.state === "testing" && <TestAccess version={value} data={data} edit={edit} />}
          {(published || value.state === "testing") && value.evaluationId && <CloudLink className="ref" href={"/evaluations?report=" + value.evaluationId}>View release evidence</CloudLink>}
          {edit && published && <form id="start-project" className="cloud-form" onSubmit={(e) => { e.preventDefault(); void launch(); }}>
            <InputGroup label="Project input" description={guest&&plan.tasks.every(t=>t.timed)&&plan.tasks.filter(t=>t.timed?.kind==="review"&&t.timed.program).length===1?
              'Optional sample durations as JSON, keyed by setting. Blank uses the shortest durations.':
              plan.tasks.every(t=>t.signal)&&plan.tasks.filter(t=>t.signal?.kind==="review").length===1?
              guest?"Optional JSON of sample readings. Simulated collectors use the middle of each omitted range.":"Project reference only. Collectors and controllers receive a scoped assignment without this text.":
              value.turns?guest?"Optional sample requests, one letter per turn. Use ? for any stream. Dispatcher choices follow the policy.":"Give intake a reference to the requests. The dispatcher receives the observed prefix only.":"Shared with workers on this project. Include only the context they need."}>
              <Textarea density="compact" autoFocus={params.has("launch")} maxLength={16384} value={input} rows={4} placeholder="Objective, constraints or a reference…" onChange={(e) => setInput(e.target.value)} />
            </InputGroup>
            {guest&&plan.tasks.every(t=>t.signal)&&plan.tasks.filter(t=>t.signal?.kind==="review").length===1&&
              <Action type="button" onClick={()=>setInput(JSON.stringify(Object.fromEntries(plan.tasks.flatMap(t=>t.signal?.kind==="collect"?[[t.signal.path,t.signal.hi]]:[]))))}>Use upper bounds</Action>}
            {guest&&params.get("network")==="plants"&&<small>Leave input blank for four sample orders. Start the project and select Turns to follow each press.</small>}
            {dispatchInput?.(id) && <small>Sample shipment · Enter the forecast in JSON. Only simulated workers handle it.</small>}
            <ProjectRules plan={plan} input={input} onExample={setInput} />
            {guest && plan.tasks.some((t) => t.routes && !t.rule && !t.measurement) && <small>{plan.tasks.some(t=>t.toolkit)?
              "To select a route, enter its name. The sample uses the first route by default.": "In this sample, include a route name in the input to choose it. Without a match the team uses “unclear” or the first route."}</small>}
            {original&&<small>Starting here uses the published version. Draft and publish your new plan to apply it.</small>}
            <Action type="submit" primary disabled={!!busy}>{busy === "launch" ? "Starting…" : original?"Start original version":"Start project"}</Action>
          </form>}
          <Notice>{error}</Notice>
          {edit && !published && !value.testing && <EvaluateForm version={id} />}
          {published && <OperateHandoff version={value} sample={guest} />}
          {edit && (published || value.testing) && <details><summary>Evaluate again</summary><EvaluateForm version={id} /></details>}
          {edit && (published || value.testing) && (retiring ? <>
            <p>Retire this version? It will stop accepting projects. Active projects keep their current version.</p>
            <div className="cloud-actions"><Action onClick={() => setRetiring(false)}>{value.testing ? "Keep test access" : "Keep published"}</Action>
              <Action danger disabled={!!busy} onClick={() => void submit("review", { version: id, decision: "retire" })}>Confirm retirement</Action></div>
          </> : <SurfaceButton type="button" surface="link" onClick={() => setRetiring(true)}>Retire version</SurfaceButton>)}
        </>}
      </div>
    </div>
  </>;
}
