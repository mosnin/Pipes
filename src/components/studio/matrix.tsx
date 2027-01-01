"use client";

import { useMemo, useRef, useState } from "react";
import { Action, Filter } from "@/components/cloud/ui";
import { SurfaceButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronRight } from "@/components/ui/icon";
import type { Wire } from "@/domain/studio/assemble";
import { impact } from "@/domain/studio/impact";
import { describe, project, type Trace } from "@/domain/studio/projection";
import { Head, Menu, toggleList, useChoices } from "./controls";
import { ink, number, Pick, reading, terms, useStudio } from "./context";
import { unitOf } from "@/domain/studio/evaluate";

export function Connection({ wire }: { wire: Wire }) {
  const { a, select } = useStudio();
  return <div className="st-result st-connection">
    <div>
      <div><Pick path={wire.source} /> → <Pick path={wire.target} /></div>
      <small>{wire.label ? wire.label + " · " : ""}{wire.kind}{wire.polarity ? " " + wire.polarity : ""}
        {wire.implicit ? " · equation" : ""}{wire.delay ? " · " + wire.delay.time + " " + a.book.time.unit + " delay" : ""}</small>
      <small>{wire.from} → {wire.to}</small>
    </div>
    <Action onClick={() => select(wire.scope, wire)}>Inspect</Action>
  </div>;
}

function symbol(t: Trace) {
  const w = t.wires[0];
  return t.wires.length > 1 ? String(t.wires.length) : w.kind === "material" ? "→" : w.polarity === "-" ? "−" : w.polarity ?? "·";
}
function color(t: Trace) {
  const w = t.wires[0];
  return t.wires.length > 1 ? ink(1) : w.kind === "material" ? ink(0) : w.kind === "evaluation" ? ink(4) : w.kind === "control" ? ink(2) : ink(3);
}
function Tabs() {
  const { mode, change } = useStudio();
  return toggleList(["Dependencies", "Impact"] as const, mode === "Matrix" ? "Dependencies" : "Impact",
    (value) => change(value === "Impact" ? "Impact" : "Matrix"), "Structural analysis");
}
const crop = (v: string) => v.length <= 19 ? v : v.slice(0, 18) + "…";
export function Matrix() {
  const { a, scope, select, enter, change } = useStudio();
  const [depth, unfold] = useState("Boundary");
  const [filter, query] = useState("");
  const [focus, follow] = useState("");
  const [edge, choose] = useState<string>();
  const [hover, hoverCell] = useState<[number, number]>();
  const [spacing, pitch] = useState(30);
  const panel = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const layer = useMemo(() => project(a, scope, depth === "Boundary" ? 1 : depth === "Next level" ? 2 : 33, 450), [a, scope, depth]);
  const { marks, traces } = layer;
  const size = marks.length * spacing;
  const pos = new Map(marks.map((m, i) => [m.path, i]));
  const link = traces.find((t) => t.wires[0].id === edge) ?? (focus ? undefined : traces[0]);
  const point = marks.find((m) => m.path === focus);
  const matches = (name: string) => name.toLowerCase().includes(filter.toLowerCase());
  const faded = marks.map((m) => !matches(m.name + " " + m.path));
  const active = hover ?? (link ? [pos.get(link.from), pos.get(link.to)] : [pos.get(focus), pos.get(focus)]);
  function bring() {
    if (panel.current && panel.current.getBoundingClientRect().top > innerHeight * .62)
      panel.current.scrollIntoView({ block: "start" });
  }
  const trace = (t: Trace) => { choose(t.wires[0].id); follow(""); bring(); };
  const pick = (path: string) => { follow(path); choose(undefined); bring(); };
  const cell = (i: number) => (i + .5) * spacing;
  return <div className="st-scroll st-matrix">
    <Tabs />
    <Head title="Dependency matrix" detail={"Columns send to rows · " + marks.length + " parts · " + traces.length + " connected pairs"}>
      {toggleList(["Boundary", "Next level", "Expanded"], depth, (v) => { unfold(v); choose(undefined); follow(""); }, "Matrix detail")}
    </Head>
    <div className="st-two">
      <div className="st-grid-wrap">
        <div className="st-block st-strip"><Filter label="Find a part" value={filter} change={query} />
          <Action disabled={!filter || !faded.includes(false)} onClick={() => {
            const index = faded.indexOf(false);
            viewport.current?.scrollTo({ left: Math.max(0, cell(index) - 55), top: Math.max(0, cell(index) - 48) });
            pick(marks[index].path);
          }}>Locate</Action>
          <Action onClick={() => pitch(spacing === 30 ? 20 : 30)}>{spacing === 30 ? "Compact" : "Enlarge"}</Action>
        </div>
        {layer.clipped > 0 && <div className="st-block">Kept {layer.clipped} boundaries closed. Enter a subsystem for more detail.</div>}
        <div className="st-grid-viewport" ref={viewport} onMouseLeave={() => hoverCell(undefined)}>
          <div style={{ width: size + 287, height: size + 124, marginInline: "auto" }}>
            <svg role="group" aria-label="Dependencies by source column and receiving row" width={size + 287} height={size + 124}>
              <defs><pattern id="st-grid" width={spacing} height={spacing} patternUnits="userSpaceOnUse">
                <path d={"M0 " + spacing + " V0 H" + spacing} stroke="var(--line-border)" fill="none" />
              </pattern></defs>
              <g transform="translate(150 120)">
                <rect width={size} height={size} fill="url(#st-grid)" stroke="var(--line-border)" />
                {marks.map((m, i) => {
                  const x = cell(i);
                  const on = active.includes(i);
                  return <g key={m.path} opacity={faded[i] ? .25 : 1} data-current={on}
                    onMouseEnter={() => hoverCell([i, i])} onClick={() => pick(m.path)}>
                    {m.group !== marks[i - 1]?.group && <path d={"M0 " + (i * spacing) + "h" + size + " M" + i * spacing + " 0v" + size}
                      stroke="var(--line-border)" />}
                    <rect x={x - spacing / 2} y={x - spacing / 2} width={spacing} height={spacing} fill={on ? "var(--text-tertiary)" : "var(--state-active)"} />
                    <text x={-9} y={x + 4} textAnchor="end" role="button" tabIndex={0} aria-label={"Select " + m.path}
                      onKeyDown={(e) => { if (e.key === "Enter") pick(m.path); }}>{crop(m.name)}</text>
                    <text transform={"translate(" + (x + 4) + " -8) rotate(-56)"}>{crop(m.name)}</text>
                    <title>{m.name + " · " + m.path}</title>
                  </g>;
                })}
                {active[0] !== undefined && active[1] !== undefined && <path d={"M" + cell(active[0]) + " 0 V" + cell(active[1]) + " H0"}
                  stroke="var(--text-tertiary)" opacity={.6} strokeDasharray="2 2" fill="none" pointerEvents="none" />}
                {traces.map((t) => {
                  const i = pos.get(t.from)!, j = pos.get(t.to)!;
                  const s = spacing - 5, c = color(t);
                  return <g key={t.wires[0].id} transform={"translate(" + cell(i) + " " + cell(j) + ")"}
                    role="button" aria-label={t.from + " to " + t.to} tabIndex={0} opacity={faded[i] && faded[j] ? .16 : 1}
                    onMouseEnter={() => hoverCell([i, j])} onClick={() => trace(t)}
                    onKeyDown={(e) => { if (e.key === "Enter") trace(t); }}>
                    <rect x={-s/2} y={-s/2} width={s} height={s} rx={3} fill={c} fillOpacity={.16}
                      stroke={link === t ? "var(--text-primary)" : c} strokeOpacity={link === t ? 1 : .45}
                      strokeDasharray={t.wires.some((w) => w.delay) ? "3 2" : undefined} />
                    <text y={4} textAnchor="middle" style={{ fill: c, fontSize: symbol(t) === "·" ? 20 : 13 }}>{symbol(t)}</text>
                    <title>{t.from} → {t.to} · {t.wires.map((w) => w.label || w.kind).join(", ")}</title>
                  </g>;
                })}
              </g>
            </svg>
          </div>
        </div>
        <div className="st-block st-legend">
          {["Material", "Multiple", "Control", "Information", "Evaluation"].map((name, i) => <span key={name}>
            <span className="st-key" style={{ color: ink(i) }} /> {name}
          </span>)}
          <span>Dashed · delay</span>
        </div>
      </div>
      <div ref={panel} className="st-block st-list">
        {link ? <>
          <h3>{describe(a, link.from)} → {describe(a, link.to)}</h3>
          <p>{link.wires.length} {link.wires.length === 1 ? "connection" : "connections"}. A sign describes the direction of influence. A dot indicates no declared sign.</p>
          {link.wires.map((w) => <Connection wire={w} key={w.id} />)}
          {a.scopes.has(link.from) && <Action onClick={() => enter(link.from)}>Open {describe(a, link.from)}</Action>}
          {a.scopes.has(link.to) && <Action onClick={() => enter(link.to)}>Open {describe(a, link.to)}</Action>}
        </> : point ? <>
          <h3>{point.name}</h3>
          <small>{terms[point.kind]} · {point.path}</small>
          <Action onClick={() => point.collapsed ? enter(point.path) : select(point.path)}>{point.collapsed ? "Enter system" : "Inspect"}</Action>
          {traces.filter((t) => t.from === focus || t.to === focus).map((t) => <SurfaceButton surface="studioRow" key={t.wires[0].id}
            onClick={() => trace(t)}>{describe(a, t.from)} → {describe(a, t.to)}<ChevronRight /></SurfaceButton>)}
        </> : <p>Choose a row or a connected pair. Select a system to inspect its children.</p>}
        <Action onClick={() => change("Impact")}>Trace impact</Action>
      </div>
    </div>
  </div>;
}

export function Impact() {
  const { a, scope, report, selected, step, active, change, plot } = useStudio();
  const { vars, scopes } = useChoices();
  const [point, select] = useState(selected.path || active || scope.path);
  const [reverse, direction] = useState(() => a.goals.some((g) => g.variable === point) || !a.wires.some((w) => w.source === point));
  const [shared, reuse] = useState(false);
  const [target, inspect] = useState("");
  const { first, result, targets, systems, route } = useMemo(() => impact(a, point, reverse, shared), [a, point, reverse, shared]);
  const ordered = [...result.keys()].filter((v) => !first.has(v));
  const end = result.has(target) && target && !first.has(target) ? target :
    (reverse ? ordered.filter((k) => a.controls.has(k)).at(-1) : targets.find((g) => !first.has(g.variable))?.variable) ?? ordered.at(-1);
  const path = end ? route(end) : [];
  return <div className="st-scroll">
    <Tabs />
    <Head title="Impact analysis" detail="Trace possible influence along the modeled links. A connection alone does not establish the size of an effect." />
    <div className="st-two">
      <div>
        <div className="st-block st-list">
          <div className="st-halves">
            <Menu label="Start at" value={point} choose={select} options={[...scopes, ...vars]} />
            <Menu label="Follow" value={String(reverse)} choose={(x) => direction(x === "true")}
              options={[{ value: "false", label: "Downstream" }, { value: "true", label: "Upstream" }]} />
          </div>
          <label className="st-toggle">
            <Input type="checkbox" density="compact" checked={shared} onChange={(e) => reuse(e.target.checked)} />
            Include every instance of this definition
          </label>
          <h3>{ordered.length} linked parts · {systems.size} systems · {targets.length} measurements</h3>
          {ordered.length > 0 && <Menu label="Shortest path to" value={end ?? ""} choose={inspect}
            options={ordered.map((v) => ({ value: v, label: describe(a, v) + " · " + result.get(v)?.distance + " links · " + v }))} />}
        </div>
        <div className="st-block">
          {!!path.length && <h3>{describe(a, path[0].source)} → {describe(a, path.at(-1)!.target)} · {path.length} links</h3>}
          {!path.length && <p>No further linked parts in this direction.</p>}
          {path.map((w) => <Connection wire={w} key={w.id} />)}
        </div>
      </div>
      <div className="st-block st-list"><h3>Reachable measurements</h3>
        {!targets.length && <p>No measured variable on these paths.</p>}
        {targets.map((g, i) => <SurfaceButton surface="studioRow" key={i} onClick={() => inspect(g.variable)}
          aria-pressed={g.variable === end} title={g.variable}>
          <span>{g.name}<small>{result.get(g.variable)?.distance} links</small></span><ChevronRight />
        </SurfaceButton>)}
        {end && <>
          <h3>{describe(a, end)}</h3>
          <small>{end}</small>
          {report?.run.series[end] && <><p>{reading(report.run.series[end][step], unitOf(a, end))} at {number(report.run.times[step])} {a.book.time.unit}</p>
            <Action onClick={() => { plot(end); change("Behavior"); }}>Plot response</Action></>}
        </>}
        <Action onClick={() => change("Experiment")}>Test a change</Action>
      </div>
    </div>
  </div>;
}
