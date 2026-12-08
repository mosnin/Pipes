import type { ReactNode } from "react";
import type { Scene, SceneNode, Shape, Tone } from "@/domain/orggraph";
import { cn } from "@/lib/utils";

/**
 * Draws one organization-map scene (ADR 0010). The geometry is computed on the
 * server by `scene()`; this only maps it to SVG with token classes, so the
 * picture in both themes is the tested geometry. Every node is a link, which
 * puts each one in the tab order with its description as the accessible name.
 */

const STROKE: Record<Tone, string> = {
  ink: "stroke-ink",
  muted: "stroke-ink-4",
  accent: "stroke-accent",
  agent: "stroke-agent",
  positive: "stroke-positive",
  caution: "stroke-caution",
  critical: "stroke-critical"
};

const FILL: Record<Tone, string> = {
  ink: "fill-ink",
  muted: "fill-ink-4",
  accent: "fill-accent",
  agent: "fill-agent",
  positive: "fill-positive",
  caution: "fill-caution",
  critical: "fill-critical"
};

const TEXT: Record<Tone, string> = {
  ink: "fill-ink",
  muted: "fill-ink-3",
  accent: "fill-accent-text",
  agent: "fill-agent-text",
  positive: "fill-positive-text",
  caution: "fill-caution-text",
  critical: "fill-critical-text"
};

const DASH = { solid: undefined, dashed: "5 4", dotted: "1.5 3" } as const;
const OPACITY = { faint: 0.22, normal: 0.6, strong: 1 } as const;
const MARKER_TONES: Tone[] = ["ink", "muted", "accent", "agent", "caution"];

function polygon(x: number, y: number, r: number, shape: Shape): string {
  const pts =
    shape === "diamond"
      ? [[x, y - r], [x + r, y], [x, y + r], [x - r, y]]
      : [[x, y - r], [x + r * 0.95, y + r * 0.75], [x - r * 0.95, y + r * 0.75]];
  return pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ");
}

function Mark({ n }: { n: SceneNode }): ReactNode {
  const { x, y, r, shape, tone } = n;
  if (shape === "circle") return <circle cx={x} cy={y} r={r} className={FILL[tone]} />;
  if (shape === "square") return <rect x={x - r * 0.88} y={y - r * 0.88} width={r * 1.76} height={r * 1.76} rx={Math.min(3, r / 3)} className={FILL[tone]} />;
  if (shape === "box") return <rect x={x - r} y={y - r * 0.7} width={r * 2} height={r * 1.4} rx={2} className={cn("fill-card", STROKE[tone])} strokeWidth={1.5} />;
  if (shape === "ring") return <circle cx={x} cy={y} r={r} className={cn("fill-card", STROKE[tone])} strokeWidth={1.5} />;
  return <polygon points={polygon(x, y, r * 1.1, shape)} className={FILL[tone]} />;
}

export function SceneSvg({ scene, href, label, idPrefix }: { scene: Scene; href: (nodeId: string) => string; label: string; idPrefix: string }): ReactNode {
  const marker = (tone: Tone) => `${idPrefix}-arrow-${tone}`;
  return (
    <svg
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      width={scene.width}
      height={scene.height}
      className="block h-auto w-full max-w-full select-none"
      role="group"
      aria-label={label}
    >
      <defs>
        {MARKER_TONES.map((t) => (
          <marker key={t} id={marker(t)} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0,1 L9,5 L0,9 z" className={FILL[t]} />
          </marker>
        ))}
      </defs>
      <g aria-hidden="true">
        {scene.areas.map((a) => (
          <path
            key={a.id}
            d={a.d}
            className={cn(a.fill ? FILL[a.tone] : "fill-none", STROKE[a.tone])}
            fillOpacity={a.fill ? (a.tone === "muted" ? 0.08 : 0.28) : undefined}
            strokeOpacity={a.fill ? 0.35 : 0.5}
            strokeWidth={1}
            strokeDasharray={a.fill ? undefined : "3 4"}
          />
        ))}
        {scene.edges.map((e) => (
          <path
            key={e.id}
            d={e.d}
            className={cn("fill-none", STROKE[e.tone])}
            strokeWidth={e.width}
            strokeOpacity={OPACITY[e.weight]}
            strokeDasharray={DASH[e.stroke]}
            strokeLinecap="round"
            markerEnd={e.arrow ? `url(#${marker(MARKER_TONES.includes(e.tone) ? e.tone : "ink")})` : undefined}
          />
        ))}
      </g>
      {scene.rects.map((r) => {
        const box = <rect x={r.x} y={r.y} width={r.w} height={r.h} rx={1.5} className={FILL[r.tone]} />;
        return r.nodeId ? (
          <a key={r.id} href={href(r.nodeId)} aria-label={r.title} className="group outline-none">
            <title>{r.title}</title>
            <rect x={r.x - 3} y={r.y - 3} width={r.w + 6} height={r.h + 6} rx={3} className="fill-none stroke-accent opacity-0 group-focus-visible:opacity-100" strokeWidth={2} />
            {box}
          </a>
        ) : (
          <g key={r.id} aria-hidden="true">{box}</g>
        );
      })}
      {scene.nodes.map((n) => (
        <g key={n.id} opacity={n.dim ? 0.28 : 1}>
        <a href={href(n.id)} aria-label={n.title} aria-current={n.selected ? "true" : undefined} className="group outline-none">
          <title>{n.title}</title>
          <circle cx={n.x} cy={n.y} r={Math.max(n.r + 8, 12)} className="fill-transparent" />
          <circle
            cx={n.x}
            cy={n.y}
            r={n.r + 4}
            className={cn("fill-none stroke-accent", n.selected ? "opacity-100" : "opacity-0 group-hover:opacity-60 group-focus-visible:opacity-100")}
            strokeWidth={2}
          />
          <Mark n={n} />
        </a>
        </g>
      ))}
      <g aria-hidden="true">
        {scene.texts.map((t) => (
          <text
            key={t.id}
            x={t.x}
            y={t.y}
            textAnchor={t.anchor}
            fontSize={t.size}
            fontWeight={t.weight === "medium" ? 500 : 400}
            transform={t.rotate ? `rotate(${t.rotate} ${t.x} ${t.y})` : undefined}
            className={cn(TEXT[t.tone], "stroke-card")}
            strokeWidth={3}
            strokeLinejoin="round"
            paintOrder="stroke"
          >
            {t.text}
          </text>
        ))}
      </g>
    </svg>
  );
}
