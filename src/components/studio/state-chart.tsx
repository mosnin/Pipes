"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { Exploration, Step } from "@/domain/studio/states";
import { matches, type Region } from "@/domain/studio/protocol";
import { useSize } from "./context";

type Point = { x: number; y: number };
const clip = (name: string, n = 16) => name.length > n ? name.slice(0,n-1) + "…" : name;
type Axis = { region?: Region; labels: string[]; at: (id: number) => number };

// Use two machine coordinates only when they distinguish every reachable
// combination. Otherwise use distance from the origin or a local slice.
// Merging equal-looking markings would create paths that never exist.
function placement(g: Exploration, focus: number) {
  const local = g.nodes.length > 42 || g.edges.length > 150;
  const near = new Set([focus]);
  if (local) scan: for (const id of near) {
    for (const e of g.nodes[id].out) { near.add(e.to); if (near.size === 28) break scan; }
    for (const e of g.nodes[id].incoming) { near.add(e.from); if (near.size === 28) break scan; }
  }
  const ids = local ? [...near].sort((a,b) => a-b) : g.nodes.map((_,i) => i);
  const axes = g.network.regions.map((region) => {
    const state = (i: number) => g.nodes[i].state[region.index];
    const keys = [...new Set(ids.map(state))].sort((a,b) => a-b);
    return { region, labels: keys.map((i) => region.states[i].name), at: (i: number) => keys.indexOf(state(i)) };
  }).sort((a,b) => b.labels.length-a.labels.length).slice(0,16);
  let best = Infinity, cols: Axis | undefined, rows: Axis | undefined;
  for (const x of axes) for (const y of axes) {
    if (x === y) continue;
    const w = x.labels.length, h = y.labels.length;
    if (w*h < ids.length || w > 9 || h > 7) continue;
    const score = w*h + Math.abs(w - h*1.5);
    if (score >= best || new Set(ids.map((i) => x.at(i) + w*y.at(i))).size !== ids.length) continue;
    best = score;
    cols = x; rows = y;
  }
  if (!cols || !rows) {
    const depths = [...new Set(ids.map((i) => g.nodes[i].depth))].sort((a,b) => a-b);
    const rank = depths.map((d) => ids.filter((i) => g.nodes[i].depth === d));
    const across = axes[0].labels.length === ids.length && ids.length <= 9;
    if (across) {
      cols = axes[0];
      rows = { labels:[""], at:() => 0 };
    } else if (depths.length <= 10 && rank.every((z) => z.length <= 8)) {
      cols = { labels:depths.map((d) => "Depth " + d), at:(i) => depths.indexOf(g.nodes[i].depth) };
      rows = { labels:Array(Math.max(...rank.map((z) => z.length))).fill(""), at:(i) => {
        const c = rank[depths.indexOf(g.nodes[i].depth)];
        return c.indexOf(i) + (Math.max(...rank.map((z) => z.length)) - c.length)/2;
      } };
    } else {
      const w = Math.ceil(Math.sqrt(1.7*ids.length));
      cols = { labels:Array(w).fill(""), at:(i) => ids.indexOf(i)%w };
      rows = { labels:Array(Math.ceil(ids.length/w)).fill(""), at:(i) => Math.floor(ids.indexOf(i)/w) };
    }
  }
  return { cols, rows, ids, local };
}

function curve(a:Point, b:Point, reverse:boolean, r:number, width:number, height:number) {
  if (a === b) return "M" + (a.x-r+2) + "," + (a.y-9) + " c-30,-42 58,-42 " + (2*r-1) + ",-1";
  const dx=b.x-a.x, dy=b.y-a.y;
  const length=Math.hypot(dx,dy);
  const bend = (Math.abs(dx) > width*1.4 && !dy || Math.abs(dy) > height*1.4 && !dx) ? 72 : reverse ? 25 : 0;
  const mid = { x:a.x + dx/2 - bend*dy/length, y:a.y + dy/2 + bend*dx/length };
  function shorten(p:Point,t:number) {
    const k=t/Math.hypot(mid.x-p.x,mid.y-p.y);
    return (p.x + (mid.x-p.x)*k) + "," + (p.y + (mid.y-p.y)*k);
  }
  return "M" + shorten(a,r+1.5) + " Q" + mid.x + "," + mid.y + " " + shorten(b,r+6);
}

type ChartProps = {
  graph: Exploration; path: Step[]; index: number; focus: number; failed:boolean; select:(i:number) => void;
};
export function StateChart({graph:g, path, index, focus, failed, select}:ChartProps) {
  const container = useRef<HTMLDivElement>(null);
  const { w } = useSize(container,235);
  const id = useId().replace(/[^A-Za-z0-9]/g,"");
  const [hover, show] = useState("");
  const origin = g.nodes.length > 42 || g.edges.length > 150 ? focus : 0;
  const { cols,rows,ids,local } = useMemo(() => placement(g,origin),[g,origin]);
  const bad = useMemo(() => {
    const rules = g.network.rules.filter((r) => r.kind === "forbid");
    const ids = new Set(g.deadlocks);
    for (const [i,n] of g.nodes.entries()) if (rules.some((rule) => matches(n.state,rule.when))) ids.add(i);
    return ids;
  },[g]);
  const r = g.nodes.length < 100 ? 15 : 21;
  const left = rows.region ? w >= 450 ? 105 : 76 : 12;
  const dx = Math.max(w < 500 ? 71 : 96, (w-left-14)/cols.labels.length);
  const dy = rows.labels.length === 1 ? 128 : rows.labels.length === 2 ? 104 : 77;
  const width = left + dx*cols.labels.length + 12;
  const height = 43 + dy*rows.labels.length + 13;
  const points = new Map(ids.map((i) => [i,{x:left+(cols.at(i)+.5)*dx,y:43+(rows.at(i)+.5)*dy}]));
  const key = (e:Step) => e.from + "-" + e.to;
  const marked = new Set(path.map(key)), visited = new Set(path.slice(0,index).map(key));
  const edges = new Map<string,Step[]>();
  for (const i of ids) for (const edge of g.nodes[i].out) if (points.has(edge.to)) {
    const k = key(edge);
    if (edges.size >= 144 && !marked.has(k) && i !== focus) continue;
    if (!edges.has(k)) edges.set(k,[]);
    edges.get(k)!.push(edge);
  }
  const palette = { idle:"var(--text-tertiary)", trace:failed ? "var(--critical-text)" : "var(--info-text)", current:"var(--text-primary)" };
  const label = (i:number) => "S" + i + " · " + g.network.regions.map((m) => m.name + " " + m.states[g.nodes[i].state[m.index]].name).join(" · ");
  const color = (k:string) => k === (path[index-1] && key(path[index-1])) ? "current" : marked.has(k) ? "trace" : "idle";
  return <div className="st-state-chart" ref={container}>
    <div className="st-state-scroll">
      <svg width={width} height={height} role="group" aria-label="Reachable combinations">
        <defs>{Object.entries(palette).map(([kind,ink]) => <marker key={kind} id={id + kind} viewBox="0 0 8 8"
          refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto" markerUnits="userSpaceOnUse">
          <path fill={ink} d="M0 0 L8 4 L0 8 L2 4 Z" /></marker>)}</defs>
        <g fill="var(--text-tertiary)" fontSize={11}>
          {cols.labels.map((text,i) => <g key={i}>
            <path stroke="var(--line-hairline)" d={"M" + (left+i*dx) + " 38v" + (height-47)} />
            <text x={left+(i+.5)*dx} y={25} textAnchor="middle">{clip(text,Math.floor(dx/7))}<title>{text}</title></text>
          </g>)}
          {rows.labels.map((text,i) => <g key={i}>
            <path stroke="var(--line-hairline)" d={"M12 " + (39+i*dy) + "H" + (width-12)} />
            <text x={17} y={47+(i+.5)*dy}>{clip(text,Math.max(9,Math.floor((left-16)/6.3)))}<title>{text}</title></text>
          </g>)}
        </g>
        {[...edges].sort(([x],[y]) => Number(marked.has(x))-Number(marked.has(y))).map(([k,steps]) => {
          const { from,to } = steps[0];
          const external = steps.every((s) => g.network.actions[s.action].external);
          const name = "S" + from + " → S" + to + " · " + steps.map((s) => g.network.actions[s.action].name).join(", ");
          const kind = color(k);
          const d = curve(points.get(from)!, points.get(to)!, edges.has(to + "-" + from),r,dx,dy);
          return <g key={k} onPointerEnter={() => show(name)} onPointerLeave={() => show("")}>
            <title>{name}</title>
            <path d={d} fill="none" stroke={palette[kind]} strokeWidth={kind === "idle" ? 1 : 1.8}
              strokeDasharray={external ? "4 3" : undefined} opacity={kind === "idle" ? .63 : visited.has(k) ? 1 : .54}
              markerEnd={"url(#" + id + kind + ")"} />
            <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
          </g>;
        })}
        {ids.map((i) => {
          const p = points.get(i)!, here = focus === i, issue = bad.has(i);
          const stroke = issue ? "var(--critical-text)" : here ? palette.current : "var(--text-tertiary)";
          return <g key={i} transform={"translate(" + p.x + "," + p.y + ")"} role="button" tabIndex={0}
            aria-label={"Inspect state S" + i} aria-pressed={here} onClick={() => select(i)}
            onPointerEnter={() => show(label(i))} onPointerLeave={() => show("")} onFocus={() => show(label(i))} onBlur={() => show("")}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(i); } }}>
            <title>{label(i)}</title>
            <circle r={r+6} fill="transparent" />
            {here && <circle r={r+3} fill="var(--surface-canvas)" stroke={stroke} strokeWidth="1.5" />}
            <circle r={r} fill={here ? palette.current : "var(--surface-canvas)"} stroke={stroke} strokeWidth={issue ? 2 : 1} />
            {g.nodes[i].terminal && <circle r={r-3} stroke={here ? "var(--surface-canvas)" : stroke} fill="none" />}
            <text textAnchor="middle" fontSize={11} fontWeight={550} fill={here ? "var(--surface-canvas)" : issue ? stroke : palette.current} y={4}>{i}</text>
          </g>;
        })}
      </svg>
    </div>
    <div className="st-state-key">
      <span className="st-clip" title={hover || undefined}>{hover || [
        cols.region && "→ " + cols.region.name,rows.region && "↓ " + rows.region.name,
        !cols.region && "S0 is the start", local && "Nearby states only"
      ].filter(Boolean).join("  ·  ")}</span>
      {!hover && <span>Dashed · external</span>}
    </div>
  </div>;
}
