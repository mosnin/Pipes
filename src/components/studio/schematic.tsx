"use client";

import { useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Add, Subtract } from "@/components/ui/icon";
import { schematic, wireLabels } from "@/domain/studio/routing";
import { join, type Part } from "@/domain/studio/format";
import { change } from "@/domain/studio/composition";
import type { Wire } from "@/domain/studio/assemble";
import { unitOf } from "@/domain/studio/evaluate";
import { ink, number, reading, terms, Tool, useSize, useStudio } from "./context";

const colors: Record<Part["kind"], number> = { system: 1, flow: 0, stock: 3, auxiliary: 0, agent: 2, cloud: 7, constant: 7 };
function PartGlyph({ kind }: { kind: Part["kind"] }) {
  switch (kind) {
    case "stock": return <path d="M-7-6h14v12h-14z M-4 3h8 M-4 0h8" />;
    case "flow": return <path d="M-7 -5L7 5V-5L-7 5Z M0 0v-7h4" />;
    case "agent": return <path d="M0 -7L7 0L0 7L-7 0Z M-3 0H3M0 -3V3" />;
    case "cloud": return <path d="M-5 4c-6-1-4-7 0-7c2-6 9-4 10 0c6 0 5 7 1 7Z" />;
    case "system": return <path d="M-7-5H7V5H-7Z M-4-5V5M4-5V5" />;
    case "constant": return <path d="M-6 4L0-6L6 4ZM-2 0h4" />;
    default: return <circle r={6} />;
  }
}
function tint(w: Wire) {
  return ink(w.kind === "material" ? 0 : w.kind === "control" ? 2 : w.kind === "evaluation" ? 4 : w.kind === "information" ? 3 : 1);
}
function short(v: string) { return v.length > 18 ? v.slice(0, 16) + "…" : v; }
type Drag = { x: number; y: number; left: number; top: number; id?: string };
export function Schematic() {
  const { a, scope, selected, select, enter, report, step, update, change: go } = useStudio();
  const holder = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const moved = useRef(false);
  const { w, h } = useSize(holder);
  const aspect = Math.round(w * 10 / Math.max(100, h)) / 10;
  const model = useMemo(() => schematic(scope, aspect, scope.definition.order), [scope, aspect]);
  const tags = useMemo(() => wireLabels(model, a.book.time.unit), [model, a.book.time.unit]);
  const [zoom, scale] = useState<number>();
  const [swap, stage] = useState("");
  const [arrange, move] = useState(false);
  const [hover, highlight] = useState("");
  const [labels, show] = useState(true);
  const uid = useId().replace(/[^a-z0-9]/gi, "");
  const chosen = hover || selected.wire || "";
  const hovered = scope.wires.find((l) => l.id === chosen);
  const factor = Math.min(w / model.width, h / model.height);
  const z = zoom ?? Math.max(w < 540 ? .8 : .69, Math.min(1.45, factor));
  const set = (v: number) => scale(Math.max(.15, Math.min(3, v)));
  function reorder(one: string, two: string) {
    if (one !== two) update(() => change(a.book, scope.definition.id, (d) => {
      d.order = model.nodes.map(({ node: { id } }) => id === one ? two : id === two ? one : id);
    }), "Schematic positions updated");
    stage("");
  }
  function open(id: string) {
    const key = join(scope.path, id);
    if (arrange) return swap ? reorder(swap, id) : stage(id);
    select(key);
  }
  function begin(e: PointerEvent<SVGSVGElement>) {
    const block = holder.current;
    if (!block || e.button !== 0) return;
    const id = (e.target as Element).closest("[data-device]")?.getAttribute("data-device");
    moved.current = false;
    drag.current = { x: e.clientX, y: e.clientY, left: block.scrollLeft, top: block.scrollTop, id: id || undefined };
  }
  function pan(e: PointerEvent<SVGSVGElement>) {
    const block = holder.current, start = drag.current;
    if (!block || !start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!moved.current && Math.hypot(dx, dy) < 4) return;
    moved.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (arrange && start.id) { stage(start.id); return; }
    block.scrollTo(start.left - dx, start.top - dy);
  }
  function finish(e: PointerEvent<SVGSVGElement>) {
    const start = drag.current;
    drag.current = null;
    if (!arrange || !moved.current || !start?.id) return;
    const other = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-device]")?.getAttribute("data-device");
    if (other && model.nodes.some((j) => j.node.id === other)) reorder(start.id, other);
  }
  if (!model.nodes.length) return <div className="st-empty"><strong>{scope.name}</strong>
    <SurfaceButton surface="primary" onClick={() => go("Build")}>Add a component</SurfaceButton></div>;
  return <div className="st-canvas">
    <div className="st-sheet" ref={holder}>
      <svg role="group" aria-label="System wiring" viewBox={"0 0 " + model.width + " " + model.height} width={z * model.width} height={z * model.height}
        onPointerDown={begin} onPointerMove={pan} onPointerUp={finish} onPointerCancel={() => { drag.current = null; }}>
        <defs><marker id={uid + "wire"} markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="userSpaceOnUse">
          <path d="M0 0L7 3.5 L0 7" fill="context-stroke" /></marker></defs>
        {model.lines.map(({ wire: l, points, from, to }) => {
          const active = chosen === l.id || (!chosen && [from, to].some((v) => selected.path === join(scope.path, v.node.id)));
          const line = points.map((p) => p.x + "," + p.y).join(" ");
          const c = tint(l);
          const tag = tags.get(l.id);
          return <g key={l.id} className="st-edge" role="button" tabIndex={0}
            aria-label={l.from + " to " + l.to} opacity={!active && chosen ? .32 : 1}
            onPointerEnter={() => highlight(l.id)} onPointerLeave={() => highlight("")}
            onClick={() => { if (!moved.current && !arrange) select(l.scope, l); }}
            onKeyDown={(e) => { if (e.key === "Enter") select(l.scope, l); }}>
            <polyline points={line} fill="none" stroke="var(--surface-canvas)" strokeWidth={6} />
            <polyline points={line} fill="none" stroke={c} strokeWidth={active ? 2.3 : l.kind === "material" ? 1.8 : 1.15}
              markerEnd={"url(#" + uid + "wire)"} strokeDasharray={l.delay ? "5 4" : l.initial ? "2 5" : undefined} />
            <polyline points={line} fill="none" stroke="transparent" strokeWidth={11} />
            <circle cx={points[0].x} cy={points[0].y} fill={c} r={2.6} />
            {labels && tag && <text x={tag.x} y={tag.y} textAnchor="middle" className="st-tag">{tag.text}</text>}
            <title>{l.from} → {l.to} · {l.label ?? tag?.text ?? l.kind}</title>
          </g>;
        })}
        {model.nodes.map(({ x, y, node: p }) => {
          const path = join(scope.path, p.id), system = a.scopes.get(path);
          const chosen = selected.path === path || swap === p.id;
          const color = ink(colors[p.kind]);
          const data = report?.run.series[path];
          return <g key={path} data-device={p.id} role="button" tabIndex={0} aria-label={"Inspect " + p.name}
            transform={"translate(" + x + " " + y + ")"} onClick={() => { if (!moved.current) open(p.id); }}
            onDoubleClick={() => { if (!arrange && system) enter(path); }}
            onKeyDown={(e) => { if (e.key === "Enter") open(p.id); }}>
            <rect x={-54} y={-25} width={108} height={50} rx={system ? 3 : 5} fill="var(--surface-canvas)"
              stroke={chosen ? "var(--text-primary)" : system ? "var(--text-tertiary)" : "var(--line-border)"} />
            <text y={-5} textAnchor="middle" className="st-device-name">{short(p.name)}</text>
            <g transform="translate(-39 11) scale(.72)" stroke={color} strokeWidth="1.65" fill="none" strokeLinejoin="round"><PartGlyph kind={p.kind} /></g>
            <text x={7} y={14} textAnchor="middle">{system ? system.ports.length + (system.ports.length === 1 ? " port" : " ports") :
              data ? short(reading(data[step], unitOf(a, path), true)) : terms[p.kind]}</text>
            {system && <g role="button" tabIndex={0} aria-label={"Open " + p.name}
              onClick={(e) => { e.stopPropagation(); if (!arrange) enter(path); }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); enter(path); } }}>
              <rect x={32} y={1} width={19} height={20} fill="transparent" />
              <path d="M39 7l4 4l-4 4" fill="none" stroke="var(--text-tertiary)" strokeWidth={1.4} />
            </g>}
            <title>{p.name + " · " + path}</title>
          </g>;
        })}
      </svg>
    </div>
    <div className="st-map-foot">
      <span className="st-clip">{arrange ? "Select two parts to swap" : hovered ?
        hovered.from + " → " + hovered.to + (report?.run.series[hovered.source] ? " · " + reading(report.run.series[hovered.source][step], unitOf(a, hovered.source), true) : "")
        : scope.wires.length + " local links"}</span>
      <div className="st-tools">
        <SurfaceButton onClick={() => { move(!arrange); stage(""); }} aria-pressed={arrange}>{arrange ? "Done" : "Arrange"}</SurfaceButton>
        {!!scope.definition.order && <SurfaceButton onClick={() => update(() => change(a.book, scope.definition.id, (d) => { delete d.order; }), "Automatic placement")}>Reset</SurfaceButton>}
        <SurfaceButton onClick={() => show(!labels)} aria-pressed={labels}>Labels</SurfaceButton>
      </div>
      <div className="st-tools">
        <Tool onClick={() => set(z * .81)} title="Zoom out"><Subtract /></Tool>
        <SurfaceButton onClick={() => set(factor)} title="Fit all" aria-label="Fit all">{number(Math.round(z * 100))}%</SurfaceButton>
        <Tool onClick={() => set(z * 1.24)} title="Zoom in"><Add /></Tool>
      </div>
    </div>
  </div>;
}
