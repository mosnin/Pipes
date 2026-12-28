"use client";

import { canReviewSignals } from "@/domain/cloud/signals/protocol";
import { TimedDetail,TimedForm } from "./timed/form";
import { canReviewTimed } from "@/domain/cloud/timed/protocol";
import { SignalForm, SignalReview } from "./signal-round";
import {requiresBegin} from "@/domain/cloud/providers/check";
import { inputsFor } from "@/domain/cloud/plan";

import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { useEffect, useRef, useState } from "react";
import type { ProjectInfo } from "@/domain/cloud/projects";
import { canReviewTurns,turnSequence,turnOwner } from "@/domain/cloud/turns";
import { ApprovedOrder,TurnForm,TurnSource,TurnSummary } from "./turns";
import { eligibleDuty,type Command } from "@/domain/cloud/runtime";
import type { Task } from "@/domain/cloud/plan";
import { Add } from "@/components/ui/icon";
import { EvidenceReading,MeasurementForm,MeasurementSource } from "./measurements";
import { PlacementSource, ReviewSource } from "./review-origin";
import { useAction, useCloud, useRecord, type ProjectDetail } from "./data";
import { ProjectSharing } from "./directory";
import { Assessment } from "./outcomes";
import { PlanGraph, TaskDetail } from "./plan-graph";
import { Action, canEdit, CloudLink, CloudTitle, cost, Facts, Filter, InputGroup, Jump, Loading, Measures, Modes, Notice, Progress, Quiet, Refresh, Section, short, State, time } from "./ui";

export function ProjectTable({ entries }: { entries: ProjectInfo[] }) {
  return <div className="cloud-table">
    <table><thead><tr><th>Project</th><th>State</th><th>Progress</th><th>Next action</th><th>Spent</th><th>Updated</th></tr></thead>
      <tbody>{entries.map((p) => <tr key={p.id}>
        <td><CloudLink href={"/projects/" + p.id}>{p.name}</CloudLink><small className="summary">{short(p.id)}</small></td>
        <td><State value={p.state} /></td><td><Progress value={p.completed} total={p.total - (p.skipped ?? 0)} label="Tasks completed" />{p.skipped && <small>{p.skipped} skipped</small>}</td>
        <td>{p.state !== "running" ? p.reason || "No dispatch" : p.uncertain.length ? "Reconcile action" : p.reviews.length ? p.reviews.length + " to review" :
          p.ready.length ? p.ready.length + " ready" : p.active + " in progress"}</td>
        <td>{cost(p.spent)}</td><td>{time(p.updatedAt)}</td>
      </tr>)}</tbody></table>
  </div>;
}

export function ProjectsView() {
  const { route, go, params } = useCloud();
  const id = route.split("/")[2];
  const query = useRecord("overview");
  const project = useRecord("project", id);
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState(params.get("review") ? "review" : "all");
  const [newProject, setNewProject] = useState(false);
  const data = query.data;
  if (!data) return <Loading error={query.error} retry={query.mutate} />;
  if (id) return project.data ? <ProjectWorkspace key={id} data={project.data} edit={canEdit(data.workspace.role)} /> : <Loading error={project.error} retry={project.mutate} />;
  const list = data.projects.filter((p) => (p.name + " " + p.id).toLowerCase().includes(filter.toLowerCase()) &&
    (status === "all" || (status === "review" ? (p.reviews.length || p.uncertain.length) && p.state === "running" : p.state === status)));
  const available = data.versions.filter((v) => v.state === "published");
  return <>
    <CloudTitle title="Projects" subline="Track work from a published system across agents and reviewers.">
      <Jump href="/evaluations?view=answers">Answer tests</Jump>
      <Jump href="/agents">Connect agents</Jump>
      {canEdit(data.workspace.role) && <Action primary onClick={() => available.length ? setNewProject(!newProject) : go("/systems")}><Add />{available.length ? "Start project" : "Choose a system"}</Action>}
    </CloudTitle>
    {newProject && <Section title="Choose a published version" actions={<Action onClick={() => setNewProject(false)}>Cancel</Action>}>
      {available.map((v) => <div className="cloud-bar" key={v.id}>
        <span>{v.name} <code className="quiet">{short(v.id)}</code></span>
        <small>{v.count} tasks / {cost(v.policy.budgetMicros)} limit</small>
        <Jump href={"/systems?version=" + v.id + "&launch=1"}>Set input</Jump>
      </div>)}
    </Section>}
    <div className="cloud-bar">
      <Filter label="Filter projects" value={filter} change={setFilter} />
      <div className="cloud-actions"><Modes label="Project status" value={status} onSelect={setStatus}
        choices={[[ "all", "All" ], [ "running", "Running" ], [ "review", "Needs review" ], [ "completed", "Completed" ], [ "failed", "Failed" ]]} />
        <Refresh run={query.mutate} /></div>
    </div>
    {list.length ? <ProjectTable entries={list} /> : <Section title="Projects">
      <Quiet>{data.projects.length ? "No projects match your filters." : "No projects have started. Publish a system to make it available here."}</Quiet>
    </Section>}
  </>;
}

function useNow() {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const refresh = () => setAt(Date.now());
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, []);
  return at;
}

type CommandHandler = (command: Command) => Promise<void>;
function WorkPanel({ data, task, state, act, busy, edit,step }: {
  step?:()=>Promise<void>;
  data: ProjectDetail; task: Task; state: string; act: CommandHandler; busy: boolean; edit: boolean;
}) {
  const { actor,guest } = useCloud();
  const { project, info, plan } = data;
  const sequence=turnSequence(plan,task);
  const hide=!!task.timed||!!task.signal||sequence&&task.turn&&turnOwner(sequence.table,task.turn.step)==="dispatcher";
  const eligible=eligibleDuty(project,plan,task,{type:"user",id:actor});
  const independent=canReviewTurns(plan,project,task,actor)&&canReviewSignals(plan,project,task,actor)&&canReviewTimed(plan,project,task,actor);
  const item = project.work[task.id];
  const [result, setResult] = useState("");
  const [route, setRoute] = useState("");
  const inputs = inputsFor(task).filter((key) => project.work[key].phase !== "skipped");
  const [dollars, setDollars] = useState("0");
  const unstarted=requiresBegin(task)&&item.begunAt===undefined;
  const [outcome, setOutcome] = useState<"confirmed" | "not_performed" | "failed">(unstarted?"not_performed":"confirmed");
  const at = useNow();
  const remaining = Math.max(0, Math.ceil(((item.until ?? at) - at) / 1000));
  const expired = !!item.until && !remaining;
  const open = ["running", "paused"].includes(project.state);
  const running = project.state === "running";
  const mine = item.holder === "user:" + actor;
  const current=mine&&state==="leased"&&!expired;
  const needsReport=current&&!unstarted;
  const taskId = task.id;
  const attempt = item.attempt;
  const costMicros = Math.round(Number(dollars) * 1e6);
  const invalid = !result.trim() || !dollars || costMicros < 0 || costMicros > task.costMicros || !Number.isSafeInteger(costMicros);
  const needsRoute = !!task.routes && !task.routes.includes(route);
  const submit = (success: boolean) => {
    if (state === "review") return act({ op: "decide", taskId, approve: success, result });
    if (state === "uncertain") return act({ op: "reconcile", taskId, attempt, result, costMicros: outcome === "not_performed" ? 0 : costMicros, outcome });
    return act({ op: "report", taskId, attempt, costMicros, result, success, ...(task.routes && success ? { route } : {}) });
  };
  return <>
    <TaskDetail task={task} />
    <Facts values={[[ "State", <State key="state" value={expired ? "expired" : state} /> ], [ "Attempt", item.attempt ],
      [ "Cost limit", cost(task.costMicros) ], [ "Charged", cost(item.charged) ]]} />
    {item.connection&&<div><small>Last connection check · {item.connection.stage}</small>
      <p><State value={item.connection.status==="available"?"passed":"hold"} label={item.connection.status}/> · {time(item.connection.at)}</p>
      {item.begunAt!==undefined&&<small>Started {time(item.begunAt)}. Keep the original receipt.</small>}</div>}
    {task.voteLimit && <div><small>Decision rule</small><p>{Math.ceil(task.voteLimit / 2)} of {task.voteLimit} votes · {item.votes?.length ?? 0} received</p>
      {item.votes && (item.route || item.phase === "failed") && <small>{item.votes.join(" / ")}</small>}</div>}
    {item.joinedFrom && <div><small>Result from</small><p>{plan.tasks.find(t=>t.id===item.joinedFrom)?.title}</p></div>}
    {item.route && <div><small>Selected route</small><p>{item.route}</p></div>}
    {item.phase === "skipped" && <small>Outside the selected path. No work or charge was recorded.</small>}
    {item.holder && <small>Assigned to {mine ? "you" : item.holder}</small>}
    {item.phase === "leased" && item.until && <small>{remaining ? "Lease expires in " + remaining + " s" : "Lease expired. Sync to recover."}</small>}
    {!hide && project.input && <div><small>Project input</small><p className="whitespace-pre-wrap">{project.input}</p></div>}
    {sequence && !task.turn && <TurnSummary {...{plan,project,task}}/>}
    {!hide && (!sequence||task.turn) && !item.joinedFrom && inputs.length > 0 && <details open={state === "review"}>
      <summary>Upstream results ({inputs.length})</summary>
      <div className="grid gap-3">{inputs.map((key) => {
        const upstream=plan.tasks.find(t=>t.id===key)!;
        if(upstream.kind==="merge"&&project.work[key].phase==="done"&&turnSequence(plan,upstream))
          return <ApprovedOrder key={key} plan={plan} task={upstream} project={project} hierarchy={data.hierarchy}/>;
        return <div key={key}><small>{upstream.title}</small><EvidenceReading work={project.work[key]}/></div>;
      })}</div>
    </details>}
    {task.signal&&<SignalReview {...{plan,project,task}}/>}
    {task.timed&&<TimedDetail {...{plan,project,task}}/>}
    {!task.timed&&!task.signal&&(!sequence || task.kind==="approval" || task.turn && !item.turn) && item.result && <div><small>Last result</small><EvidenceReading work={item}/></div>}
    {item.turn&&<div><small>Recorded stream</small><p>{"ABCD"[item.turn.lane]} · {item.turn.evidence}</p></div>}
    {item.runId && <Jump href={"/runs/" + item.runId}>Open workflow run</Jump>}
    {open && edit && <>
      {running && state === "ready" && <>
        {task.effect === "external" && <Notice role="status">This task can change another system. Check previous receipts before acting.</Notice>}
        {step&&<Action disabled={busy || info.active>=plan.policy.parallelism || info.remaining<task.costMicros}
          onClick={step}>{task.timed||task.signal?"Simulate this task":"Simulate this turn"}</Action>}
        {!eligible && <Notice role="status">This task needs another identity. {guest?"Use Simulate team to continue.":"Ask another worker to claim it."}</Notice>}
        <Action primary disabled={!eligible || busy || info.active >= plan.policy.parallelism || info.remaining < task.costMicros}
          onClick={() => act({ op: "claim", taskId, leaseSeconds: 300, ...(task.timed?{timed:true,readOnly:true}:{}), ...(task.signal?{signal:true}:{}), ...(task.turn?{turn:true}:{}), ...(task.measurement?{measurement:true}:{}) })}>{task.kind === "workflow" ? "Start pinned workflow" : unstarted?"Reserve task":"Claim task"}</Action>
        {info.active >= plan.policy.parallelism && <small>All execution slots are occupied.</small>}
      </>}
      {current&&unstarted&&<>
        <Notice role="status">Reservation only. {guest?"Check before simulating delivery. No message will be sent.":"Check access immediately before acting. This step does not contact the recipient."}</Notice>
        <Action primary disabled={busy||!running} onClick={()=>act({op:"begin",taskId,attempt})}>Check and begin</Action>
      </>}
      {state==="review"&&!independent&&<Notice role="status">{guest?"You played a worker. This sample decision will use the separate reviewer role.":task.timed?"Ask a person who did not collect evidence for this handoff.":task.signal?"Ask a person who did not work on this signal round to review it.":"Ask a person who did not claim a turn to review this order."}</Notice>}
      {task.timed?(needsReport||running&&state==="review"&&(independent||guest))?<TimedForm {...{plan,project,task,act,busy,running}}/>:null:
      needsReport&&task.signal?<SignalForm {...{plan,project,task,act,busy,running}}/>:
      needsReport&&task.turn?<TurnForm {...{plan,project,task,act,busy,running}}/>:needsReport && task.measurement?<MeasurementForm project={project} task={task} act={act} busy={busy} running={running}/>:
      (needsReport || (running && state === "review" && (independent||guest)) || state === "uncertain") &&
        <form className="cloud-form" onSubmit={(e) => { e.preventDefault(); if (!invalid && !needsRoute) void submit(true); }}>
          {state === "uncertain" && <InputGroup label="Verified outcome" description="Only return a task to the queue after verifying that the action never happened.">
            <Select size="sm" aria-label="Outcome" value={outcome} onValueChange={(choice) => setOutcome(choice as typeof outcome)}
        options={[
          { value: "confirmed", label: "Confirmed by evidence", disabled:unstarted },
          { value: "not_performed", label: "Never performed" },
          { value: "failed", label: "Failed", disabled:unstarted }
        ]} />
          </InputGroup>}
          {task.routes && <InputGroup label="Select route">
            <Select size="sm" aria-label="Select route" placeholder="Choose a route" value={route} onValueChange={setRoute}
              options={task.routes.map((value) => ({ value, label: value }))} />
          </InputGroup>}
          <InputGroup label={state === "review" ? "Decision notes" : "Result or evidence"}><Textarea density="compact" required maxLength={2048} rows={4} value={result} onChange={(e) => setResult(e.target.value)} /></InputGroup>
          {state !== "review" && outcome !== "not_performed" && <InputGroup label="Actual cost (USD)">
            <Input density="compact" required type="number" min={0} max={task.costMicros / 1e6} step={0.000001} value={dollars} onChange={(e) => setDollars(e.target.value)} />
          </InputGroup>}
          <div className="cloud-actions">
            <Action primary type="submit" disabled={busy || invalid || needsRoute}>{state === "review" ? "Approve" : state === "uncertain" ? "Reconcile" : "Complete task"}</Action>
            {state !== "uncertain" && <Action disabled={busy || invalid} onClick={() => submit(false)}>{state === "review" ? "Reject" : "Report failure"}</Action>}
            {needsReport && running && <Action disabled={busy} onClick={() => act({ op: "renew", taskId, attempt, leaseSeconds: 300 })}>Renew lease</Action>}
          </div>
        </form>}
    </>}
  </>;
}

function ProjectWorkspace({ data, edit }: { data: ProjectDetail; edit: boolean }) {
  const { submit, error, busy } = useAction();
  const { info, project, plan, events } = data;
  const { params, guest,sampleTurn } = useCloud();
  const [stepping,advance]=useState(false);
  const [sharing, setSharing] = useState(params.has("sharing") || params.has("slot"));
  const linked = project.sharing?.enabled && String(project.sharing.generation) === params.get("grant") ?
    plan.tasks[Number(params.get("slot")) - 1] : undefined;
  const [choice, select] = useState(params.get("task") ?? linked?.id ?? "");
  const panel=useRef<HTMLDivElement>(null);
  function choose(id:string,focusInspector=true) {
    select(id);
    if(!focusInspector)return;
    requestAnimationFrame(()=>{
      const target=panel.current;
      if(target && getComputedStyle(target).gridRowStart==="1") {
        target.focus({preventScroll:true});
        target.scrollIntoView({block:"start"});
      }
    });
  }
  const [cancel, setCancel] = useState(false);
  const [message, setMessage] = useState("");
  const running = project.state === "running";
  const open = running || project.state === "paused";
  const states = Object.fromEntries(plan.tasks.map((task) => [task.id, info.ready.includes(task.id) ? "ready" : info.reviews.includes(task.id) ? "review" : project.work[task.id].phase]));
  const focus = info.uncertain[0] ?? plan.tasks.find(t=>["failed","rejected"].includes(states[t.id]))?.id ?? info.reviews[0] ?? plan.tasks.find((t) => states[t.id] === "leased")?.id ?? info.ready[0] ?? plan.tasks.find((t) => states[t.id] === "waiting")?.id;
  const task = plan.tasks.find((t) => t.id === choice) ?? plan.tasks.find((t) => t.id === focus) ?? plan.tasks.at(-1)!;
  const step=sampleTurn&&guest&&(task.turn||task.signal||task.timed)?async()=>{
    if(stepping)return;
    advance(true);
    try{
      await sampleTurn(project.id,task.id);
      if(task.signal||task.timed){choose("");return;}
      const sequence=turnSequence(plan,task)!;
      choose(sequence.tasks[task.turn!.step]?.id??sequence.review.id);
    }finally{advance(false);}
  }:undefined;
  const act = async (command: Command) => {
    setMessage("");
    const value = await submit("command", { project: project.id, command });
    if (!value) return;
    if (["decide", "report", "reconcile"].includes(command.op)) choose("");
    if(value.reservation)choose(value.reservation.taskId);
    if(value.change.type==="connection_hold"){
      if(value.change.taskId)choose(value.change.taskId);
      setMessage("Held. The workspace connection is "+value.change.connection?.status+". Check access before retrying.");
    }
    if (value.work) choose(value.work.taskId);
    if (value.change.type === "busy" || value.change.type === "idle") setMessage("No capacity or eligible task is available.");
    if (command.op === "sync") setMessage("Updated leases and linked runs.");
  };
  return <>
    <CloudTitle title={project.name} subline={<><State value={project.state} /> / Project <code>{short(project.id)}</code> / Version <CloudLink className="ref" href={"/systems?version=" + project.version}>{short(project.version)}</CloudLink></>}>
      {project.trial && <Jump href={"/evaluations?benchmark=" + project.trial.benchmark}>Answer test</Jump>}
      <Jump href="/projects">All projects</Jump>
      {!guest && !project.trial && <Action aria-expanded={sharing} onClick={() => setSharing(!sharing)}>Admetos graph</Action>}
      {edit && open && <>
        <Action disabled={!!busy} onClick={() => act({ op: "sync" })}>Sync</Action>
        <Action disabled={!!busy} onClick={() => act({ op: running ? "pause" : "resume" })}>{running ? "Pause" : "Resume"}</Action>
        <Action disabled={!!busy} onClick={() => setCancel(!cancel)}>Cancel project</Action>
      </>}
    </CloudTitle>
    {cancel && open && <div className="cloud-bar">
      <span>This stops future dispatch. External actions already taken may still need reconciliation.</span>
      <div className="cloud-actions"><Action onClick={() => setCancel(false)}>Keep project</Action>
        <Action danger disabled={!!busy} onClick={() => act({ op: "cancel" })}>Confirm cancellation</Action></div>
    </div>}
    {(message || project.reason || error) && <div className="cloud-bar">
      <Notice role="status">{message || project.reason}</Notice><Notice>{error}</Notice>
    </div>}
    <Measures values={[[ "Completed", info.completed + " / " + (info.total - (info.skipped ?? 0)), info.skipped ? info.skipped + " skipped" : undefined ], [ "Active", info.active + " / " + plan.policy.parallelism ],
      [ "Spent", cost(info.spent), cost(info.reserved) + " reserved" ], [ "Budget left", cost(info.remaining) ], [ "Reviews", info.reviews.length ]]} />
    <div className="cloud-split project-workspace">
      <div>
        {!guest && !project.trial && sharing && <>
          {params.has("slot") && !linked && <Quiet>This task reference is no longer shared. Showing the project instead.</Quiet>}
          <ProjectSharing project={project.id} slot={plan.tasks.indexOf(task)} />
        </>}
        {data.placement && <PlacementSource version={project.version} review={data.placement} />}
        {data.turns && <TurnSource origin={data.turns}/>}
        {data.measuring && <MeasurementSource origin={data.measuring} plan={plan} project={project}/>}
        {data.reviewing && <ReviewSource origin={data.reviewing} />}
        <PlanGraph pool={data.pool} editObservers={edit} inspectConnections={edit} connectionView={params.get("view")==="connections"} hierarchy={data.hierarchy} {...{ plan, states, project, choose }} selected={task.id} />
        <Section title="Activity" actions={<small>Revision {project.rev} / Deadline {time(info.deadline)}</small>}>
          <div className="cloud-table"><table><thead><tr><th>Change</th><th>Task</th><th>Actor</th><th>Time</th></tr></thead>
            <tbody>{events.flatMap((event) => event.changes.map((c, i) => <tr key={event.rev + "-" + i}>
              <td>{c.type.replaceAll("_", " ")}{c.connection&&<small className="block">{c.connection.toolkit} · {c.connection.stage} · {c.connection.status}</small>}</td>
              <td>{c.taskId ? <SurfaceButton type="button" surface="link" onClick={() => choose(c.taskId!)}>{plan.tasks.find((t) => t.id === c.taskId)?.title ?? c.taskId}</SurfaceButton> : "Project"}</td>
              <td title={event.actor}>{event.actorType} / {short(event.actor)}</td><td>{time(event.at)}</td>
            </tr>))}</tbody></table></div>
        </Section>
      </div>
      <div className="cloud-panel" ref={panel} tabIndex={-1} role="region" aria-label="Selected task">
        <WorkPanel key={task.id + ":" + project.work[task.id].attempt + ":" + states[task.id]} data={data} task={task}
          state={states[task.id]} act={act} busy={!!busy||stepping} edit={edit} step={step} />
        <Assessment project={project} edit={edit} busy={!!busy} act={act} />
      </div>
    </div>
  </>;
}
