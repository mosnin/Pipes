/**
 * The organization map's views (ADR 0010). The fifteen layouts of the network
 * taxonomy the owner chose are each a VIEW, kept only when it answers a named
 * operational question with a named algorithm; the two that would need a
 * third dimension are skipped, with the reason, as ADR 0009 rejects 3D.
 *
 * `scene` turns an analysis into plain geometry (discs, paths, labels). It is
 * pure and deterministic, runs on the server, and the React layer only draws
 * what it returns, so what is tested is what is shown.
 */
import { simpleAdjacency } from "@/domain/graph";
import { blastRadius, bottleneck, gates, type NamedLoop, type OrgAnalysis } from "./analysis";
import { blobPath, enclose, f, fit, forceLayout, onCircle, overlaps, packSiblings, placeLabels, polar, TAU, textWidth, truncate, type Circle, type Point } from "./layout";
import { PLAN_LEVELS, type OrgGraph, type OrgNode, type PlanLevel } from "./model";

export const VIEW_IDS = ["rhizome", "area", "convergence", "segmented", "ring", "burst", "ties", "ramification", "elliptical", "implosion", "arc", "flow", "circles"] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export type ViewSpec = {
  id: ViewId;
  /** The taxonomy's name for the layout. */
  layout: string;
  question: string;
  algorithm: string;
  /** Levels this view can be read at; the first is the default. */
  levels: number[];
  /** Centred on one node, which the reader can change. */
  centred: boolean;
};

export const VIEWS: readonly ViewSpec[] = [
  { id: "rhizome", layout: "Organic Rhizome", question: "What does the whole organization look like, and who sits at its centre?", algorithm: "Fruchterman-Reingold placement, discs sized by PageRank", levels: [2, 1, 0], centred: false },
  { id: "area", layout: "Area Grouping", question: "Which groups actually work together, and do they match the apps and teams?", algorithm: "Louvain communities (seeded), modularity", levels: [2, 1], centred: false },
  { id: "convergence", layout: "Radial Convergence", question: "Where do the working groups depend on each other?", algorithm: "Louvain communities, wires between them", levels: [2, 1], centred: false },
  { id: "segmented", layout: "Segmented Radial Convergence", question: "Does strategy reach the work, and does what the work learns come back up?", algorithm: "Plan levels from VSM roles, wires between levels", levels: [2, 1], centred: false },
  { id: "ring", layout: "Centralized Ring", question: "Who does this node work with directly, and how central is each of them?", algorithm: "Ego network, sized by PageRank, default centre by betweenness (Brandes)", levels: [2, 1, 0], centred: true },
  { id: "burst", layout: "Centralized Burst", question: "If this node fails or its policy changes, what does that touch, and how far away?", algorithm: "Breadth-first reachability (blast radius)", levels: [2, 1, 0], centred: true },
  { id: "ties", layout: "Circular Ties", question: "What splits apart if this one node goes?", algorithm: "Articulation points (Hopcroft-Tarjan), components without it", levels: [2, 1], centred: true },
  { id: "ramification", layout: "Ramification", question: "Whom must work pass through to reach each part of the organization?", algorithm: "Dominator tree (Cooper, Harvey and Kennedy)", levels: [2, 1, 0], centred: true },
  { id: "elliptical", layout: "Elliptical Implosion", question: "Which nodes form the dense core, and which hang on at the edge?", algorithm: "k-core decomposition (Batagelj-Zaversnik)", levels: [2, 1], centred: false },
  { id: "implosion", layout: "Radial Implosion", question: "How quickly can each node's work reach everyone else?", algorithm: "Harmonic closeness, rings by rank", levels: [2, 1], centred: false },
  { id: "arc", layout: "Arc Diagram", question: "In what order does work flow, which wires run backwards to close a loop, and which chain sets the pace?", algorithm: "Feedback arc set (Eades-Lin-Smyth, heuristic), critical path on the condensation", levels: [2, 1, 0], centred: false },
  { id: "flow", layout: "Flow Chart", question: "Where does the volume go, and which wires cap how much can get through?", algorithm: "Layered flow (Sankey) on the acyclic part, max-flow and min-cut (Edmonds-Karp)", levels: [0], centred: false },
  { id: "circles", layout: "Scaling Circles", question: "Where does the work in flight sit across apps, teams and systems?", algorithm: "Nested circle packing over the VSM recursion, sized by load", levels: [3], centred: false }
];

export const SKIPPED_LAYOUTS = [
  { layout: "Circled Globe", reason: "A sphere hides half its nodes behind the other half; ADR 0009 rejects 3D views because occlusion hides structure. Radial Convergence answers the same question flat." },
  { layout: "Sphere", reason: "Same as Circled Globe: depth adds occlusion and no information. Organic Rhizome shows the whole graph without it." }
] as const;

export const viewSpec = (id: string): ViewSpec => VIEWS.find((v) => v.id === id) ?? VIEWS[0];

export type Tone = "ink" | "muted" | "accent" | "agent" | "positive" | "caution" | "critical";
export type Shape = "circle" | "square" | "box" | "diamond" | "triangle" | "ring";

export type SceneNode = {
  id: string;
  x: number;
  y: number;
  r: number;
  shape: Shape;
  tone: Tone;
  /** Accessible name and tooltip. */
  title: string;
  selected: boolean;
  dim: boolean;
};

export type SceneEdge = {
  id: string;
  d: string;
  width: number;
  tone: Tone;
  /** solid: material or information; dashed: control; dotted: evaluation. */
  stroke: "solid" | "dashed" | "dotted";
  weight: "faint" | "normal" | "strong";
  arrow: boolean;
};

export type SceneArea = { id: string; d: string; tone: Tone; fill: boolean };
export type SceneText = { id: string; x: number; y: number; text: string; anchor: "start" | "middle" | "end"; size: number; weight: "regular" | "medium"; tone: Tone; rotate?: number };
export type SceneRect = { id: string; x: number; y: number; w: number; h: number; tone: Tone; title: string; nodeId?: string };

export type Scene = {
  view: ViewId;
  width: number;
  height: number;
  nodes: SceneNode[];
  edges: SceneEdge[];
  areas: SceneArea[];
  rects: SceneRect[];
  texts: SceneText[];
  /** The node the view is centred on, when it is centred. */
  focus?: string;
  /** One or two plain sentences: what the view shows right now. The text equivalent. */
  summary: string[];
};

export type SceneInput = {
  analysis: OrgAnalysis;
  full: OrgGraph;
  compact: boolean;
  selected?: string;
  loop?: string;
};

const KIND_STYLE: Record<OrgNode["kind"], { shape: Shape; tone: Tone }> = {
  person: { shape: "circle", tone: "ink" },
  agent: { shape: "square", tone: "agent" },
  stock: { shape: "box", tone: "ink" },
  tool: { shape: "diamond", tone: "muted" },
  data: { shape: "ring", tone: "muted" },
  mandate: { shape: "diamond", tone: "ink" },
  claim: { shape: "triangle", tone: "muted" },
  app: { shape: "ring", tone: "ink" },
  team: { shape: "ring", tone: "ink" },
  system: { shape: "ring", tone: "ink" }
};

const KIND_LABEL: Record<OrgNode["kind"], string> = { person: "person", agent: "agent", stock: "stock", tool: "tool", data: "record", mandate: "mandate", claim: "claim", app: "app", team: "team", system: "system" };

export function describeNode(n: OrgNode, full?: OrgGraph): string {
  const parent = n.parent ? full?.nodes.find((x) => x.id === n.parent)?.name : undefined;
  return `${n.name}, ${KIND_LABEL[n.kind]}${parent ? ` in ${parent}` : ""}`;
}

type Ctx = SceneInput & { W: number; H: number; font: number; pad: number; maxLabel: number; labelBudget: number };

function context(input: SceneInput, wide: { w: number; h: number }, compact: { w: number; h: number }): Ctx {
  const size = input.compact ? compact : wide;
  return { ...input, W: size.w, H: size.h, font: input.compact ? 10 : 11, pad: input.compact ? 12 : 24, maxLabel: input.compact ? 16 : 22, labelBudget: input.compact ? 10 : 28 };
}

const metric = (a: OrgAnalysis, id: string) => a.metrics[a.graph.index.get(id) ?? -1];

function sqrtScale(values: readonly number[], min: number, max: number): (v: number) => number {
  const hi = Math.max(...values, 1e-9);
  return (v) => min + (max - min) * Math.sqrt(Math.max(0, v) / hi);
}

function strokeOf(kind: string): SceneEdge["stroke"] {
  return kind === "control" ? "dashed" : kind === "evaluation" ? "dotted" : "solid";
}

/** A gently bent wire from disc a to disc b, ending at the rims. Bending to one side keeps a pair of opposite wires apart. */
export function bentPath(a: Circle, b: Circle, bend = 0.12): { d: string; mid: Point } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.max(0.01, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const c = { x: (a.x + b.x) / 2 + nx * len * bend, y: (a.y + b.y) / 2 + ny * len * bend };
  const trim = (p: Circle, toward: Point, extra: number) => {
    const ux = toward.x - p.x;
    const uy = toward.y - p.y;
    const l = Math.max(0.01, Math.hypot(ux, uy));
    return { x: p.x + (ux / l) * (p.r + extra), y: p.y + (uy / l) * (p.r + extra) };
  };
  const s = trim(a, c, 1);
  const e = trim(b, c, 3);
  const mid = { x: 0.25 * s.x + 0.5 * c.x + 0.25 * e.x, y: 0.25 * s.y + 0.5 * c.y + 0.25 * e.y };
  return { d: `M${f(s.x)},${f(s.y)} Q${f(c.x)},${f(c.y)} ${f(e.x)},${f(e.y)}`, mid };
}

function sceneNodes(ctx: Ctx, ids: readonly string[], pos: ReadonlyMap<string, Point>, radius: (id: string) => number, dimmed: ReadonlySet<string> = new Set()): SceneNode[] {
  return ids.filter((id) => pos.has(id)).map((id) => {
    const n = ctx.analysis.byId.get(id)!;
    const style = KIND_STYLE[n.kind];
    const p = pos.get(id)!;
    return { id, x: p.x, y: p.y, r: radius(id), shape: style.shape, tone: style.tone, title: describeNode(n, ctx.full), selected: id === ctx.selected, dim: dimmed.has(id) };
  });
}

function sceneEdges(ctx: Ctx, pos: ReadonlyMap<string, Point>, radius: (id: string) => number, opts: { weight?: (e: OrgAnalysis["edges"][number]) => SceneEdge["weight"]; only?: (e: OrgAnalysis["edges"][number]) => boolean; bend?: number } = {}): SceneEdge[] {
  const vols = ctx.analysis.edges.map((e) => e.volume);
  const width = sqrtScale(vols, 0.75, ctx.compact ? 2.5 : 4);
  return ctx.analysis.edges
    .filter((e) => pos.has(e.from) && pos.has(e.to) && e.from !== e.to && (opts.only ? opts.only(e) : true))
    .map((e) => {
      const a = { ...pos.get(e.from)!, r: radius(e.from) };
      const b = { ...pos.get(e.to)!, r: radius(e.to) };
      const touchesSelection = ctx.selected !== undefined && (e.from === ctx.selected || e.to === ctx.selected);
      return {
        id: e.id,
        d: bentPath(a, b, opts.bend ?? 0.12).d,
        width: width(e.volume),
        tone: touchesSelection ? "accent" : "muted",
        stroke: strokeOf(e.kind),
        weight: touchesSelection ? "strong" : opts.weight ? opts.weight(e) : "normal",
        arrow: true
      } satisfies SceneEdge;
    });
}

function labels(ctx: Ctx, nodes: readonly SceneNode[], priority: (id: string) => number, budget = ctx.labelBudget): SceneText[] {
  const ranked = [...nodes].sort((a, b) => priority(b.id) - priority(a.id) || a.id.localeCompare(b.id));
  const chosen = new Set(ranked.slice(0, budget).map((n) => n.id));
  if (ctx.selected) chosen.add(ctx.selected);
  const requests = nodes.filter((n) => chosen.has(n.id)).map((n) => ({ id: n.id, text: truncate(ctx.analysis.byId.get(n.id)!.name, ctx.maxLabel), x: n.x, y: n.y, r: n.r, priority: (n.id === ctx.selected ? 1e9 : 0) + priority(n.id) }));
  return placeLabels(requests, nodes, { width: ctx.W, height: ctx.H }, ctx.font).map((l) => ({ id: `label:${l.id}`, x: l.x, y: l.y, text: l.text, anchor: l.anchor, size: ctx.font, weight: l.id === ctx.selected ? "medium" : "regular", tone: "ink" }));
}

/**
 * Draws a feedback loop over the scene: its hops as strong accent wires, the
 * sign of each hop beside it, two bars across each delayed hop, and the loop's
 * name at its centre (system dynamics convention: R reinforcing, B balancing).
 */
function overlayLoop(ctx: Ctx, scene: Scene, pos: ReadonlyMap<string, Point>, radius: (id: string) => number): void {
  const loop = ctx.loop ? ctx.analysis.loops.find((l) => l.name === ctx.loop) : undefined;
  if (!loop || !loop.nodes.every((id) => pos.has(id))) return;
  const ring = new Set(loop.nodes);
  for (const n of scene.nodes) n.dim = !ring.has(n.id);
  for (const e of scene.edges) e.weight = "faint";
  loop.nodes.forEach((id, i) => {
    const next = loop.nodes[(i + 1) % loop.nodes.length];
    const edge = ctx.analysis.edges.find((e) => e.id === loop.edges[i]);
    const a = { ...pos.get(id)!, r: radius(id) };
    const b = { ...pos.get(next)!, r: radius(next) };
    const { d, mid } = bentPath(a, b, loop.nodes.length === 2 ? 0.25 : 0.12);
    scene.edges.push({ id: `loop:${loop.name}:${i}`, d, width: 2.5, tone: "accent", stroke: "solid", weight: "strong", arrow: true });
    const sign = edge?.polarity === "+" ? "+" : edge?.polarity === "-" ? "−" : "?";
    scene.texts.push({ id: `loop:${loop.name}:sign:${i}`, x: mid.x, y: mid.y - 4, text: sign, anchor: "middle", size: ctx.font + 2, weight: "medium", tone: "accent" });
    if (edge?.delay) {
      const ang = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
      for (const off of [-2, 2]) {
        const cx = mid.x + Math.cos(ang - Math.PI / 2) * off;
        const cy = mid.y + Math.sin(ang - Math.PI / 2) * off;
        const p = polar(cx, cy, 5, ang);
        const q = polar(cx, cy, -5, ang);
        scene.edges.push({ id: `loop:${loop.name}:delay:${i}:${off}`, d: `M${f(p.x)},${f(p.y)} L${f(q.x)},${f(q.y)}`, width: 1.5, tone: "accent", stroke: "solid", weight: "strong", arrow: false });
      }
    }
  });
  const cx = loop.nodes.reduce((t, id) => t + pos.get(id)!.x, 0) / loop.nodes.length;
  const cy = loop.nodes.reduce((t, id) => t + pos.get(id)!.y, 0) / loop.nodes.length;
  scene.texts.push({ id: `loop:${loop.name}:name`, x: cx, y: cy + 4, text: loop.name, anchor: "middle", size: ctx.font + 3, weight: "medium", tone: "accent" });
}

function base(ctx: Ctx, view: ViewId): Scene {
  return { view, width: ctx.W, height: ctx.H, nodes: [], edges: [], areas: [], rects: [], texts: [], summary: [] };
}

const nameOf = (ctx: Ctx, id: string) => ctx.analysis.byId.get(id)?.name ?? ctx.full.nodes.find((n) => n.id === id)?.name ?? id;

function argmax(ids: readonly string[], score: (id: string) => number): string | undefined {
  let best: string | undefined;
  for (const id of ids) if (best === undefined || score(id) > score(best) + 1e-12) best = id;
  return best;
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

// ---------------------------------------------------------------- views

function rhizome(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const ids = a.graph.ids;
  const size = sqrtScale(a.metrics.map((m) => m.pageRank), ctx.compact ? 3 : 4, ctx.compact ? 9 : 14);
  const radius = (id: string) => size(metric(a, id).pageRank);
  // Parts of one or two nodes would only be flung to the edges by the
  // repulsion and squeeze the rest into the middle, so they sit in a row along
  // the bottom and the force layout gets the connected body alone.
  const root = ids.map((_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const e of a.graph.arcs) root[find(e.from)] = find(e.to);
  const partSize = new Map<number, number>();
  ids.forEach((_, i) => partSize.set(find(i), (partSize.get(find(i)) ?? 0) + 1));
  const body = ids.map((_, i) => i).filter((i) => partSize.get(find(i))! > 2);
  const loose = ids.map((_, i) => i).filter((i) => partSize.get(find(i))! <= 2);
  const strip = loose.length ? (ctx.compact ? 34 : 44) : 0;
  const local = new Map(body.map((i, k) => [i, k]));
  const links = a.graph.arcs.filter((e) => local.has(e.from) && local.has(e.to)).map((e) => ({ a: local.get(e.from)!, b: local.get(e.to)!, w: e.weight }));
  const pts = forceLayout(body.length, links, { width: ctx.W, height: ctx.H - strip, pad: ctx.pad }, body.map((i) => radius(ids[i])), 7);
  const pos = new Map<string, Point>(body.map((i, k) => [ids[i], pts[k]]));
  const step = Math.min(ctx.compact ? 26 : 40, (ctx.W - 2 * ctx.pad) / Math.max(1, loose.length));
  loose.forEach((i, k) => pos.set(ids[i], { x: ctx.W / 2 + (k - (loose.length - 1) / 2) * step, y: ctx.H - ctx.pad - 10 }));
  const scene = base(ctx, "rhizome");
  scene.edges = sceneEdges(ctx, pos, radius, { weight: () => "faint" });
  scene.nodes = sceneNodes(ctx, ids, pos, radius);
  const apart = new Set(loose.map((i) => ids[i]));
  scene.texts = labels(ctx, scene.nodes, (id) => metric(a, id).pageRank + (apart.has(id) ? 1 : 0));
  overlayLoop(ctx, scene, pos, radius);
  const top = [...a.metrics].sort((x, y) => y.pageRank - x.pageRank).slice(0, 3).map((m) => nameOf(ctx, m.id));
  scene.summary = [`${ids.length} nodes and ${a.edges.length} wires. The organization runs most through ${top.join(", ")} (PageRank).${apart.size ? ` ${apart.size} sit apart from the rest, along the bottom.` : ""}`];
  return scene;
}

function area(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const ids = a.graph.ids;
  const groups = new Map<number, string[]>();
  ids.forEach((id, v) => groups.set(a.communities.of[v], [...(groups.get(a.communities.of[v]) ?? []), id]));
  const list = [...groups.entries()].sort((x, y) => x[0] - y[0]);
  const r0 = ctx.compact ? 4 : 5;
  const discs = packSiblings(list.map(([, m]) => Math.sqrt(m.length) * (ctx.compact ? 17 : 30) + 12), ctx.compact ? 10 : 26);
  const centres = fit(discs, discs.map((d) => d.r), { width: ctx.W, height: ctx.H, pad: ctx.pad });
  const scale = (() => {
    const e = enclose(discs);
    return Math.min((ctx.W - 2 * ctx.pad) / (2 * e.r), (ctx.H - 2 * ctx.pad) / (2 * e.r), 2.2);
  })();
  const pos = new Map<string, Point>();
  const scene = base(ctx, "area");
  list.forEach(([g, members], gi) => {
    const disc = { ...centres[gi], r: discs[gi].r * scale };
    const local = new Map(members.map((id, i) => [id, i]));
    const links = a.edges.filter((e) => local.has(e.from) && local.has(e.to)).map((e) => ({ a: local.get(e.from)!, b: local.get(e.to)!, w: e.volume }));
    const side = disc.r * 1.35;
    const pts = forceLayout(members.length, links, { width: side, height: side, pad: 6 }, members.map(() => r0 + (ctx.compact ? 3 : 7)), 11 + g, 160);
    members.forEach((id, i) => pos.set(id, { x: disc.x - side / 2 + pts[i].x, y: disc.y - side / 2 + pts[i].y }));
    const owners = new Map<string, number>();
    for (const id of members) owners.set(metric(a, id).owner, (owners.get(metric(a, id).owner) ?? 0) + 1);
    const [topOwner, count] = [...owners.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
    scene.areas.push({ id: `group:${g}`, d: blobPath(members.map((id) => pos.get(id)!), ctx.compact ? 9 : 14), tone: "muted", fill: true });
    const top = Math.min(...members.map((id) => pos.get(id)!.y)) - (ctx.compact ? 13 : 19);
    const text = `${g + 1} · ${truncate(nameOf(ctx, topOwner), ctx.compact ? 10 : 14)}, ${count} of ${members.length}`;
    scene.texts.push({ id: `group-label:${g}`, x: disc.x, y: Math.max(ctx.font + 2, top), text, anchor: "middle", size: ctx.font, weight: "medium", tone: "ink" });
  });
  const radius = () => r0;
  const community = (id: string) => metric(a, id).community;
  scene.edges = sceneEdges(ctx, pos, radius, { weight: (e) => (community(e.from) === community(e.to) ? "faint" : "normal"), bend: 0.08 });
  scene.nodes = sceneNodes(ctx, ids, pos, radius);
  scene.texts.push(...labels(ctx, scene.nodes, (id) => metric(a, id).betweenness + metric(a, id).pageRank, ctx.compact ? 6 : 18).filter((l) => !scene.texts.some((g) => Math.abs(g.y - l.y) < ctx.font + 2 && Math.abs(g.x - l.x) < (textWidth(g.text, g.size) + textWidth(l.text, l.size)) / 2 + 4)));
  overlayLoop(ctx, scene, pos, radius);
  const misplaced = ids.filter((id) => {
    const members = groups.get(community(id))!;
    const own = members.filter((m) => metric(a, m).owner === metric(a, id).owner).length;
    return own * 2 < members.length;
  }).length;
  scene.summary = [
    `${a.communities.count} working groups found by Louvain, modularity ${a.communities.modularity.toFixed(2)}. Each label gives the app or team most of a group belongs to and how many of its members do.`,
    `${misplaced} of ${ids.length} nodes work mostly with a group that belongs to a different app or team.`
  ];
  return scene;
}

/** Positions on one circle, grouped, with a gap between groups. Returns the angle of each node too. */
function groupedCircle(ctx: Ctx, groups: ReadonlyArray<readonly string[]>, r: number, gapShare = 0.06): { pos: Map<string, Point>; angle: Map<string, number>; spans: Array<[number, number]> } {
  const total = groups.reduce((t, g) => t + g.length, 0);
  const gap = (TAU * gapShare) / Math.max(1, groups.length);
  const step = (TAU - gap * groups.length) / Math.max(1, total);
  const pos = new Map<string, Point>();
  const angle = new Map<string, number>();
  const spans: Array<[number, number]> = [];
  let a = -Math.PI / 2 + gap / 2;
  for (const g of groups) {
    const start = a;
    for (const id of g) {
      const mid = a + step / 2;
      pos.set(id, polar(ctx.W / 2, ctx.H / 2, r, mid));
      angle.set(id, mid);
      a += step;
    }
    spans.push([start, a]);
    a += gap;
  }
  return { pos, angle, spans };
}

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const p = polar(cx, cy, r, a0);
  const q = polar(cx, cy, r, a1);
  return `M${f(p.x)},${f(p.y)} A${f(r)},${f(r)} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${f(q.x)},${f(q.y)}`;
}

/** Labels set radially outside a circle, left half flipped so text reads left to right; dropped where neighbours would collide. */
/** Longest name a radial label shows, and the room it needs outside the circle. */
const radialChars = (ctx: Ctx) => (ctx.compact ? 11 : 20);
const radialRoom = (ctx: Ctx) => textWidth("n".repeat(radialChars(ctx)), ctx.font) + (ctx.compact ? 14 : 24);

function radialLabels(ctx: Ctx, ids: readonly string[], angle: ReadonlyMap<string, number>, r: number, priority: (id: string) => number): SceneText[] {
  const minGap = (ctx.font + 1) / r;
  const chosen: string[] = [];
  for (const id of [...ids].sort((x, y) => (y === ctx.selected ? 1 : 0) - (x === ctx.selected ? 1 : 0) || priority(y) - priority(x) || x.localeCompare(y))) {
    const a = angle.get(id)!;
    if (chosen.every((c) => Math.abs(Math.atan2(Math.sin(a - angle.get(c)!), Math.cos(a - angle.get(c)!))) >= minGap)) chosen.push(id);
  }
  return chosen.map((id) => {
    const a = angle.get(id)!;
    const p = polar(ctx.W / 2, ctx.H / 2, r + 8, a);
    const deg = (a * 180) / Math.PI;
    const left = Math.cos(a) < 0;
    return { id: `label:${id}`, x: p.x, y: p.y, text: truncate(nameOf(ctx, id), radialChars(ctx)), anchor: left ? "end" : "start", size: ctx.font, weight: id === ctx.selected ? "medium" : "regular", tone: "ink", rotate: left ? deg + 180 : deg };
  });
}

function chords(ctx: Ctx, pos: ReadonlyMap<string, Point>, keep: (from: string, to: string) => boolean, tone: (from: string, to: string) => Tone, pull = 0.15): SceneEdge[] {
  const width = sqrtScale(ctx.analysis.edges.map((e) => e.volume), 0.75, ctx.compact ? 2.5 : 4);
  const c = { x: ctx.W / 2, y: ctx.H / 2 };
  return ctx.analysis.edges
    .filter((e) => pos.has(e.from) && pos.has(e.to) && e.from !== e.to && keep(e.from, e.to))
    .map((e) => {
      const p = pos.get(e.from)!;
      const q = pos.get(e.to)!;
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const k = { x: m.x + (c.x - m.x) * (1 - pull), y: m.y + (c.y - m.y) * (1 - pull) };
      const sel = ctx.selected !== undefined && (e.from === ctx.selected || e.to === ctx.selected);
      return { id: e.id, d: `M${f(p.x)},${f(p.y)} Q${f(k.x)},${f(k.y)} ${f(q.x)},${f(q.y)}`, width: width(e.volume), tone: sel ? "accent" : tone(e.from, e.to), stroke: strokeOf(e.kind), weight: sel ? "strong" : "normal", arrow: false } satisfies SceneEdge;
    });
}

function convergence(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const community = (id: string) => metric(a, id).community;
  const groups = Array.from({ length: a.communities.count }, (_, g) => a.graph.ids.filter((id) => community(id) === g).sort((x, y) => metric(a, x).owner.localeCompare(metric(a, y).owner) || x.localeCompare(y)));
  const r = Math.min(ctx.W, ctx.H) / 2 - radialRoom(ctx);
  const { pos, angle, spans } = groupedCircle(ctx, groups, r);
  const scene = base(ctx, "convergence");
  spans.forEach(([s, e], g) => {
    scene.areas.push({ id: `segment:${g}`, d: arcPath(ctx.W / 2, ctx.H / 2, r - 10, s, e), tone: "ink", fill: false });
    const mid = polar(ctx.W / 2, ctx.H / 2, r - 22, (s + e) / 2);
    scene.texts.push({ id: `segment-label:${g}`, x: mid.x, y: mid.y + 4, text: String(g + 1), anchor: "middle", size: ctx.font, weight: "medium", tone: "muted" });
  });
  const cross = (x: string, y: string) => community(x) !== community(y);
  scene.edges = chords(ctx, pos, cross, () => "muted");
  const radius = () => (ctx.compact ? 3 : 4);
  scene.nodes = sceneNodes(ctx, a.graph.ids, pos, radius);
  scene.texts.push(...radialLabels(ctx, a.graph.ids, angle, r, (id) => metric(a, id).betweenness));
  overlayLoop(ctx, scene, pos, radius);
  const between = new Map<string, number>();
  for (const e of a.edges) if (cross(e.from, e.to)) {
    const k = [community(e.from), community(e.to)].sort((x, y) => x - y).map((x) => x + 1).join(" and ");
    between.set(k, (between.get(k) ?? 0) + e.volume);
  }
  const [pair, vol] = [...between.entries()].sort((x, y) => y[1] - x[1])[0] ?? ["none", 0];
  scene.summary = [`${a.edges.filter((e) => cross(e.from, e.to)).length} of ${a.edges.length} wires cross between the ${a.communities.count} groups (numbered inside the circle). The busiest crossing is between groups ${pair}, ${Math.round(vol)} items a week.`];
  return scene;
}

const LEVEL_NAME: Record<PlanLevel, string> = { strategic: "Strategic", tactical: "Tactical", operational: "Operational" };

function segmented(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const level = (id: string) => metric(a, id).planLevel;
  const groups = PLAN_LEVELS.map((l) => a.graph.ids.filter((id) => level(id) === l).sort((x, y) => metric(a, x).owner.localeCompare(metric(a, y).owner) || x.localeCompare(y)));
  const r = Math.min(ctx.W, ctx.H) / 2 - radialRoom(ctx);
  const { pos, angle, spans } = groupedCircle(ctx, groups, r, 0.12);
  const scene = base(ctx, "segmented");
  const rank = (l: PlanLevel) => PLAN_LEVELS.indexOf(l);
  spans.forEach(([s, e], g) => {
    scene.areas.push({ id: `segment:${g}`, d: arcPath(ctx.W / 2, ctx.H / 2, r - 10, s, e), tone: "ink", fill: false });
    const mid = polar(ctx.W / 2, ctx.H / 2, r - 26, (s + e) / 2);
    scene.texts.push({ id: `segment-label:${g}`, x: mid.x, y: mid.y + 4, text: LEVEL_NAME[PLAN_LEVELS[g]], anchor: "middle", size: ctx.font, weight: "medium", tone: "ink" });
  });
  scene.edges = chords(ctx, pos, (x, y) => level(x) !== level(y), (x, y) => (rank(level(x)) > rank(level(y)) ? "accent" : "muted"));
  for (const e of scene.edges) {
    const edge = a.edges.find((x) => x.id === e.id)!;
    if (rank(level(edge.from)) > rank(level(edge.to))) e.stroke = e.stroke === "solid" ? "dashed" : e.stroke;
  }
  const radius = () => (ctx.compact ? 3 : 4);
  scene.nodes = sceneNodes(ctx, a.graph.ids, pos, radius);
  scene.texts.push(...radialLabels(ctx, a.graph.ids, angle, r, (id) => metric(a, id).pageRank));
  overlayLoop(ctx, scene, pos, radius);
  let down = 0, up = 0;
  for (const e of a.edges) {
    const d = rank(level(e.to)) - rank(level(e.from));
    if (d > 0) down += e.volume;
    if (d < 0) up += e.volume;
  }
  const strategicToOps = a.edges.filter((e) => level(e.from) === "strategic" && level(e.to) === "operational").length;
  const opsToStrategic = a.edges.filter((e) => level(e.from) === "operational" && level(e.to) === "strategic").length;
  scene.summary = [
    `${Math.round(down)} items a week flow down the plan levels (muted) and ${Math.round(up)} come back up (blue, dashed).`,
    `${strategicToOps} wires go from strategic straight to operational, and ${opsToStrategic} from operational straight to strategic.`
  ];
  return scene;
}

function defaultCentre(ctx: Ctx, score: (id: string) => number): string | undefined {
  if (ctx.selected && ctx.analysis.byId.has(ctx.selected)) return ctx.selected;
  return argmax(ctx.analysis.graph.ids, score);
}

function ring(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const centre = defaultCentre(ctx, (id) => metric(a, id).betweenness);
  const scene = base(ctx, "ring");
  if (!centre) return { ...scene, summary: ["Nothing to show at this level."] };
  scene.focus = centre;
  const outs = new Set(a.edges.filter((e) => e.from === centre && e.to !== centre).map((e) => e.to));
  const ins = new Set(a.edges.filter((e) => e.to === centre && e.from !== centre).map((e) => e.from));
  const ring = [...new Set([...outs, ...ins])].sort((x, y) => metric(a, x).owner.localeCompare(metric(a, y).owner) || x.localeCompare(y));
  const size = sqrtScale(ring.map((id) => metric(a, id).pageRank), ctx.compact ? 4 : 6, ctx.compact ? 11 : 20);
  const R = Math.min(ctx.W, ctx.H) / 2 - (ctx.compact ? 60 : 120);
  const pts = onCircle(ring.length, ctx.W / 2, ctx.H / 2, R);
  const pos = new Map<string, Point>([[centre, { x: ctx.W / 2, y: ctx.H / 2 }], ...ring.map((id, i): [string, Point] => [id, pts[i]])]);
  const radius = (id: string) => (id === centre ? (ctx.compact ? 12 : 18) : size(metric(a, id).pageRank));
  const sel = { ...ctx, selected: centre };
  scene.edges = sceneEdges(sel, pos, radius, { only: (e) => e.from === centre || e.to === centre, bend: 0.06 });
  scene.nodes = sceneNodes(sel, [centre, ...ring], pos, radius);
  scene.texts = labels(sel, scene.nodes, (id) => metric(a, id).pageRank, 99);
  overlayLoop(ctx, scene, pos, radius);
  const m = metric(a, centre);
  scene.summary = [`${nameOf(ctx, centre)} sends work to ${outs.size} and receives from ${ins.size}. Betweenness ${pct(m.betweenness)}, PageRank ${pct(m.pageRank)}. Neighbours are sized by PageRank.`];
  return scene;
}

/** Radial tree: angles by leaf count, radius by depth. */
function radialTree(ctx: Ctx, root: string, children: ReadonlyMap<string, string[]>, ringRadius: (depth: number) => number): Map<string, Point> {
  // Each subtree gets an angle in proportion to how many nodes it holds, so a long chain gets room as well as a wide fan.
  const size = new Map<string, number>();
  const count = (id: string): number => {
    const n = 1 + (children.get(id) ?? []).reduce((t, k) => t + count(k), 0);
    size.set(id, n);
    return n;
  };
  count(root);
  const pos = new Map<string, Point>([[root, { x: ctx.W / 2, y: ctx.H / 2 }]]);
  const place = (id: string, a0: number, a1: number, depth: number) => {
    const kids = children.get(id) ?? [];
    const total = kids.reduce((t, k) => t + size.get(k)!, 0);
    let a = a0;
    for (const k of kids) {
      const span = ((a1 - a0) * size.get(k)!) / Math.max(1, total);
      pos.set(k, polar(ctx.W / 2, ctx.H / 2, ringRadius(depth), a + span / 2));
      place(k, a, a + span, depth + 1);
      a += span;
    }
  };
  place(root, -Math.PI / 2, (3 * Math.PI) / 2, 1);
  return pos;
}

function depthOf(children: ReadonlyMap<string, string[]>, root: string): number {
  const kids = children.get(root) ?? [];
  return kids.length ? 1 + Math.max(...kids.map((k) => depthOf(children, k))) : 0;
}

function burst(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const centre = defaultCentre(ctx, (id) => metric(a, id).downstream + metric(a, id).pageRank);
  const scene = base(ctx, "burst");
  if (!centre) return { ...scene, summary: ["Nothing to show at this level."] };
  scene.focus = centre;
  const adj = simpleAdjacency(a.graph);
  const start = a.graph.index.get(centre)!;
  const parent = new Map<number, number>([[start, -1]]);
  const queue = [start];
  for (let h = 0; h < queue.length; h++) for (const w of adj[queue[h]]) if (!parent.has(w)) { parent.set(w, queue[h]); queue.push(w); }
  const children = new Map<string, string[]>();
  for (const [v, p] of parent) if (p >= 0) children.set(a.graph.ids[p], [...(children.get(a.graph.ids[p]) ?? []), a.graph.ids[v]]);
  for (const list of children.values()) list.sort((x, y) => metric(a, x).owner.localeCompare(metric(a, y).owner) || x.localeCompare(y));
  const depth = Math.max(1, depthOf(children, centre));
  // Rings spaced by the square root of the hop count: the near rings, where most nodes are, get the room.
  const outer = Math.min(ctx.W, ctx.H) / 2 - (ctx.compact ? 34 : 70);
  const ringRadius = (d: number) => outer * Math.sqrt(d / depth);
  const pos = radialTree(ctx, centre, children, ringRadius);
  for (let d = 1; d <= depth; d++) {
    const r = ringRadius(d);
    scene.areas.push({ id: `hop:${d}`, d: `M${f(ctx.W / 2 + r)},${f(ctx.H / 2)} A${f(r)},${f(r)} 0 1 1 ${f(ctx.W / 2 - r)},${f(ctx.H / 2)} A${f(r)},${f(r)} 0 1 1 ${f(ctx.W / 2 + r)},${f(ctx.H / 2)}`, tone: "muted", fill: false });
  }
  const radius = (id: string) => (id === centre ? (ctx.compact ? 9 : 12) : ctx.compact ? 3.5 : 5);
  const sel = { ...ctx, selected: centre };
  const treeEdges = new Set<string>();
  for (const [v, p] of parent) if (p >= 0) treeEdges.add(`${a.graph.ids[p]}>${a.graph.ids[v]}`);
  scene.edges = sceneEdges(sel, pos, radius, { only: (e) => treeEdges.has(`${e.from}>${e.to}`), bend: 0 }).map((e) => ({ ...e, tone: "muted", weight: "normal" }));
  scene.nodes = sceneNodes(sel, [...pos.keys()], pos, radius);
  scene.texts.push(...labels(sel, scene.nodes, (id) => -(blastRadius(a, centre).find((b) => b.id === id)?.hops ?? 0) * 10 + metric(a, id).pageRank));
  // Ring names where they collide with nothing: the first ring, then every few.
  const taken = scene.texts.map((t) => ({ x: t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - textWidth(t.text, t.size) : t.x - textWidth(t.text, t.size) / 2, y: t.y - t.size, w: textWidth(t.text, t.size), h: t.size * 1.25 }));
  const discs = scene.nodes.map((n) => ({ x: n.x - n.r, y: n.y - n.r, w: 2 * n.r, h: 2 * n.r }));
  const every = depth > 8 ? 4 : depth > 4 ? 2 : 1;
  for (let d = 1; d <= depth; d++) {
    if (d !== 1 && d !== depth && d % every !== 0) continue;
    const text = `${d} hop${d > 1 ? "s" : ""}`;
    const size = ctx.font - 1;
    const y = ctx.H / 2 - ringRadius(d) - 3;
    const box = { x: ctx.W / 2 + 3, y: y - size, w: textWidth(text, size), h: size * 1.25 };
    if ([...taken, ...discs].some((b) => overlaps(box, b))) continue;
    taken.push(box);
    scene.texts.push({ id: `hop-label:${d}`, x: box.x, y, text, anchor: "start", size, weight: "regular", tone: "muted" });
  }
  overlayLoop(ctx, scene, pos, radius);
  const radiusList = blastRadius(a, centre);
  scene.summary = [`A change at ${nameOf(ctx, centre)} reaches ${radiusList.length} of ${a.graph.ids.length - 1} other nodes, ${radiusList.filter((b) => b.hops === 1).length} directly and the farthest in ${depth} hops.`];
  return scene;
}

function ties(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const ids = a.graph.ids;
  const { adj } = (() => {
    const out: string[][] = ids.map(() => []);
    for (const e of a.edges) if (e.from !== e.to) { out[a.graph.index.get(e.from)!].push(e.to); out[a.graph.index.get(e.to)!].push(e.from); }
    return { adj: out };
  })();
  const split = (p: string) => {
    const seen = new Set([p]);
    const comps: string[][] = [];
    for (const s of ids) {
      if (seen.has(s)) continue;
      const comp = [s];
      seen.add(s);
      for (let h = 0; h < comp.length; h++) for (const w of adj[a.graph.index.get(comp[h])!]) if (!seen.has(w)) { seen.add(w); comp.push(w); }
      comps.push(comp);
    }
    return comps.sort((x, y) => y.length - x.length || x[0].localeCompare(y[0]));
  };
  const points = ids.filter((id) => metric(a, id).articulation);
  const cutOff = (p: string) => { const c = split(p); return c.slice(1).reduce((t, x) => t + x.length, 0); };
  const centre = ctx.selected && points.includes(ctx.selected) ? ctx.selected : argmax(points, (id) => cutOff(id) + metric(a, id).betweenness);
  const scene = base(ctx, "ties");
  if (!centre) return { ...scene, summary: ["No single node splits the organization at this level."] };
  scene.focus = centre;
  const comps = split(centre).filter((c) => c.some((id) => adj[a.graph.index.get(id)!].includes(centre)));
  // A big part is drawn as one disc with its size (its inside is not the question here); a small one shows its members by name.
  const SMALL = ctx.compact ? 5 : 8;
  const nodeR = ctx.compact ? 3.5 : 5;
  const radius = (id: string) => (id === centre ? (ctx.compact ? 10 : 14) : nodeR);
  const shapes = comps.map((c) => {
    if (c.length > SMALL) return { big: true, members: c, circles: [] as Circle[], encl: { x: 0, y: 0, r: Math.min(ctx.compact ? 46 : 92, (ctx.compact ? 12 : 20) + Math.sqrt(c.length) * (ctx.compact ? 5 : 9)) } };
    const circles = packSiblings(c.map(() => nodeR + (ctx.compact ? 10 : 18)), 2);
    return { big: false, members: c, circles, encl: enclose(circles, ctx.compact ? 2 : 4) };
  });
  const maxR = Math.max(...shapes.map((x) => x.encl.r));
  const R = Math.max(ctx.compact ? 70 : 140, Math.min(ctx.W, ctx.H) / 2 - (ctx.compact ? 16 : 36) - maxR);
  const centresOf = onCircle(comps.length, ctx.W / 2, ctx.H / 2, R, comps.length === 2 ? -Math.PI : -Math.PI / 2);
  const pos = new Map<string, Point>([[centre, { x: ctx.W / 2, y: ctx.H / 2 }]]);
  const discOf = new Map<string, Circle>();
  const sel = { ...ctx, selected: centre };
  shapes.forEach((shape, k) => {
    const c0 = centresOf[k];
    const e = shape.encl;
    scene.areas.push({ id: `cluster:${k}`, d: `M${f(c0.x + e.r)},${f(c0.y)} A${f(e.r)},${f(e.r)} 0 1 1 ${f(c0.x - e.r)},${f(c0.y)} A${f(e.r)},${f(e.r)} 0 1 1 ${f(c0.x + e.r)},${f(c0.y)}`, tone: "muted", fill: true });
    if (shape.big) {
      for (const id of shape.members) discOf.set(id, { x: c0.x, y: c0.y, r: e.r });
      const owners = new Map<string, number>();
      for (const id of shape.members) owners.set(metric(a, id).owner, (owners.get(metric(a, id).owner) ?? 0) + 1);
      const top = [...owners.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 2).map(([id]) => truncate(nameOf(ctx, id), 12));
      scene.texts.push({ id: `cluster-count:${k}`, x: c0.x, y: c0.y - 2, text: `${shape.members.length} nodes`, anchor: "middle", size: ctx.font + 1, weight: "medium", tone: "ink" });
      scene.texts.push({ id: `cluster-owners:${k}`, x: c0.x, y: c0.y + ctx.font + 2, text: `${top.join(", ")} and more`, anchor: "middle", size: ctx.font - 1, weight: "regular", tone: "muted" });
    } else shape.members.forEach((id, i) => pos.set(id, { x: c0.x + shape.circles[i].x - e.x, y: c0.y + shape.circles[i].y - e.y }));
  });
  // Wires to and from a big part land on its rim, merged by direction.
  const toDisc = new Map<string, { from: Circle; to: Circle; volume: number; kind: string; touches: boolean }>();
  for (const e of a.edges) {
    if (e.from === e.to) continue;
    const fromDisc = discOf.get(e.from);
    const toD = discOf.get(e.to);
    if (!fromDisc && !toD) continue;
    if (fromDisc && toD) continue;
    const other = fromDisc ? e.to : e.from;
    if (!pos.has(other)) continue;
    const key = `${fromDisc ? "out" : "in"}|${other}`;
    const p = { ...pos.get(other)!, r: radius(other) };
    const prev = toDisc.get(key);
    toDisc.set(key, { from: fromDisc ?? p, to: toD ?? p, volume: (prev?.volume ?? 0) + e.volume, kind: e.kind, touches: other === centre });
  }
  const width = sqrtScale(a.edges.map((e) => e.volume), 0.75, ctx.compact ? 2.5 : 4);
  for (const [key, w] of toDisc) scene.edges.push({ id: `disc:${key}`, d: bentPath(w.from, w.to, 0.1).d, width: width(w.volume), tone: w.touches ? "accent" : "muted", stroke: strokeOf(w.kind), weight: w.touches ? "strong" : "normal", arrow: true });
  scene.edges.push(...sceneEdges(sel, pos, radius, { bend: 0.1 }));
  scene.nodes = sceneNodes(sel, [...pos.keys()], pos, radius);
  scene.texts.push(...labels(sel, scene.nodes, (id) => (id === centre ? 1 : 0), 99));
  overlayLoop(ctx, scene, pos, radius);
  const cut = comps.slice(1).reduce((t, c) => t + c.length, 0);
  scene.summary = [
    `Without ${nameOf(ctx, centre)}, the ${comps.reduce((t, c) => t + c.length, 0)} nodes it joins fall into ${comps.length} parts, and ${cut} of them lose their link to the largest. ${points.length} nodes at this level are single points of failure like this.`
  ];
  return scene;
}

function ramification(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const root = defaultCentre(ctx, (id) => metric(a, id).downstream * 10 + metric(a, id).pageRank);
  const scene = base(ctx, "ramification");
  if (!root) return { ...scene, summary: ["Nothing to show at this level."] };
  scene.focus = root;
  const { idom, dominated } = gates(a, root);
  const children = new Map<string, string[]>();
  idom.forEach((d, v) => { if (d !== -1 && d !== v) children.set(a.graph.ids[d], [...(children.get(a.graph.ids[d]) ?? []), a.graph.ids[v]]); });
  for (const list of children.values()) list.sort((x, y) => dominated[a.graph.index.get(y)!] - dominated[a.graph.index.get(x)!] || x.localeCompare(y));
  // An outline, one row per node, indented by depth: a deep dominator tree stays readable at any width, and no label can collide.
  const rowH = ctx.compact ? 20 : 22;
  const indent = ctx.compact ? 11 : 18;
  const rows: Array<{ id: string; depth: number; parent?: string }> = [];
  const walk = (id: string, depth: number, parent?: string) => {
    rows.push({ id, depth, parent });
    for (const k of children.get(id) ?? []) walk(k, depth + 1, id);
  };
  walk(root, 0);
  scene.height = ctx.pad * 2 + rows.length * rowH;
  const r = ctx.compact ? 3.5 : 4.5;
  const pos = new Map(rows.map((row, i) => [row.id, { x: ctx.pad + r + row.depth * indent, y: ctx.pad + i * rowH + rowH / 2 }]));
  const radius = (id: string) => (id === root ? r + 2 : r);
  for (const row of rows) {
    if (!row.parent) continue;
    const p = pos.get(row.parent)!;
    const c = pos.get(row.id)!;
    scene.edges.push({ id: `dom:${row.parent}>${row.id}`, d: `M${f(p.x)},${f(p.y + radius(row.parent) + 1)} V${f(c.y)} H${f(c.x - r - 2)}`, width: 1, tone: "muted", stroke: "solid", weight: "normal", arrow: false });
  }
  scene.nodes = sceneNodes({ ...ctx, selected: root }, rows.map((row) => row.id), pos, radius);
  for (const row of rows) {
    const p = pos.get(row.id)!;
    const n = dominated[a.graph.index.get(row.id)!];
    const count = n > 0 ? `${n}` : "";
    const room = ctx.W - ctx.pad - (p.x + r + 6) - (count ? textWidth(count, ctx.font) + 12 : 0);
    scene.texts.push({ id: `label:${row.id}`, x: p.x + radius(row.id) + 6, y: p.y + ctx.font * 0.35, text: truncate(nameOf(ctx, row.id), Math.max(4, Math.floor(room / (ctx.font * 0.58)))), anchor: "start", size: ctx.font, weight: row.id === root || n > 0 ? "medium" : "regular", tone: "ink" });
    if (count) scene.texts.push({ id: `gated:${row.id}`, x: ctx.W - ctx.pad, y: p.y + ctx.font * 0.35, text: count, anchor: "end", size: ctx.font, weight: "regular", tone: "muted" });
  }
  scene.texts.push({ id: "gated-head", x: ctx.W - ctx.pad, y: ctx.pad - 6, text: "behind it", anchor: "end", size: ctx.font - 1, weight: "regular", tone: "muted" });
  const gatesList = a.graph.ids.filter((id) => id !== root && dominated[a.graph.index.get(id)!] > 0).sort((x, y) => dominated[a.graph.index.get(y)!] - dominated[a.graph.index.get(x)!]);
  scene.summary = [
    `Starting from ${nameOf(ctx, root)}, which reaches ${pos.size - 1} nodes. A parent in this tree is a gate: every path to its children passes through it.`,
    gatesList.length ? `The biggest gate is ${nameOf(ctx, gatesList[0])}, which ${dominated[a.graph.index.get(gatesList[0])!]} nodes cannot be reached without.` : "No node below the root is a gate."
  ];
  return scene;
}

function concentric(ctx: Ctx, view: ViewId, rankOf: (id: string) => number, rings: number, elliptical: boolean, only?: (e: OrgAnalysis["edges"][number]) => boolean): { scene: Scene; ringOf: Map<string, number> } {
  const a = ctx.analysis;
  const ids = [...a.graph.ids];
  const ringOf = new Map(ids.map((id) => [id, rankOf(id)]));
  const scene = base(ctx, view);
  const rx = ctx.W / 2 - (ctx.compact ? 18 : 40);
  const ry = elliptical ? ctx.H / 2 - (ctx.compact ? 18 : 30) : rx;
  const fitR = Math.min(rx, ctx.H / 2 - (ctx.compact ? 18 : 30));
  const RX = elliptical ? rx : fitR;
  const RY = elliptical ? ry : fitR;
  const pos = new Map<string, Point>();
  // Each ring is as wide as its members need (a fixed spacing around the
  // circumference) and at least one gap outside the ring inside it, then the
  // whole set is scaled to fit. A crowded inner shell gets room instead of
  // being squeezed into a knot.
  const groups = Array.from({ length: rings }, (_, k) => ids.filter((id) => ringOf.get(id) === k));
  const spacing = ctx.compact ? 14 : 24;
  const gap = Math.min(RX, RY) * (ctx.compact ? 0.12 : 0.1);
  const want: number[] = [];
  groups.forEach((g, k) => {
    const prev = k === 0 ? 0 : want[k - 1];
    const need = g.length <= 1 && k === 0 ? 0 : (g.length * spacing) / TAU;
    want.push(g.length === 0 ? prev : Math.max(need, prev + gap));
  });
  const fit = Math.min(RX, RY) / Math.max(1, want[want.length - 1] ?? 1);
  for (let k = 0; k < rings; k++) {
    const members = groups[k].sort((x, y) => metric(a, x).owner.localeCompare(metric(a, y).owner) || x.localeCompare(y));
    const share = (want[k] * fit) / Math.min(RX, RY);
    const sx = RX * share;
    const sy = RY * share;
    members.forEach((id, i) => {
      const ang = -Math.PI / 2 + (TAU * i) / Math.max(1, members.length) + (k % 2 ? Math.PI / Math.max(1, members.length) : 0);
      pos.set(id, { x: ctx.W / 2 + sx * Math.cos(ang), y: ctx.H / 2 + sy * Math.sin(ang) });
    });
    if (sx > 0 && members.length > 0) scene.areas.push({ id: `ring:${k}`, d: `M${f(ctx.W / 2 + sx)},${f(ctx.H / 2)} A${f(sx)},${f(sy)} 0 1 1 ${f(ctx.W / 2 - sx)},${f(ctx.H / 2)} A${f(sx)},${f(sy)} 0 1 1 ${f(ctx.W / 2 + sx)},${f(ctx.H / 2)}`, tone: "muted", fill: false });
  }
  const radius = () => (ctx.compact ? 3.5 : 5);
  scene.edges = sceneEdges(ctx, pos, radius, { weight: () => "faint", bend: 0.05, only });
  scene.nodes = sceneNodes(ctx, ids, pos, radius);
  overlayLoop(ctx, scene, pos, radius);
  return { scene, ringOf };
}

function elliptical(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const cores = [...new Set(a.metrics.map((m) => m.core))].sort((x, y) => y - x);
  // On a phone the wires inside the core are a knot that says only "dense",
  // which the ring already says; they are left out and the summary says so.
  const inCore = (id: string) => metric(a, id).core === cores[0];
  const only = ctx.compact && cores.length > 1 ? (e: OrgAnalysis["edges"][number]) => !(inCore(e.from) && inCore(e.to)) : undefined;
  const { scene } = concentric(ctx, "elliptical", (id) => cores.indexOf(metric(a, id).core), cores.length, true, only);
  scene.texts.push(...labels(ctx, scene.nodes, (id) => metric(a, id).core * 10 + metric(a, id).pageRank));
  const inner = a.metrics.filter((m) => m.core === cores[0]).map((m) => nameOf(ctx, m.id));
  scene.summary = [`${cores.length} shells, densest in the middle. The innermost (${cores[0]}-core, every member wired to at least ${cores[0]} others in it) holds ${inner.length}: ${inner.slice(0, 6).join(", ")}${inner.length > 6 ? " and more" : ""}.${only ? " Wires inside it are not drawn here." : ""}`];
  return scene;
}

function implosion(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const sorted = [...a.metrics].sort((x, y) => y.closeness - x.closeness || x.id.localeCompare(y.id));
  const rings = 5;
  const rankIndex = new Map(sorted.map((m, i) => [m.id, i]));
  const ringOf = (id: string) => {
    const i = rankIndex.get(id)!;
    if (i === 0) return 0;
    return 1 + Math.min(rings - 2, Math.floor(((i - 1) * (rings - 1)) / Math.max(1, sorted.length - 1)));
  };
  const { scene } = concentric(ctx, "implosion", ringOf, rings, false);
  scene.texts.push(...labels(ctx, scene.nodes, (id) => metric(a, id).closeness));
  scene.summary = [`Nodes nearer the centre reach the rest of the organization in fewer hand-offs (harmonic closeness). ${nameOf(ctx, sorted[0].id)} is at the centre, reaching others in ${sorted[0].closeness > 0 ? (1 / sorted[0].closeness).toFixed(1) : "no"} hops on a harmonic average.`];
  return scene;
}

function arc(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const order = a.order;
  const row = ctx.compact ? 16 : 17;
  const lineX = ctx.compact ? 150 : 300;
  const H = ctx.pad * 2 + row * order.length;
  const scene: Scene = { ...base(ctx, "arc"), height: H };
  const pos = new Map(order.map((id, i) => [id, { x: lineX, y: ctx.pad + row * i + row / 2 }]));
  const back = new Set(a.feedbackArcs);
  const critical = new Set(a.critical.nodes);
  const avail = ctx.W - lineX - 8;
  const width = sqrtScale(a.edges.map((e) => e.volume), 0.75, ctx.compact ? 2.5 : 3.5);
  const maxSpan = Math.max(1, ...a.edges.map((e) => Math.abs(pos.get(e.to)!.y - pos.get(e.from)!.y)));
  for (const e of a.edges) {
    if (e.from === e.to) continue;
    const p = pos.get(e.from)!;
    const q = pos.get(e.to)!;
    const span = Math.abs(q.y - p.y);
    const rx = Math.max(6, (avail * span) / maxSpan);
    const ry = span / 2;
    const down = q.y > p.y;
    const isBack = back.has(e.id);
    const onCritical = critical.has(e.from) && critical.has(e.to) && !isBack && Math.abs(order.indexOf(e.to) - order.indexOf(e.from)) >= 1;
    const sel = ctx.selected !== undefined && (e.from === ctx.selected || e.to === ctx.selected);
    scene.edges.push({
      id: e.id,
      d: `M${f(p.x + 5)},${f(p.y)} A${f(rx)},${f(ry)} 0 0 ${down ? 1 : 0} ${f(q.x + 5)},${f(q.y)}`,
      width: isBack || onCritical ? Math.max(1.5, width(e.volume)) : width(e.volume),
      tone: sel ? "accent" : isBack ? "caution" : onCritical ? "ink" : "muted",
      stroke: isBack ? "dashed" : strokeOf(e.kind),
      weight: sel || isBack || onCritical ? "strong" : "faint",
      arrow: true
    });
  }
  const radius = () => (ctx.compact ? 4 : 5);
  scene.nodes = sceneNodes(ctx, order, pos, radius);
  for (const id of order) {
    const p = pos.get(id)!;
    scene.texts.push({ id: `label:${id}`, x: lineX - 12, y: p.y + ctx.font * 0.35, text: truncate(nameOf(ctx, id), ctx.compact ? 20 : 36), anchor: "end", size: ctx.font, weight: id === ctx.selected || critical.has(id) ? "medium" : "regular", tone: "ink" });
  }
  overlayLoop(ctx, scene, pos, radius);
  const backVolume = a.edges.filter((e) => back.has(e.id)).reduce((t, e) => t + e.volume, 0);
  scene.summary = [
    `Nodes run top to bottom in the order work flows. ${back.size} wires run backwards (orange, dashed): cutting them would break every loop, ${Math.round(backVolume)} items a week. This set is a heuristic, not a proven minimum.`,
    `The critical path (bold) is ${a.critical.length.toFixed(1)} days of hand-off delay through ${a.critical.nodes.length} nodes.`
  ];
  return scene;
}

function flow(ctx: Ctx): Scene {
  const a = ctx.analysis;
  const back = new Set(a.feedbackArcs);
  const forward = a.edges.filter((e) => !back.has(e.id) && e.from !== e.to && e.volume > 0);
  const ids = a.graph.ids.filter((id) => forward.some((e) => e.from === id || e.to === id));
  const layer = new Map(ids.map((id) => [id, 0]));
  for (let pass = 0; pass < ids.length; pass++) {
    let changed = false;
    for (const e of forward) if (layer.get(e.to)! < layer.get(e.from)! + 1) { layer.set(e.to, layer.get(e.from)! + 1); changed = true; }
    if (!changed) break;
  }
  // Pull sources right next to their first consumer, so short chains do not stretch across the page.
  for (const id of ids) {
    const outs = forward.filter((e) => e.from === id).map((e) => layer.get(e.to)!);
    if (!forward.some((e) => e.to === id) && outs.length) layer.set(id, Math.min(...outs) - 1);
  }
  const L = Math.max(...layer.values()) + 1;
  const value = (id: string) => Math.max(forward.filter((e) => e.from === id).reduce((t, e) => t + e.volume, 0), forward.filter((e) => e.to === id).reduce((t, e) => t + e.volume, 0));
  const W = ctx.compact ? 720 : ctx.W;
  const H = ctx.compact ? 520 : ctx.H;
  const barW = 10;
  const labelRoom = ctx.compact ? 96 : 130;
  const colX = (k: number) => labelRoom / 2 + ((W - labelRoom - barW) * k) / Math.max(1, L - 1);
  const columns = Array.from({ length: L }, (_, k) => ids.filter((id) => layer.get(id) === k));
  const gap = ctx.compact ? 10 : 14;
  const scale = Math.min(...columns.filter((c) => c.length).map((c) => (H - 2 * ctx.pad - gap * (c.length - 1)) / Math.max(1, c.reduce((t, id) => t + value(id), 0))));
  const y = new Map<string, number>();
  const order = (k: number) => {
    const col = columns[k];
    const centre = (id: string) => {
      const ins = forward.filter((e) => e.to === id && y.has(e.from));
      return ins.length ? ins.reduce((t, e) => t + (y.get(e.from)! + (value(e.from) * scale) / 2) * e.volume, 0) / ins.reduce((t, e) => t + e.volume, 0) : 0;
    };
    col.sort((p, q) => centre(p) - centre(q) || value(q) - value(p) || p.localeCompare(q));
    const total = col.reduce((t, id) => t + value(id) * scale, 0) + gap * (col.length - 1);
    let cursor = (H - total) / 2;
    for (const id of col) { y.set(id, cursor); cursor += value(id) * scale + gap; }
  };
  for (let k = 0; k < L; k++) order(k);
  const scene: Scene = { ...base(ctx, "flow"), width: W, height: H };
  const outOff = new Map(ids.map((id) => [id, 0]));
  const inOff = new Map(ids.map((id) => [id, 0]));
  const sources = columns[0];
  const sinks = columns[L - 1];
  const cut = bottleneck(a, sources, sinks);
  const cutSet = new Set(cut.cut);
  const sorted = [...forward].sort((p, q) => y.get(p.from)! - y.get(q.from)! || y.get(p.to)! - y.get(q.to)! || p.id.localeCompare(q.id));
  for (const e of sorted) {
    const h = Math.max(1, e.volume * scale);
    const x0 = colX(layer.get(e.from)!) + barW;
    const x1 = colX(layer.get(e.to)!);
    const y0 = y.get(e.from)! + outOff.get(e.from)!;
    const y1 = y.get(e.to)! + inOff.get(e.to)!;
    outOff.set(e.from, outOff.get(e.from)! + e.volume * scale);
    inOff.set(e.to, inOff.get(e.to)! + e.volume * scale);
    const mx = (x0 + x1) / 2;
    const d = `M${f(x0)},${f(y0)} C${f(mx)},${f(y0)} ${f(mx)},${f(y1)} ${f(x1)},${f(y1)} L${f(x1)},${f(y1 + h)} C${f(mx)},${f(y1 + h)} ${f(mx)},${f(y0 + h)} ${f(x0)},${f(y0 + h)} Z`;
    const sel = ctx.selected !== undefined && (e.from === ctx.selected || e.to === ctx.selected);
    scene.areas.push({ id: `ribbon:${e.id}`, d, tone: cutSet.has(e.id) ? "caution" : sel ? "accent" : "muted", fill: true });
  }
  for (const id of ids) {
    const n = a.byId.get(id)!;
    scene.rects.push({ id: `bar:${id}`, x: colX(layer.get(id)!), y: y.get(id)!, w: barW, h: Math.max(2, value(id) * scale), tone: id === ctx.selected ? "accent" : "ink", title: `${describeNode(n, ctx.full)}, ${Math.round(value(id))} items a week`, nodeId: id });
  }
  const requests = ids.map((id) => {
    const k = layer.get(id)!;
    const last = k === L - 1;
    const text = truncate(nameOf(ctx, id), ctx.compact ? 14 : 18);
    const cy = y.get(id)! + Math.max(2, value(id) * scale) / 2 + ctx.font * 0.35;
    return { id, text, x: last ? colX(k) - 4 : colX(k) + barW + 4, y: cy, anchor: (last ? "end" : "start") as "end" | "start", priority: value(id) };
  });
  const placed: Array<{ x: number; y: number; w: number }> = [];
  for (const r of requests.sort((p, q) => q.priority - p.priority || p.id.localeCompare(q.id))) {
    const w = textWidth(r.text, ctx.font);
    const x0 = r.anchor === "end" ? r.x - w : r.x;
    if (placed.some((p) => Math.abs(p.y - r.y) < ctx.font + 2 && x0 < p.x + p.w && p.x < x0 + w)) continue;
    placed.push({ x: x0, y: r.y, w });
    scene.texts.push({ id: `label:${r.id}`, x: r.x, y: r.y, text: r.text, anchor: r.anchor, size: ctx.font, weight: r.id === ctx.selected ? "medium" : "regular", tone: "ink" });
  }
  const backs = a.edges.filter((e) => back.has(e.id));
  const cutNames = cut.cut.map((id) => a.edges.find((e) => e.id === id)!).map((e) => `${nameOf(ctx, e.from)} to ${nameOf(ctx, e.to)}`);
  scene.summary = [
    `Left to right in the order work flows; ribbon width is items a week. At most ${Math.round(cut.value)} items a week can get from the first column to the last. The wires that cap it are in orange: ${cutNames.slice(0, 4).join("; ")}${cutNames.length > 4 ? `; and ${cutNames.length - 4} more` : ""}.`,
    `${backs.length} wires run backwards and close loops; they are left out of the ribbons and listed with the loops.`
  ];
  return scene;
}

function circles(ctx: Ctx): Scene {
  const full = ctx.full;
  const byParent = new Map<string, OrgNode[]>();
  for (const n of full.nodes) if (n.parent) byParent.set(n.parent, [...(byParent.get(n.parent) ?? []), n]);
  const leafR = (n: OrgNode) => (ctx.compact ? 2.5 : 3.5) + Math.sqrt(Math.max(1, n.load ?? 1)) * (ctx.compact ? 0.9 : 1.4);
  type Packed = { id: string; r: number; kids: Array<{ p: Packed; x: number; y: number }> };
  const pack = (n: OrgNode): Packed => {
    const kids = (byParent.get(n.id) ?? []).sort((x, y) => x.id.localeCompare(y.id)).map(pack);
    if (!kids.length) return { id: n.id, r: leafR(n), kids: [] };
    const placed = packSiblings(kids.map((k) => k.r), ctx.compact ? 2 : 3);
    const e = enclose(placed, ctx.compact ? 5 : 9);
    return { id: n.id, r: e.r, kids: kids.map((k, i) => ({ p: k, x: placed[i].x - e.x, y: placed[i].y - e.y })) };
  };
  const tops = full.nodes.filter((n) => !n.parent).map(pack);
  const placedTop = packSiblings(tops.map((t) => t.r), ctx.compact ? 4 : 8);
  const encl = enclose(placedTop);
  const s = Math.min((ctx.W - 2 * ctx.pad) / (2 * encl.r), (ctx.H - 2 * ctx.pad) / (2 * encl.r));
  const scene = base(ctx, "circles");
  const nodes: SceneNode[] = [];
  // A top-level name goes inside its circle when it fits, else just above or below it where it meets nothing, else shortened inside.
  const topDiscs = tops.map((t, i) => ({ x: ctx.W / 2 + (placedTop[i].x - encl.x) * s, y: ctx.H / 2 + (placedTop[i].y - encl.y) * s, r: t.r * s }));
  const taken: Array<{ x: number; y: number; w: number; h: number }> = [];
  const topLabel = (name: string, id: string, x: number, y: number, r: number) => {
    const w = textWidth(name, ctx.font);
    const h = ctx.font * 1.25;
    const boxMeetsDisc = (b: { x: number; y: number; w: number; h: number }, d: Circle) => {
      const nx = Math.max(b.x, Math.min(d.x, b.x + b.w));
      const ny = Math.max(b.y, Math.min(d.y, b.y + b.h));
      return (nx - d.x) ** 2 + (ny - d.y) ** 2 < d.r * d.r;
    };
    const hits = (b: { x: number; y: number; w: number; h: number }) =>
      b.x < 0 || b.y < 0 || b.x + b.w > ctx.W || b.y + b.h > ctx.H || taken.some((t) => overlaps(t, b)) || topDiscs.some((d) => (d.x !== x || d.y !== y) && boxMeetsDisc(b, d));
    const inside = w <= r * 1.5;
    const mid = y + ctx.font * 0.35;
    const options: Array<{ x: number; y: number; anchor: "middle" | "start" | "end"; left: number }> = [
      ...(inside ? [{ x, y: y - r + ctx.font + 3, anchor: "middle" as const, left: x - w / 2 }] : []),
      { x, y: y - r - 4, anchor: "middle", left: x - w / 2 },
      { x, y: y + r + ctx.font + 2, anchor: "middle", left: x - w / 2 },
      { x: x + r + 4, y: mid, anchor: "start", left: x + r + 4 },
      { x: x - r - 4, y: mid, anchor: "end", left: x - r - 4 - w }
    ];
    for (const [k, o] of options.entries()) {
      const box = { x: o.left, y: o.y - ctx.font, w, h };
      if ((inside && k === 0) || !hits(box)) {
        taken.push(box);
        scene.texts.push({ id: `pack-label:${id}`, x: o.x, y: o.y, text: name, anchor: o.anchor, size: ctx.font, weight: "medium", tone: "ink" });
        return;
      }
    }
    // Crowded: let the name sit over a neighbour's pale fill (the text has a
    // halo) rather than cut it, as long as it meets no other name.
    for (const o of options.slice(inside ? 1 : 0)) {
      const box = { x: o.left, y: o.y - ctx.font, w, h };
      if (box.x >= 0 && box.y >= 0 && box.x + box.w <= ctx.W && box.y + box.h <= ctx.H && !taken.some((t) => overlaps(t, box))) {
        taken.push(box);
        scene.texts.push({ id: `pack-label:${id}`, x: o.x, y: o.y, text: name, anchor: o.anchor, size: ctx.font, weight: "medium", tone: "ink" });
        return;
      }
    }
    if (r > 14) scene.texts.push({ id: `pack-label:${id}`, x, y: y - r + ctx.font + 3, text: truncate(name, Math.max(4, Math.floor((r * 1.6) / (ctx.font * 0.58)))), anchor: "middle", size: ctx.font, weight: "medium", tone: "ink" });
  };
  const draw = (p: Packed, x: number, y: number, depth: number) => {
    const n = full.nodes.find((z) => z.id === p.id)!;
    if (p.kids.length) {
      const r = p.r * s;
      scene.areas.push({ id: `pack:${p.id}`, d: `M${f(x + r)},${f(y)} A${f(r)},${f(r)} 0 1 1 ${f(x - r)},${f(y)} A${f(r)},${f(r)} 0 1 1 ${f(x + r)},${f(y)}`, tone: depth === 0 ? "muted" : "ink", fill: depth === 0 });
      if (depth === 0) topLabel(n.name, p.id, x, y, r);
      for (const k of p.kids) draw(k.p, x + k.x * s, y + k.y * s, depth + 1);
    } else {
      const style = KIND_STYLE[n.kind];
      nodes.push({ id: n.id, x, y, r: p.r * s, shape: style.shape === "ring" ? "circle" : style.shape, tone: style.tone, title: `${describeNode(n, full)}, ${n.load ?? 0} in flight`, selected: n.id === ctx.selected, dim: false });
    }
  };
  tops.forEach((t, i) => draw(t, ctx.W / 2 + (placedTop[i].x - encl.x) * s, ctx.H / 2 + (placedTop[i].y - encl.y) * s, 0));
  scene.nodes = nodes;
  const loads = new Map(full.nodes.map((n) => [n.id, n.load ?? 0]));
  const top = [...nodes].sort((x, y) => (loads.get(y.id) ?? 0) - (loads.get(x.id) ?? 0)).slice(0, ctx.compact ? 3 : 8).map((n) => n.id);
  for (const id of top) {
    const n = nodes.find((x) => x.id === id)!;
    const text = String(loads.get(id));
    if (n.r * 2 >= textWidth(text, ctx.font) + 2) scene.texts.push({ id: `load:${id}`, x: n.x, y: n.y + ctx.font * 0.35, text, anchor: "middle", size: ctx.font, weight: "medium", tone: "ink" });
  }
  const totals = full.nodes.filter((n) => !n.parent).map((t) => {
    const sum = (id: string): number => (loads.get(id) ?? 0) * ((byParent.get(id) ?? []).length ? 0 : 1) + (byParent.get(id) ?? []).reduce((acc, c) => acc + sum(c.id), 0);
    return { name: t.name, load: sum(t.id) };
  }).sort((x, y) => y.load - x.load);
  scene.summary = [`Every app, team and system, nested as the VSM recursion nests them; each leaf is sized by the work it holds. The most is held in ${totals.slice(0, 3).map((t) => `${t.name} (${t.load})`).join(", ")}.`];
  return scene;
}

const BUILDERS: Record<ViewId, { size: { w: number; h: number }; compact: { w: number; h: number }; build: (ctx: Ctx) => Scene }> = {
  rhizome: { size: { w: 960, h: 640 }, compact: { w: 360, h: 420 }, build: rhizome },
  area: { size: { w: 960, h: 680 }, compact: { w: 360, h: 520 }, build: area },
  convergence: { size: { w: 960, h: 760 }, compact: { w: 360, h: 380 }, build: convergence },
  segmented: { size: { w: 960, h: 760 }, compact: { w: 360, h: 380 }, build: segmented },
  ring: { size: { w: 960, h: 640 }, compact: { w: 360, h: 380 }, build: ring },
  burst: { size: { w: 960, h: 720 }, compact: { w: 360, h: 380 }, build: burst },
  ties: { size: { w: 960, h: 680 }, compact: { w: 360, h: 400 }, build: ties },
  ramification: { size: { w: 960, h: 720 }, compact: { w: 360, h: 380 }, build: ramification },
  elliptical: { size: { w: 960, h: 560 }, compact: { w: 360, h: 300 }, build: elliptical },
  implosion: { size: { w: 960, h: 720 }, compact: { w: 360, h: 380 }, build: implosion },
  arc: { size: { w: 960, h: 0 }, compact: { w: 360, h: 0 }, build: arc },
  flow: { size: { w: 960, h: 560 }, compact: { w: 720, h: 520 }, build: flow },
  circles: { size: { w: 960, h: 720 }, compact: { w: 360, h: 380 }, build: circles }
};

/** The geometry of one view. Pure and deterministic. */
export function scene(view: ViewId, input: SceneInput): Scene {
  const b = BUILDERS[view];
  return b.build(context(input, b.size, b.compact));
}

/** Views whose geometry is not the wiring (an outline, ribbons, nested circles): a loop cannot be traced on them. */
const NO_LOOP_OVERLAY: ReadonlySet<ViewId> = new Set(["ramification", "flow", "circles"]);

/** The loops a scene can draw: those whose every node is drawn. */
export function drawableLoops(s: Scene, loops: readonly NamedLoop[]): NamedLoop[] {
  if (NO_LOOP_OVERLAY.has(s.view)) return [];
  const ids = new Set(s.nodes.map((n) => n.id));
  return loops.filter((l) => l.nodes.every((id) => ids.has(id)));
}
