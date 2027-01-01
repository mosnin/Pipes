"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { SurfaceButton } from "@/components/ui/button";
import { Add, Subtract } from "@/components/ui/icon";
import { unitOf } from "@/domain/studio/evaluate";
import { contour, focusDot, layout, type Dot, type Drawing, type Point, type Rect } from "@/domain/studio/layout";
import { describe, project } from "@/domain/studio/projection";
import { ink, number, reading, terms, Tool, useSize, useStudio } from "./context";

type Tag = { id: string; box: Rect; text: string };
const collides = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
function labels(drawing: Drawing, zoom: number, highlight: string, shown: boolean, size = 1) {
  const tags: Tag[] = [];
  const blocked: Rect[] = [...drawing.zones.map(({ box, inner }) => ({ ...box, h: inner ? 19 : 29 })),
    ...drawing.dots.map(({ x, y, radius: r }) => ({ x: x - r - 2, y: y - r - 2, w: 2 * r + 4, h: 2 * r + 4 }))];
  const priority = (d: Dot) => (highlight && d.path === highlight ? 100 : 0) +
    ({ system: 20, stock: 12, flow: 8, agent: 10, auxiliary: 5, constant: 1, cloud: 0 }[d.kind]) + d.degree;
  for (const d of [...drawing.dots].sort((a, b) => priority(b) - priority(a))) {
    if(size>1.4&&!d.collapsed&&d.path!==highlight&&priority(d)<12)continue;
    if (!shown && d.path !== highlight && !d.collapsed) continue;
    if (drawing.dots.length > 24 && priority(d) < 8 && zoom < 1.28) continue;
    const text = d.name.length > 23 ? d.name.slice(0, 21) + "…" : d.name;
    const w = (text.length * (d.collapsed ? 6.8 : 5.95) + 8)*size, h = 16*size;
    const r = d.radius + 3;
    const candidates = [[-w / 2, r], [r, -h / 2], [-w - r, -h / 2], [-w / 2, -r - h]];
    for (const [x, y] of candidates) {
      const box = { x: d.x + x, y: d.y + y, w, h };
      if (box.x < 1 || box.y < 1 || box.x + w >= drawing.width || box.y + h >= drawing.height) continue;
      if (blocked.some((b) => collides(b, box))) continue;
      tags.push({ id: d.path, box, text });
      blocked.push(box);
      break;
    }
  }
  return tags;
}

function course(from: Dot, to: Dot, bend: number) {
  const ax = to.x - from.x, ay = to.y - from.y, len = Math.hypot(ax, ay) || 1;
  const x = (from.x + to.x) / 2 + ay / len * bend, y = (from.y + to.y) / 2 - ax / len * bend;
  const end = Math.hypot(to.x - x, to.y - y) || 1;
  const r = (to.radius + 4) / end;
  return "M" + from.x + " " + from.y + " Q" + x + " " + y + " " + (to.x + (x - to.x) * r) + " " + (to.y + (y - to.y) * r);
}
function Marker({ dot }: { dot: Dot }) {
  const r = dot.radius;
  if (dot.kind === "stock") return <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={1.8} />;
  if (dot.kind === "agent" || dot.kind === "flow") return <path d={"M0 " + (-r - 1) + "L" + (r + 1) + " 0L0 " + (r + 1) + "L" + (-r - 1) + " 0Z"} />;
  return <circle r={r} />;
}
const home = { x: 0, y: 0, z: 1 };
const clamp = (value: number) => Math.max(.6, Math.min(5, value));
function key(e: KeyboardEvent, fn: () => void) {
  if (["Enter", " "].includes(e.key)) { e.preventDefault(); fn(); }
}

export function Atlas() {
  const { a, scope, selected, step, report, select, enter, change, levels } = useStudio();
  const box = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(box);
  const uid = useId().replace(/[^a-zA-Z0-9_]/g, "");
  const [hover, point] = useState("");
  const [view, move] = useState(home);
  const [depth, expand] = useState(32);
  const [boundaries, shade] = useState(true);
  const [names, show] = useState(true);
  const start = useRef<(Point & { ox: number; oy: number }) | undefined>(undefined);
  const moved = useRef(false);
  const layer = useMemo(() => levels.view?.layer??project(a, scope, depth), [a, scope, depth, levels.view]);
  const ratio = Math.round(20 * w / Math.max(100, h - 40)) / 20;
  const drawing = useMemo(() => layout(layer, ratio), [layer, ratio]);
  const { dots, byPath, width, height } = drawing;
  const zones=levels.view?drawing.zones.filter(z=>!(z.members.length===1&&z.members[0].path===z.path)):drawing.zones;
  const expandable=(id:string)=>!!levels.view&&!!a.scopes.get(id)?.definition.parts.length;
  function openPart(id:string){
    if(!byPath.get(id)?.collapsed){select(id);return;}
    if(expandable(id)){
      point("");
      if(levels.pin(id))move(home);
    }else enter(id);
  }
  const scale = Math.max(.01,Math.min(w / width, (h - 40) / height));
  const labelSize=levels.view?Math.min(2.18,Math.max(1,.99/(view.z*scale))):1;
  const over=hover&&(byPath.has(hover)||zones.some(z=>z.path===hover))?hover:"";
  const focus = over || (levels.view&&levels.focus) || (selected.path !== scope.path ? selected.path : "");
  const tags = useMemo(() => labels(drawing, view.z, focus, names,labelSize), [drawing, view.z, focus, names,labelSize]);
  const selectedWire = focus&&levels.view?undefined:a.wires.find((wire) => wire.id === selected.wire);
  const connected = new Set<string>();
  const traces = layer.traces.map((t) => {
    const left = byPath.get(t.from)!, right = byPath.get(t.to)!;
    const active = focus && (focusDot(left, focus) || focusDot(right, focus)) || !!(selectedWire && t.wires.includes(selectedWire));
    if (active) { connected.add(t.from); connected.add(t.to); }
    return { ...t, left, right, active };
  });
  function zoom(factor: number) {
    move((v) => {
      const z = clamp(v.z * factor);
      return { x: v.x * z / v.z, y: v.y * z / v.z, z };
    });
  }
  const drag = (e: PointerEvent<SVGSVGElement>) => {
    const source = start.current;
    if (!source) return;
    const dx = e.clientX - source.x, dy = e.clientY - source.y;
    if (!moved.current && Math.hypot(dx, dy) < 4) return;
    moved.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    move({ ...view, x: source.ox + dx / scale, y: source.oy + dy / scale });
  };
  const coordinate=over||levels.focus;
  const value = coordinate && report?.run.series[coordinate];
  const navigate = (id: string) => { if (!moved.current) select(id); };
  if (!dots.length) return <div className="st-empty"><strong>{scope.name}</strong>
    <span>Add an existing system or define its first variable.</span>
    <SurfaceButton surface="primary" onClick={() => change("Build")}>Add a component</SurfaceButton></div>;
  return <div className={levels.view?"st-canvas flv-canvas":"st-canvas"} ref={box}>
    <svg role="group" aria-label="System map" className="st-atlas" viewBox={"0 0 " + width + " " + height}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        start.current = { x: e.clientX, y: e.clientY, ox: view.x, oy: view.y };
        moved.current = false;
      }} onPointerMove={drag} onPointerCancel={() => { start.current = undefined; }}
      onPointerUp={() => { start.current = undefined; }}
      onClick={(e) => { if (e.currentTarget === e.target) navigate(scope.path); }}
      onWheel={(e) => { if (!e.ctrlKey && !e.metaKey) zoom(Math.exp(-e.deltaY / 540)); }}>
      <defs><marker id={uid + "arrow"} markerWidth="6" markerHeight="6" refX="4.5" refY="3" orient="auto-start-reverse" markerUnits="userSpaceOnUse">
        <path d="M0 0L6 3L0 6Z" fill="context-stroke" />
      </marker></defs>
      <g transform={"translate(" + (width / 2 + view.x) + " " + (height / 2 + view.y) + ") scale(" + view.z + ") translate(" + (-width / 2) + " " + (-height / 2) + ")"}>
        {boundaries && zones.map((z) => <path className="st-zone" d={contour(z)} key={z.path} color={ink(z.index)} data-inner={z.inner}
          data-emphasis={z.path === focus} onClick={() => navigate(z.path)} onDoubleClick={() => enter(z.path)} />)}
        {traces.map(({ left: u, right: v, active, wires }) => {
          const wire = wires[0];
          const cross = u.group !== v.group;
          const dim = (focus || selected.wire) && !active;
          const d = course(u, v, cross ? 29 : 6);
          return <g key={u.path + ":" + v.path} className="st-wire" data-from={u.path} data-to={v.path} data-count={wires.length} onClick={() => { if (!moved.current) select(scope.path, wire); }}>
            <path d={d} fill="none" stroke={active ? "var(--text-primary)" : ink(u.index)}
              opacity={dim ? .12 : active ? 1 : cross ? .76 : .49}
              strokeWidth={active ? 1.85 : cross || wire.kind === "material" ? 1.38 : .95}
              strokeDasharray={wire.delay ? "5 3" : wire.kind === "evaluation" ? "2 3" : undefined}
              markerEnd={"url(#" + uid + "arrow)"} />
            <path d={d} fill="none" stroke="transparent" strokeWidth="9"><title>
              {wires.map((w) => w.source + " → " + w.target + (w.delay ? " · Delay " + w.delay.time : "")).join("\n")}
            </title></path>
          </g>;
        })}
        {zones.map(({ box: rect, path, index, inner }) => {
          const name = describe(a, path);
          const x = rect.x + rect.w / 2, y = rect.y + (inner ? 14 : 20);
          const sz=Math.max(1,labelSize*.88);
          const max = Math.max(5, Math.floor((rect.w - 20) / ((inner ? 5.6 : 7.9)*sz)));
          return <g key={path} tabIndex={0} role="button" aria-label={"Open " + name} className="st-zone-name"
            data-inner={inner} onClick={() => { if (!moved.current) enter(path); }} onKeyDown={(e) => key(e, () => enter(path))}
            onPointerEnter={() => point(path)} onPointerLeave={() => point("")}>
            <rect x={rect.x + 3} y={rect.y} width={rect.w - 6} height={inner ? 17 : 26} fill="transparent" />
            <text x={x} y={y} style={sz>1?{fontSize:(inner?11.75:14)*sz}:undefined} fill={inner ? ink(index) : "var(--text-primary)"}>
              {name.length > max ? name.slice(0, max - 1) + "…" : name}
            </text><title>{"Open " + name}</title>
          </g>;
        })}
        {dots.map((d) => {
          const active = focus && focusDot(d, focus);
          const dim = !!((focus || selected.wire) && !active && !connected.has(d.path));
          const open = () => openPart(d.path);
          return <g key={d.path} data-point={d.path} data-active={!!active} className="st-dot" color={ink(d.index)} data-kind={d.kind}
            opacity={dim ? .38 : 1} transform={"translate(" + d.x + " " + d.y + ")"}
            tabIndex={0} role="button" aria-label={(expandable(d.path) ? "Expand in map " : d.collapsed ? "Open " : "Inspect ") + d.name}
            onKeyDown={(e) => key(e, open)} onFocus={() => point(d.path)} onBlur={() => point("")}
            onPointerEnter={() => point(d.path)} onPointerLeave={() => point("")}
            onClick={() => { if (!moved.current) open(); }}>
            <title>{d.path + " · " + terms[d.kind]+(expandable(d.path)?" · "+(levels.view?.hidden.get(d.path)??0)+" internal links":"")}</title>
            <circle r={Math.max(11, d.radius + 4)} fill="transparent" />
            <g className="st-mark"><Marker dot={d} /></g>
            {expandable(d.path)&&<path className="flv-open" d="M-5 0H5 M0 -5V5"/>}
            {active && <circle r={d.radius + 4} stroke="var(--text-primary)" strokeWidth={1} fill="none" />}
          </g>;
        })}
        {tags.map(({ id, box: rect, text }) => <text key={id} className="st-tag" data-active={id === focus}
          x={rect.x + rect.w / 2} y={rect.y + 12*labelSize} style={labelSize>1?{fontSize:11*labelSize}:undefined} onClick={() => { if (moved.current) return; openPart(id); }}
          onPointerEnter={() => point(id)} onPointerLeave={() => point("")}>{text}</text>)}
      </g>
    </svg>
    {coordinate && <div className="st-coordinate"><b>{describe(a, coordinate)}</b> <span>{coordinate}</span>
      {value && <span>{reading(value[step], unitOf(a, coordinate))}</span>}</div>}
    <div className="st-map-foot">
      <span>{number(dots.length)} {depth === 1&&!levels.view ? "parts" : "points"} · {traces.length} links{layer.clipped > 0 && " · " + layer.clipped + " collapsed"}</span>
      <div className="st-tools">
        {scope.children.size > 0 && <SurfaceButton aria-pressed={depth === 1&&!levels.view} onClick={() => { if(levels.view){levels.close();expand(32);}else expand(depth === 1 ? 32 : 1); move(home); }}>
          {levels.view?"Full map":depth === 1 ? "Expand" : "Collapse"}</SurfaceButton>}
        {zones.length > 0 && <SurfaceButton aria-pressed={boundaries} onClick={() => shade(!boundaries)}>Boundaries</SurfaceButton>}
        <SurfaceButton aria-pressed={names} onClick={() => show(!names)}>Labels</SurfaceButton>
      </div>
      <div className="st-tools">
        <Tool title="Zoom out" onClick={() => zoom(.8)}><Subtract /></Tool>
        <SurfaceButton surface="studioZoom" title="Fit map" onClick={() => move(home)}>{Math.round(view.z * 100)}%</SurfaceButton>
        <Tool title="Zoom in" onClick={() => zoom(1.25)}><Add /></Tool>
      </div>
    </div>
  </div>;
}
