"use client";

import {ObserverPanel} from "./timed/observer";
import {TimedLedger} from "./timed/timeline";
import {SignalLedger} from "./signal-round";
import {Connections} from "./connections";
import {measurementLayout} from "@/domain/cloud/measurement-layout";
import {SharedPool} from "./pool/view";
import type {Reservation} from "@/domain/cloud/reservations/draft";
import {turnSequence} from "@/domain/cloud/turns";
import {TurnLedger} from "./turns";
import {MeasurementRequest} from "./measurements";

import type { Hierarchy } from "@/domain/cloud/hierarchy";
import { FeedbackView } from "./feedback-view";
import { feedbackScopes } from "@/domain/cloud/feedback-log";
import { EnvelopeCheck } from "./envelope";
import { SystemLevels } from "./system-levels";
import { describeRule, shortRule } from "./field-rule";
import { matchingPath, pathsOf, type Decision } from "@/domain/cloud/paths";
import { Select } from "@/components/ui/select";
import { SurfaceButton } from "@/components/ui/button";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Plan, Task } from "@/domain/cloud/plan";
import type { Project } from "@/domain/cloud/runtime";
import { rankTasks } from "@/domain/cloud/plan";
import { Action, Modes, State, duration, cost, Quiet } from "./ui";
import { Add, Subtract } from "@/components/ui/icon";

function levels(plan: Plan) {
  const depth = new Map<string, number>();
  const rows: Task[][] = [];
  for (const t of plan.tasks) {
    const rank = t.needs.length ? Math.max(...t.needs.map((id) => depth.get(id)!)) + 1 : 0;
    depth.set(t.id, rank);
    (rows[rank] ??= []).push(t);
  }
  return rows;
}

type Props = {
  plan: Plan;
  selected?: string;
  initialTask?: string;
  choose: (task: string, focusInspector?:boolean) => void;
  editObservers?:boolean;
  project?: Project;
  hierarchy?: Hierarchy;
  version?: string;
  limits?: boolean;
  inspectConnections?: boolean;
  connectionView?: boolean;
  pool?:Reservation;
  examplePool?:boolean;
  editPool?:boolean;
  poolView?:boolean;
  onPoolChange?:(on:boolean)=>void;
  probe?: Decision;
  states?: Record<string, string>;
  onAdd?: () => void;
};
export function taskType(t: Task) {
  return t.kind==="merge"?"Result merge":t.kind === "rule" ? "Field rule" : t.kind === "approval" ? "Human review" : t.kind === "workflow" ? "Workflow" : t.effect === "external" ? "External action" : t.role;
}

export function PlanGraph({ plan, selected, initialTask, choose, project, editObservers, hierarchy, version, limits, inspectConnections,connectionView,states, onAdd, probe,pool,examplePool,editPool,poolView,onPoolChange }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const feedback = feedbackScopes(hierarchy).length>0;
  const turns=plan.tasks.some(t=>t.turn?.table);
  const coordinated=plan.tasks.some(t=>t.turn?.agreement);
  const showPool=turns&&!!(coordinated||pool||(!project&&version));
  const checkedVersion=project?.version??version;
  const connections=inspectConnections&&checkedVersion&&plan.tasks.some(t=>t.toolkit);
  const signals=plan.tasks.some(t=>t.signal?.kind==="review");
  const timed=plan.tasks.some(t=>t.timed);
  type Tab = "orders"|"timed"|"signals"|"connections"|"pool" | "turns" | "feedback" | "graph" | "list" | "levels" | "matrix" | "limits";
  const choices: [Tab,string][] = hierarchy ? [["levels","Structure"],["matrix","Matrix"],["graph","Graph"],["list","Tasks"]] : [["graph","Graph"],["list","Tasks"]];
  if(showPool)choices.unshift(["pool",coordinated?"Coordination":"Shared pool"]);
  if(turns)choices.unshift(["turns","Turns"]);
  if (feedback) choices.unshift(["feedback","Feedback"]);
  if(signals)choices.unshift(["signals","Signals"]);
  if(timed&&project)choices.unshift(["orders","Observers"]);
  if(timed)choices.unshift(["timed","Handoff"]);
  if(connections)choices.push(["connections","Connections"]);
  if(!project) choices.push(["limits","Limits"]);
  const [mode, setMode] = useState<Tab>(connections&&connectionView?"connections":initialTask && initialTask===selected && !project ? (hierarchy ? "levels" : "graph") : showPool&&(poolView||pool||coordinated)?"pool":limits && !project ? "limits" : feedback ? "feedback" : hierarchy?"levels":timed?"timed":signals?"signals":turns?"turns":"graph");
  const [opened,markOpened]=useState(mode==="pool");
  const changeView=(tab:Tab)=>{if(tab==="pool")markOpened(true);onPoolChange?.(tab==="pool");setMode(tab);};
  const [zoom, setScale] = useState<number | null>(null);
  const [manual, setPath] = useState({ key: "all", match: "" });
  const match = probe ? probe.task + "/" + probe.route : "";
  const pathKey = match === manual.match ? manual.key : probe ? "probe" : "all";
  const paths = useMemo(() => pathsOf(plan), [plan]);
  const selection = project || pathKey === "all" ? undefined
    : pathKey === "probe" && probe ? matchingPath(paths, probe) : paths[Number(pathKey)];
  const decisions = new Map(selection?.decisions.map(({ task, route }) => [task, route]));
  const skipped = new Set(project ? plan.tasks.filter((t) => project.work[t.id].phase === "skipped").map((t) => t.id) : selection?.skipped);
  const [width, setWidth] = useState(800);
  const rows = useMemo(() => levels(plan), [plan]);
  const maxWidth = Math.max(...rows.map((row) => row.length));
  const critical = Math.max(...rankTasks(plan).values());
  const tree=useMemo(()=>measurementLayout(plan,Math.max(265,Math.floor(width))),[plan,width]);
  const narrow = width < 460;
  // A short fan-in fits on a phone when the independent checks stack on
  // the left. Keep longer paths vertical and preserve route labels.
  const folded = width < 620 && rows.length <= 3 && rows.length >= 2 && maxWidth >= 3 && paths.length === 1;
  const horizontal = folded || (rows.length * 200 <= width && maxWidth < 7 && rows.length >= 3);
  const compact = folded || (narrow && paths.length > 1 && maxWidth === 3);
  const lane = folded ? 21 : 48, inset = folded ? 10 : 20, spacing = folded ? 11 : 32;
  const card = tree?.card ?? (folded ? Math.max(102, Math.min(176, Math.floor((width - inset*2 + lane) / rows.length) - lane)) : compact ? Math.max(116, Math.floor((width - 40) / 3)) : horizontal ? Math.min(192, Math.floor((width - 40 + 48) / rows.length - 48))
    : narrow ? Math.min(174, Math.max(134, Math.floor((width - 36) / 2))) : 190);
  const routed = paths.length > 1;
  const height = tree?.height ?? (folded ? 86 : compact ? 99 : routed ? 89 : 72);
  const gap = compact ? 8 : narrow ? 12 : 25;
  const w = tree?.w ?? (horizontal ? inset * 2 + rows.length * (card + lane) - lane : 24 + maxWidth * (card + gap) - gap);
  const h = tree?.h ?? (horizontal ? (folded ? 26 : 48) + maxWidth * (height + spacing) - spacing : 52 + rows.length * (height + 36) - 36);
  const fit = Math.min(1, Math.max(0.4, Math.floor(100 * width / w) / 100));
  const scale = zoom ?? (routed || folded ? fit : 1);
  const positions = tree?.positions ?? new Map(rows.flatMap((row, i) => row.map((task, k) => {
    const shift = k - (row.length - 1) / 2;
    return [task.id, {
      x: horizontal ? inset + i * (card + lane) : (w - card) / 2 + shift * (card + gap),
      y: horizontal ? (h - height) / 2 + shift * (height + spacing) : 26 + i * (height + 36)
    }] as const;
  })));
  const draw = (source: string, target: string) => {
    if(tree)return tree.edge(source,target);
    const a = positions.get(source)!;
    const b = positions.get(target)!;
    if (horizontal) {
      const x = a.x + card, y = a.y + height / 2, end = b.y + height / 2;
      return "M" + x + " " + y + " C" + (x + lane * .54) + " " + y + " " + (b.x - lane * .54) + " " + end + " " + b.x + " " + end;
    }
    const x = a.x + card / 2, y = a.y + height, end = b.x + card / 2;
    if (b.y - y > 42) {
      const side = x < w / 2 ? 5 : w - 5;
      return "M" + x + " " + y + " v14 H" + side + " V" + (b.y - 14) + " H" + end + " V" + b.y;
    }
    return "M" + x + " " + y + " C" + x + " " + (y + 20) + " " + end + " " + (b.y - 20) + " " + end + " " + b.y;
  };
  useEffect(() => {
    if (!area.current || !window.ResizeObserver) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(area.current);
    return () => observer.disconnect();
  }, []);
  const pick = (id: string) => {
    choose(id);
    if (width < 600) requestAnimationFrame(() => area.current?.closest(".cloud-split")?.querySelector(".cloud-panel")?.scrollIntoView({ block: "nearest" }));
  };
  const stateFor = (task: Task) => states?.[task.id] ?? project?.work[task.id]?.phase;
  return <div className="plan-graph" data-connections={!!connections} ref={area}>
    <div className="cloud-bar">
      <Modes label="Dependency view" value={mode} onSelect={changeView} choices={choices} />
      {routed && !project && (mode==="graph" || mode==="list") && <div className="plan-path-select"><Select size="sm" variant="quiet" menuClassName="min-w-52" aria-label="Preview path"
          value={selection ? pathKey : "all"} onValueChange={(key) => setPath({ key, match })} options={[{ value: "all", label: "All " + paths.length + " paths" },
            ...(probe ? [{ value: "probe", label: "Input · " + probe.route }] : []),
            ...paths.map((p, i) => ({ value: String(i), label: (i + 1) + " / " + p.decisions.map((d) => d.route).join(" → ") }))]} /></div>}
      <div className="cloud-actions">
        {mode === "graph" && <>
          {w > width && <Action onClick={() => setScale(fit)}>Fit</Action>}
          <Action aria-label="Zoom out" disabled={scale <= 0.4} onClick={() => setScale(Math.max(0.4, scale - 0.15))}><Subtract /></Action>
          <SurfaceButton type="button" surface="zoom" title="Reset zoom" aria-label="Reset zoom" onClick={() => setScale(1)}>{Math.round(scale * 100)}%</SurfaceButton>
          <Action aria-label="Zoom in" disabled={scale >= 1.6} onClick={() => setScale(Math.min(1.6, scale + 0.15))}><Add /></Action>
        </>}
        {onAdd && <Action onClick={onAdd}>Add task</Action>}
      </div>
    </div>
    {showPool && opened&&<div hidden={mode!=="pool"}><SharedPool key={version??project?.id}
      {...{plan,hierarchy,version,project,pool,examplePool,editPool}}
      open={id=>{
        const row=plan.tasks.find(t=>t.id===id);
        const group=project&&row&&turnSequence(plan,row);
        const target=project&&group?(group.tasks.find(t=>!project.work[t.id]?.turn)??
          (project.work[group.output.id]?.phase==="done"?group.output:group.review)):undefined;
        choose(target?.id??id);changeView("turns");
      }}/></div>}
    {mode==="connections"&&connections&&checkedVersion?
      <Connections {...{plan,hierarchy,project,selected,pick}} version={checkedVersion}/>:
    mode==="orders"&&timed&&project?<ObserverPanel {...{plan,project,states,selected,hierarchy}} choose={id=>choose(id,false)} edit={!!editObservers}/>:
    mode==="timed"&&timed?<TimedLedger {...{plan,selected,pick,hierarchy,project,states}}/>:
    mode==="signals"&&signals?<SignalLedger {...{plan,selected,pick,hierarchy,project,states}}/>:
    mode==="pool"&&showPool?null:mode==="turns" && turns?<TurnLedger {...{plan,selected,pick,hierarchy,project,states}}/>: mode === "feedback" && hierarchy && feedback ? <FeedbackView {...{plan,hierarchy,version,project,pick}}/> : mode === "limits" && !project ? <EnvelopeCheck {...{plan,hierarchy,version,pick}} /> : hierarchy && (mode==="levels" || mode==="matrix") ? <SystemLevels {...{plan,hierarchy,project,selected,initialTask,pick,states}} matrix={mode==="matrix"} /> : mode === "graph" ?
      <div className="plan-viewport" tabIndex={0} role="region" aria-label="Task dependencies">
        <div className="plan-size" style={{ width: w * scale, height: h * scale }}>
          <div className="plan-layout" data-measurements={!!tree} style={{ width: w, height: h, transform: "scale(" + scale + ")" }}>
            <svg viewBox={"0 0 " + w + " " + h} width={w} height={h} aria-hidden>
              {plan.tasks.flatMap((task) => (tree && task.when ? [task.when.task] : task.needs).map((id) => <path key={id + "." + task.id}
                data-inactive={skipped.has(id) || skipped.has(task.id)} data-conditional={task.when?.task === id}
                className={id === selected || task.id === selected || (selection && !skipped.has(task.id) && !skipped.has(id)) ? "active" : undefined} d={draw(id, task.id)} />))}
            </svg>
            {plan.tasks.map((task) => {
              const pos = positions.get(task.id)!;
              const state = stateFor(task);
              const route = project?.work[task.id]?.route ?? decisions.get(task.id);
              const rule = task.rule ? shortRule(task.rule) : task.voteLimit ? (project ? (project.work[task.id]?.votes?.length ?? 0) + "/" + task.voteLimit + " votes"
                : Math.ceil(task.voteLimit / 2) + " of " + task.voteLimit + " votes") : "";
              const decision=project?.work[task.id]?.turn;
              const detail = task.turn ? (decision?"Stream "+"ABCD"[decision.lane]+" · "+decision.evidence:"Turn "+task.turn.step) : task.measurement ? (route?"Retained "+route.replaceAll("_",", M"):
                (task.when?"If "+task.when.route.replaceAll("_",", M")+" · ":"")+task.measurement.at+" "+task.measurement.timeUnit+" · "+task.measurement.cost+(task.measurement.cost===1?" credit":" credits")) :
                task.routes ? (route ? "Chose " + route : rule || task.routes.length + " routes") :
                task.when && tree ? "After " + plan.tasks.find(t=>t.id===task.when!.task)!.title.split(" · ")[0]+" · "+task.when.route.replaceAll("_",", M") :
                task.when ? "If " + task.when.route : task.merge ? "Merge 1 of " + task.merge.length : "";
              return <SurfaceButton type="button" key={task.id} onClick={() => pick(task.id)} title={task.title + " / " + (task.needs.join(", ") || "Starts immediately")}
                data-folded={folded} data-compact={compact} data-inactive={skipped.has(task.id)} aria-pressed={selected === task.id} surface="task" data-kind={task.effect === "external" ? "external" : task.kind}
                style={{ left: pos.x, top: pos.y, width: card, height }}>
                <span><i aria-hidden /><span className="truncate">{taskType(task)}</span>{state && <State value={state} />}</span>
                <b>{task.title}</b>
                {detail && <small className="block truncate">{detail}</small>}
              </SurfaceButton>;
            })}
          </div>
        </div>
      </div>
      : <div className="cloud-table">
        <table><thead><tr><th>Task</th><th>Performer</th><th>Needs</th><th>{project ? "Status" : "Cost cap"}</th></tr></thead>
          <tbody>{plan.tasks.map((t) => <tr key={t.id} data-selected={t.id === selected}>
            <td><SurfaceButton type="button" surface="link" onClick={() => pick(t.id)}>{t.title}</SurfaceButton><small className="summary">{t.id}</small></td>
            <td>{taskType(t)}{t.toolkit&&<small className="block">{t.toolkit}</small>}</td><td>{t.needs.join(", ") || "None"}
              {t.when && <small className="block">If {t.when.route}</small>}
              {t.merge && <small className="block">Merge one of {t.merge.length}</small>}
              {t.routes && <small className="block">{t.routes.join(" / ")}</small>}
              {t.voteLimit && <small className="block">{Math.ceil(t.voteLimit / 2)} of {t.voteLimit} votes</small>}</td>
            <td>{project ? <State value={stateFor(t)!} /> : skipped.has(t.id) ? "Skipped" : cost(t.costMicros)}</td></tr>)}</tbody></table>
      </div>}
    <div className="cloud-bar"><small>{plan.tasks.length} tasks / {rows.length} stages{skipped.size ? " / " + skipped.size + " skipped" : ""}</small>
      <small>{routed ? paths.length + " possible paths" : "Critical path " + duration(critical)}</small></div>
    {onAdd && <Quiet>Select a task to edit its inputs, limits and dependencies.</Quiet>}
  </div>;
}

export function TaskDetail({ task }: { task: Task }) {
  return <div className="grid gap-3">
    <div><small>{taskType(task)} / {task.id}</small><h2>{task.title}</h2></div>
    {task.toolkit&&<div><small>Workspace connection</small><p><code>{task.toolkit}</code> · {task.effect==="external"?"Reserve, then check before acting":"Check on claim and renewal"}</p></div>}
    {task.turn && <small>Turn {task.turn.step} · Read only · Requires evidence</small>}
    {task.measurement && <p>Use an independently reset trial with the specified settings. Supply a reading and its original evidence. Fabric1 determines the next task.</p>}
    {!task.measurement && task.instructions && task.instructions !== task.title && <p className="whitespace-pre-line">{task.instructions}</p>}
    {task.rule && <p><small className="block">Read from {task.rule.source || "project input"}</small>{describeRule(task.rule, task.routes!)}</p>}
    {task.guard && <p><small className="block">Required review · {task.guard.source}</small>Release only if {shortRule(task.guard)}. Otherwise stop.</p>}
    {task.turn&&<p>Intake and dispatch use separate identities. The reviewer must be independent of both.</p>}
    {!task.turn&&task.duties?.map(d=><p key={d.group}>Separate credentials · {d.side==="build"?"author":"reviewer"} for <code>{d.group}</code></p>)}
    {task.kind==="merge" && <p>Pass through the result of the completed branch. This step needs no worker and grants no approval.</p>}
    {task.measurement && <MeasurementRequest value={task.measurement}/>}
    {task.routes && !task.measurement && !task.rule && <p><small className="block">Choose one route</small>{task.routes.join(" / ")}</p>}
    {task.voteLimit && <p><small className="block">Decision rule</small>
      {Math.ceil(task.voteLimit / 2)} matching votes out of {task.voteLimit}. Stop if a majority becomes impossible.
      Each call can cost up to {cost(task.costMicros)}.</p>}
    {task.when && <p><small className="block">Run when</small>{task.when.task} chooses {task.when.route}</p>}
    {task.merge && (task.kind==="merge"?<details><summary>{task.merge.length} possible inputs</summary><small>{task.merge.join(" / ")}</small></details>:<p><small className="block">Use one active input</small>{task.merge.join(" / ")}</p>)}
    {task.doneWhen && <p><small className="block">Acceptance criteria</small>{task.doneWhen}</p>}
    {task.skills.length > 0 && <p><small className="block">Skills</small>{task.skills.join(", ")}</p>}
  </div>;
}
