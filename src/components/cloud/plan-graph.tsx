"use client";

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
  choose: (task: string) => void;
  project?: Project;
  states?: Record<string, string>;
  onAdd?: () => void;
};
export function taskType(t: Task) {
  return t.kind === "approval" ? "Human review" : t.kind === "workflow" ? "Workflow" : t.effect === "external" ? "External action" : t.role;
}

export function PlanGraph({ plan, selected, choose, project, states, onAdd }: Props) {
  const area = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"graph" | "list">("graph");
  const [scale, setScale] = useState(1);
  const [width, setWidth] = useState(800);
  const rows = useMemo(() => levels(plan), [plan]);
  const maxWidth = Math.max(...rows.map((row) => row.length));
  const critical = Math.max(...rankTasks(plan).values());
  const horizontal = rows.length * 200 <= width && maxWidth < 7 && rows.length >= 3;
  const narrow = width < 460;
  const card = horizontal ? Math.min(192, Math.floor((width - 40 + 48) / rows.length - 48))
    : narrow ? Math.min(174, Math.max(134, Math.floor((width - 36) / 2))) : 190;
  const height = 72;
  const gap = narrow ? 12 : 25;
  const w = horizontal ? 40 + rows.length * (card + 48) - 48 : 24 + maxWidth * (card + gap) - gap;
  const h = horizontal ? 48 + maxWidth * (height + 32) - 32 : 52 + rows.length * (height + 36) - 36;
  const positions = new Map(rows.flatMap((row, i) => row.map((task, k) => {
    const shift = k - (row.length - 1) / 2;
    return [task.id, {
      x: horizontal ? 20 + i * (card + 48) : (w - card) / 2 + shift * (card + gap),
      y: horizontal ? (h - height) / 2 + shift * (height + 32) : 26 + i * (height + 36)
    }] as const;
  })));
  const draw = (source: string, target: string) => {
    const a = positions.get(source)!;
    const b = positions.get(target)!;
    if (horizontal) {
      const x = a.x + card, y = a.y + height / 2, end = b.y + height / 2;
      return "M" + x + " " + y + " C" + (x + 26) + " " + y + " " + (b.x - 26) + " " + end + " " + b.x + " " + end;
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
  return <div className="plan-graph" ref={area}>
    <div className="cloud-bar">
      <Modes label="Dependency view" value={mode} onSelect={setMode} choices={[[ "graph", "Graph" ], [ "list", "Tasks" ]]} />
      <div className="cloud-actions">
        {mode === "graph" && <>
          <Action aria-label="Zoom out" disabled={scale <= 0.4} onClick={() => setScale(Math.max(0.4, scale - 0.15))}><Subtract /></Action>
          <SurfaceButton type="button" surface="zoom" title="Reset zoom" aria-label="Reset zoom" onClick={() => setScale(1)}>{Math.round(scale * 100)}%</SurfaceButton>
          <Action aria-label="Zoom in" disabled={scale >= 1.6} onClick={() => setScale(Math.min(1.6, scale + 0.15))}><Add /></Action>
        </>}
        {onAdd && <Action onClick={onAdd}>Add task</Action>}
      </div>
    </div>
    {mode === "graph" ?
      <div className="plan-viewport" tabIndex={0} role="region" aria-label="Task dependencies">
        <div className="plan-size" style={{ width: w * scale, height: h * scale }}>
          <div className="plan-layout" style={{ width: w, height: h, transform: "scale(" + scale + ")" }}>
            <svg viewBox={"0 0 " + w + " " + h} width={w} height={h} aria-hidden>
              {plan.tasks.flatMap((task) => task.needs.map((id) => <path key={id + "." + task.id}
                className={id === selected || task.id === selected ? "active" : undefined} d={draw(id, task.id)} />))}
            </svg>
            {plan.tasks.map((task) => {
              const pos = positions.get(task.id)!;
              const state = stateFor(task);
              return <SurfaceButton type="button" key={task.id} onClick={() => pick(task.id)} title={task.title + " / " + (task.needs.join(", ") || "Starts immediately")}
                aria-pressed={selected === task.id} surface="task" data-kind={task.effect === "external" ? "external" : task.kind}
                style={{ left: pos.x, top: pos.y, width: card, height }}>
                <span><i aria-hidden /><span className="truncate">{taskType(task)}</span>{state && <State value={state} />}</span>
                <b>{task.title}</b>
              </SurfaceButton>;
            })}
          </div>
        </div>
      </div>
      : <div className="cloud-table">
        <table><thead><tr><th>Task</th><th>Performer</th><th>Needs</th><th>{project ? "Status" : "Cost cap"}</th></tr></thead>
          <tbody>{plan.tasks.map((t) => <tr key={t.id} data-selected={t.id === selected}>
            <td><SurfaceButton type="button" surface="link" onClick={() => pick(t.id)}>{t.title}</SurfaceButton><small className="summary">{t.id}</small></td>
            <td>{taskType(t)}</td><td>{t.needs.join(", ") || "None"}</td>
            <td>{project ? <State value={stateFor(t)!} /> : cost(t.costMicros)}</td></tr>)}</tbody></table>
      </div>}
    <div className="cloud-bar"><small>{plan.tasks.length} tasks / {rows.length} stages</small><small>Critical path {duration(critical)}</small></div>
    {onAdd && <Quiet>Select a task to edit its inputs, limits and dependencies.</Quiet>}
  </div>;
}

export function TaskDetail({ task }: { task: Task }) {
  return <div className="grid gap-3">
    <div><small>{taskType(task)} / {task.id}</small><h2>{task.title}</h2></div>
    {task.instructions && task.instructions !== task.title && <p className="whitespace-pre-line">{task.instructions}</p>}
    {task.doneWhen && <p><small className="block">Acceptance criteria</small>{task.doneWhen}</p>}
    {task.skills.length > 0 && <p><small className="block">Skills</small>{task.skills.join(", ")}</p>}
  </div>;
}
