/**
 * Deterministic geometry for the organization map. Every function is pure:
 * the same input gives the same coordinates, so a map can be computed on the
 * server, cached, and compared in tests. Coordinates are in SVG user units.
 */
import { rng } from "@/domain/graph";

export type Point = { x: number; y: number };
export type Circle = Point & { r: number };

export const TAU = Math.PI * 2;

/** Points evenly on a circle, starting at the top and going clockwise. */
export function onCircle(count: number, cx: number, cy: number, r: number, start = -Math.PI / 2): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const a = start + (TAU * i) / Math.max(1, count);
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

export function polar(cx: number, cy: number, r: number, angle: number): Point {
  return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
}

/**
 * Fruchterman and Reingold (1991) force-directed placement with a cooling
 * schedule, seeded start, fixed iteration count, then a collision pass so no
 * two discs overlap, then a fit to the box. O(iterations * n^2): sized for
 * organization graphs of up to a few hundred nodes.
 */
export function forceLayout(
  n: number,
  links: ReadonlyArray<{ a: number; b: number; w?: number }>,
  box: { width: number; height: number; pad: number },
  radii: readonly number[],
  seed = 1,
  iterations = 320
): Point[] {
  if (n === 0) return [];
  const r = rng(seed);
  const area = box.width * box.height;
  const k = Math.sqrt(area / n) * 0.9;
  const pos = onCircle(n, box.width / 2, box.height / 2, Math.min(box.width, box.height) / 3).map((p) => ({ x: p.x + (r() - 0.5) * 20, y: p.y + (r() - 0.5) * 20 }));
  let temperature = box.width / 8;
  for (let it = 0; it < iterations; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pos[i].x - pos[j].x;
        let dy = pos[i].y - pos[j].y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) { dx = 0.01 * (i - j); dy = 0.01; d = Math.hypot(dx, dy); }
        const f = (k * k) / d;
        disp[i].x += (dx / d) * f; disp[i].y += (dy / d) * f;
        disp[j].x -= (dx / d) * f; disp[j].y -= (dy / d) * f;
      }
    }
    for (const { a, b, w = 1 } of links) {
      if (a === b) continue;
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const d = Math.max(0.01, Math.hypot(dx, dy));
      const f = ((d * d) / k) * Math.min(2, 0.6 + Math.log1p(w) / 4);
      disp[a].x -= (dx / d) * f; disp[a].y -= (dy / d) * f;
      disp[b].x += (dx / d) * f; disp[b].y += (dy / d) * f;
    }
    // Weak gravity keeps disconnected parts on the page.
    for (let i = 0; i < n; i++) {
      disp[i].x += (box.width / 2 - pos[i].x) * 0.02 * k / 10;
      disp[i].y += (box.height / 2 - pos[i].y) * 0.02 * k / 10;
      const d = Math.max(0.01, Math.hypot(disp[i].x, disp[i].y));
      pos[i].x += (disp[i].x / d) * Math.min(d, temperature);
      pos[i].y += (disp[i].y / d) * Math.min(d, temperature);
    }
    temperature = Math.max(0.5, temperature * 0.985);
  }
  // Fitting can shrink the drawing, so separate again at the final scale.
  return fit(separate(fit(separate(pos, radii, 6), radii, box), radii, 6), radii, box);
}

/** Pushes overlapping discs apart until every pair is at least `gap` apart. */
export function separate(points: readonly Point[], radii: readonly number[], gap: number, rounds = 200): Point[] {
  const pos = points.map((p) => ({ ...p }));
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const need = radii[i] + radii[j] + gap;
        let dx = pos[j].x - pos[i].x;
        let dy = pos[j].y - pos[i].y;
        let d = Math.hypot(dx, dy);
        if (d >= need) continue;
        if (d < 1e-6) { dx = 1; dy = (i % 2 ? 1 : -1) * 0.5; d = Math.hypot(dx, dy); }
        const push = (need - d) / 2 + 0.01;
        pos[i].x -= (dx / d) * push; pos[i].y -= (dy / d) * push;
        pos[j].x += (dx / d) * push; pos[j].y += (dy / d) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return pos;
}

/** Scales and centres points so every disc sits inside the box's padding. Uniform scale, never above 1.6. */
export function fit(points: readonly Point[], radii: readonly number[], box: { width: number; height: number; pad: number }): Point[] {
  if (!points.length) return [];
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  const minY = Math.min(...points.map((p) => p.y));
  const maxY = Math.max(...points.map((p) => p.y));
  const rMax = Math.max(...radii, 0);
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const s = Math.min((box.width - 2 * (box.pad + rMax)) / w, (box.height - 2 * (box.pad + rMax)) / h, 1.6);
  const ox = (box.width - w * s) / 2;
  const oy = (box.height - h * s) / 2;
  return points.map((p) => ({ x: ox + (p.x - minX) * s, y: oy + (p.y - minY) * s }));
}

/**
 * Packs sibling discs tightly around the origin: each disc, largest first,
 * goes to the free spot nearest the centre among those touching one already
 * placed. Never overlapping, deterministic. O(n^3) candidates; fine below a
 * few hundred siblings.
 */
export function packSiblings(radii: readonly number[], gap = 2): Circle[] {
  const order = radii.map((r, i) => ({ r, i })).sort((a, b) => b.r - a.r || a.i - b.i);
  const placed: Circle[] = [];
  const out: Circle[] = new Array(radii.length);
  for (const { r, i } of order) {
    let best: Circle | null = null;
    if (!placed.length) best = { x: 0, y: 0, r };
    else {
      for (const p of placed) {
        for (let s = 0; s < 48; s++) {
          const a = (TAU * s) / 48;
          const c = { x: p.x + (p.r + r + gap) * Math.cos(a), y: p.y + (p.r + r + gap) * Math.sin(a), r };
          if (placed.some((q) => Math.hypot(q.x - c.x, q.y - c.y) < q.r + r + gap - 1e-6)) continue;
          if (!best || Math.hypot(c.x, c.y) < Math.hypot(best.x, best.y) - 1e-9) best = c;
        }
      }
    }
    placed.push(best!);
    out[i] = best!;
  }
  return out;
}

/** The smallest circle centred on the discs' centroid of extent that holds them all, plus padding. */
export function enclose(circles: readonly Circle[], pad = 0): Circle {
  if (!circles.length) return { x: 0, y: 0, r: pad };
  const minX = Math.min(...circles.map((c) => c.x - c.r));
  const maxX = Math.max(...circles.map((c) => c.x + c.r));
  const minY = Math.min(...circles.map((c) => c.y - c.r));
  const maxY = Math.max(...circles.map((c) => c.y + c.r));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return { x: cx, y: cy, r: Math.max(...circles.map((c) => Math.hypot(c.x - cx, c.y - cy) + c.r)) + pad };
}

/** Andrew's monotone chain convex hull, counter-clockwise, no repeated end point. */
export function convexHull(points: readonly Point[]): Point[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) { while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** A rounded region around points: the hull of each point grown into an octagon of radius `pad`. */
export function blobPath(points: readonly Point[], pad: number): string {
  const grown = points.flatMap((p) => Array.from({ length: 12 }, (_, i) => polar(p.x, p.y, pad, (TAU * i) / 12)));
  const hull = convexHull(grown);
  if (!hull.length) return "";
  // Smooth with quadratic curves through edge midpoints.
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const m0 = mid(hull[hull.length - 1], hull[0]);
  let d = `M${f(m0.x)},${f(m0.y)}`;
  hull.forEach((pt, i) => {
    const m = mid(pt, hull[(i + 1) % hull.length]);
    d += ` Q${f(pt.x)},${f(pt.y)} ${f(m.x)},${f(m.y)}`;
  });
  return `${d} Z`;
}

/** Rounds a coordinate to one decimal for compact, stable SVG. */
export function f(v: number): string {
  return (Math.round(v * 10) / 10).toString();
}

export type LabelBox = { x: number; y: number; w: number; h: number };

export const overlaps = (a: LabelBox, b: LabelBox, gap = 1) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Average advance of Inter at a size, generous so estimates never undershoot by much. */
export const textWidth = (text: string, size: number) => text.length * size * 0.58;

export type LabelRequest = { id: string; text: string; x: number; y: number; r: number; priority: number };
export type PlacedLabel = { id: string; text: string; x: number; y: number; anchor: "start" | "middle" | "end"; box: LabelBox };

/**
 * Greedy label placement: in priority order, try right, left, below and above
 * the node; keep the first box that stays inside the scene and overlaps no
 * placed label and no node disc. A label that cannot be placed is left out
 * (the node keeps its accessible name and its row in the table). No two
 * placed labels overlap, by construction.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  discs: readonly Circle[],
  scene: { width: number; height: number },
  size: number
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const h = size * 1.25;
  for (const req of [...requests].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id))) {
    const w = textWidth(req.text, size);
    const options: Array<{ x: number; y: number; anchor: PlacedLabel["anchor"]; box: LabelBox }> = [
      { x: req.x + req.r + 4, y: req.y + size * 0.35, anchor: "start", box: { x: req.x + req.r + 4, y: req.y - h / 2, w, h } },
      { x: req.x - req.r - 4, y: req.y + size * 0.35, anchor: "end", box: { x: req.x - req.r - 4 - w, y: req.y - h / 2, w, h } },
      { x: req.x, y: req.y + req.r + size + 2, anchor: "middle", box: { x: req.x - w / 2, y: req.y + req.r + 2, w, h } },
      { x: req.x, y: req.y - req.r - 4, anchor: "middle", box: { x: req.x - w / 2, y: req.y - req.r - 4 - h + 2, w, h } }
    ];
    for (const o of options) {
      const b = o.box;
      if (b.x < 2 || b.y < 2 || b.x + b.w > scene.width - 2 || b.y + b.h > scene.height - 2) continue;
      if (placed.some((p) => overlaps(p.box, b))) continue;
      if (discs.some((c) => overlaps({ x: c.x - c.r, y: c.y - c.r, w: 2 * c.r, h: 2 * c.r }, b, 0))) continue;
      placed.push({ id: req.id, text: req.text, x: o.x, y: o.y, anchor: o.anchor, box: b });
      break;
    }
  }
  return placed;
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}
