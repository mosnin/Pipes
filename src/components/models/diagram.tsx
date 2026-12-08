"use client";

import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { GraphNode, Position, SystemGraph } from "@/domain/dynamics/types";
import { cn } from "@/lib/utils";
import { arrowhead, centroid, layout, linkCurve, pipe, turning, type Layout } from "./geometry";

export type DiagramLoop = { id: string; label: string; polarity: "R" | "B" | "U"; nodes: string[] };

export type DiagramProps = {
  graph: SystemGraph;
  loops: DiagramLoop[];
  /** The loop in control at the chosen moment of a run; the rest draw quieter. */
  dominant?: string | null;
  selected?: { type: "node" | "edge"; id: string } | null;
  /** The first end of a link or flow being drawn. */
  pending?: string | null;
  onSelect?: (target: { type: "node" | "edge"; id: string } | null) => void;
  onNodePress?: (id: string) => void;
  onCanvasPress?: (at: Position) => void;
  onMove?: (id: string, at: Position) => void;
  draggable?: boolean;
  className?: string;
};

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Stock and flow notation: boxes, valves on pipes, clouds, signed links, R and B loops. */
export function Diagram({ graph, loops, dominant, selected, pending, onSelect, onNodePress, onCanvasPress, onMove, draggable, className }: DiagramProps): ReactNode {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; moved: boolean } | null>(null);
  const l = layout(graph);

  const toModel = (e: { clientX: number; clientY: number }): Position => {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };

  function nodeDown(e: ReactPointerEvent, node: GraphNode) {
    e.stopPropagation();
    if (draggable && onMove) {
      const at = toModel(e);
      const p = l.pos.get(node.id)!;
      drag.current = { id: node.id, dx: at.x - p.x, dy: at.y - p.y, moved: false };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    }
  }
  function pointerMove(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d || !onMove) return;
    const at = toModel(e);
    d.moved = true;
    onMove(d.id, { x: Math.round((at.x - d.dx) / 5) * 5, y: Math.round((at.y - d.dy) / 5) * 5 });
  }
  function nodeUp(e: ReactPointerEvent, node: GraphNode) {
    e.stopPropagation();
    const d = drag.current;
    drag.current = null;
    if (d?.moved) return;
    onNodePress?.(node.id);
  }

  const isSel = (type: "node" | "edge", id: string) => selected?.type === type && selected.id === id;
  const anyDominant = Boolean(dominant);

  return (
    <svg
      ref={svg}
      role="img"
      aria-label="Stock and flow diagram"
      viewBox={`${l.minX} ${l.minY} ${l.width} ${l.height}`}
      className={cn("block h-auto w-full touch-none select-none", className)}
      style={{ minWidth: Math.min(l.width, 720) }}
      onPointerMove={pointerMove}
      onPointerDown={(e) => {
        if (e.target === svg.current) {
          onCanvasPress?.(toModel(e));
          onSelect?.(null);
        }
      }}
    >
      {/* Pipes first, so valves and boxes sit on top of them. */}
      {graph.edges
        .filter((e) => e.kind === "material" && l.pos.has(e.from) && l.pos.has(e.to))
        .map((e) => {
          const { start, end } = pipe(e, l);
          const into = graph.nodes.find((n) => n.id === e.to)?.kind !== "flow";
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          const n = Math.hypot(dx, dy) || 1;
          return (
            <g key={e.id} onPointerDown={(ev) => { ev.stopPropagation(); onSelect?.({ type: "edge", id: e.id }); }} className="cursor-pointer">
              <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className={cn("stroke-ink", isSel("edge", e.id) && "stroke-focus")} strokeWidth={7} strokeLinecap="butt" />
              <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} className="stroke-card" strokeWidth={3.5} />
              {into ? <path d={arrowhead({ x: end.x + (dx / n) * 2, y: end.y + (dy / n) * 2 }, { x: dx / n, y: dy / n }, 11)} className="fill-ink" /> : null}
              {e.delay ? <DelayMark at={{ x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }} dir={{ x: dx / n, y: dy / n }} span={9} /> : null}
            </g>
          );
        })}

      {graph.edges
        .filter((e) => e.kind === "information" && l.pos.has(e.from) && l.pos.has(e.to))
        .map((e) => {
          const c = linkCurve(e, l);
          const dir = c.tangent(1);
          const mark = c.at(0.82);
          const t = c.tangent(0.82);
          const side = { x: -t.y * 11, y: t.x * 11 };
          const sel = isSel("edge", e.id);
          return (
            <g key={e.id} className="cursor-pointer" onPointerDown={(ev) => { ev.stopPropagation(); onSelect?.({ type: "edge", id: e.id }); }}>
              <path d={c.d} fill="none" className="stroke-transparent" strokeWidth={12} />
              <path d={c.d} fill="none" className={sel ? "stroke-focus" : "stroke-ink-3"} strokeWidth={sel ? 2 : 1.25} />
              <path d={arrowhead(c.end, dir)} className={sel ? "fill-focus" : "fill-ink-3"} />
              {e.polarity ? (
                <text x={mark.x + side.x} y={mark.y + side.y} textAnchor="middle" dominantBaseline="central" className="fill-ink t-caption font-semibold">
                  {e.polarity === "-" ? "−" : e.polarity}
                </text>
              ) : null}
              {e.delay ? <DelayMark at={c.at(0.5)} dir={c.tangent(0.5)} span={7} /> : null}
            </g>
          );
        })}

      {graph.nodes.map((node) => {
        const p = l.pos.get(node.id)!;
        const sel = isSel("node", node.id) || pending === node.id;
        return (
          <g
            key={node.id}
            transform={`translate(${p.x} ${p.y})`}
            className={cn(draggable ? "cursor-grab" : "cursor-pointer")}
            onPointerDown={(e) => nodeDown(e, node)}
            onPointerUp={(e) => nodeUp(e, node)}
            role="button"
            aria-label={`${node.name}, ${node.kind}`}
          >
            <NodeShape node={node} selected={sel} />
          </g>
        );
      })}

      {loops.map((loop) => <LoopMark key={loop.id} loop={loop} graph={graph} l={l} quiet={anyDominant && dominant !== loop.id} strong={dominant === loop.id} />)}
    </svg>
  );
}

function DelayMark({ at, dir, span }: { at: Position; dir: Position; span: number }) {
  const n = { x: -dir.y * span, y: dir.x * span };
  const o = { x: dir.x * 2.5, y: dir.y * 2.5 };
  return (
    <g className="stroke-ink" strokeWidth={1.75}>
      <line x1={at.x - o.x - n.x} y1={at.y - o.y - n.y} x2={at.x - o.x + n.x} y2={at.y - o.y + n.y} />
      <line x1={at.x + o.x - n.x} y1={at.y + o.y - n.y} x2={at.x + o.x + n.x} y2={at.y + o.y + n.y} />
    </g>
  );
}

const CLOUD = "M -14 6 a 7 7 0 0 1 1 -13 a 9 9 0 0 1 16 -3 a 8 8 0 0 1 12 8 a 6 6 0 0 1 -2 11 z";

function NodeShape({ node, selected }: { node: GraphNode; selected: boolean }) {
  const ring = selected ? "stroke-focus" : "stroke-ink";
  const label = (y: number, text = node.name) => (
    <text y={y} textAnchor="middle" className="fill-ink t-micro">
      {text.length > 26 ? `${text.slice(0, 25)}…` : text}
    </text>
  );
  switch (node.kind) {
    case "stock":
      return (
        <>
          <rect x={-62} y={-28} width={124} height={56} rx={8} className={cn("fill-card", ring)} strokeWidth={selected ? 2.5 : 1.5} />
          <foreignObject x={-58} y={-26} width={116} height={52}>
            <div className="flex h-full items-center justify-center text-center t-micro font-medium leading-tight text-ink">{node.name}</div>
          </foreignObject>
        </>
      );
    case "system":
      return (
        <>
          <rect x={-68} y={-30} width={136} height={60} rx={8} className={cn("fill-subtle", ring)} strokeWidth={1.5} />
          <rect x={-63} y={-25} width={126} height={50} rx={6} fill="none" className="stroke-ink-4" strokeWidth={1} />
          {label(4)}
        </>
      );
    case "agent":
      return (
        <>
          <rect x={-58} y={-20} width={116} height={40} rx={20} className={cn("fill-agent-wash", selected ? "stroke-focus" : "stroke-agent-border")} strokeWidth={1.5} />
          {label(4)}
        </>
      );
    case "cloud":
      return <path d={CLOUD} className={cn("fill-card", ring)} strokeWidth={1.25} transform="scale(1.25)" />;
    case "flow":
      return (
        <>
          {/* A valve: two wedges meeting on the pipe, with its handle above. */}
          <path d="M -10 -8 L 10 8 L 10 -8 L -10 8 Z" className={cn("fill-card", ring)} strokeWidth={1.5} strokeLinejoin="round" />
          <line x1={0} y1={0} x2={0} y2={-15} className={ring} strokeWidth={1.5} />
          <line x1={-6} y1={-15} x2={6} y2={-15} className={ring} strokeWidth={2} />
          {label(26)}
        </>
      );
    case "constant":
      return (
        <>
          <path d="M 0 -8 L 8 0 L 0 8 L -8 0 Z" className={cn("fill-card", ring)} strokeWidth={1.5} />
          {label(22)}
        </>
      );
    default:
      return (
        <>
          <circle r={8} className={cn("fill-card", ring)} strokeWidth={1.5} />
          {label(22)}
        </>
      );
  }
}

function LoopMark({ loop, graph, l, quiet, strong }: { loop: DiagramLoop; graph: SystemGraph; l: Layout; quiet: boolean; strong: boolean }) {
  const points = loop.nodes.map((id) => l.pos.get(id)).filter((p): p is Position => Boolean(p));
  if (!points.length) return null;
  const drawn = graph.annotations.find((a) => a.kind === "loop" && sameSet(a.nodes, loop.nodes));
  const at = drawn?.position ?? centroid(points);
  const dir = turning(points);
  const r = 17;
  // A three-quarter arc around the label, its arrow showing which way the loop turns.
  const a0 = -Math.PI / 2 - (dir * Math.PI) / 6;
  const a1 = a0 + dir * (Math.PI * 1.5);
  const p0 = { x: at.x + r * Math.cos(a0), y: at.y + r * Math.sin(a0) };
  const p1 = { x: at.x + r * Math.cos(a1), y: at.y + r * Math.sin(a1) };
  const tip = { x: -Math.sin(a1) * dir, y: Math.cos(a1) * dir };
  return (
    <g className={cn(quiet && "opacity-40")} aria-label={`Loop ${loop.label}`}>
      <path d={`M ${p0.x} ${p0.y} A ${r} ${r} 0 1 ${dir > 0 ? 1 : 0} ${p1.x} ${p1.y}`} fill="none" className="stroke-ink-2" strokeWidth={strong ? 2.25 : 1.25} />
      <path d={arrowhead({ x: p1.x + tip.x * 3, y: p1.y + tip.y * 3 }, tip, 6)} className="fill-ink-2" />
      <text x={at.x} y={at.y} textAnchor="middle" dominantBaseline="central" className={cn("fill-ink t-micro tabular-nums", strong ? "font-bold" : "font-semibold")}>
        {loop.label}
      </text>
    </g>
  );
}
