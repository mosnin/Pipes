import type { Layer, Mark } from "./projection";
import { within } from "./format";

export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
export type Dot = Mark & Point & { radius: number; degree: number; index: number };
export type Zone = { path: string; box: Rect; members: Dot[]; index: number; inner: boolean };
export type Drawing = { dots: Dot[]; zones: Zone[]; byPath: Map<string, Dot>; width: number; height: number };

const clip = (x: number, lo: number, hi: number) => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, x));
const middle = (b: Rect) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const inset = (b: Rect, gap: number, header = 0) => ({
  x: b.x + gap, y: b.y + gap + header, w: b.w - 2 * gap, h: b.h - 2 * gap - header
});

function groups(dots: Dot[], name: (dot: Dot) => string) {
  const out = new Map<string, Dot[]>();
  for (const dot of dots) {
    const key = name(dot);
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push(dot);
  }
  return [...out.entries()];
}

/** A deterministic division by population. Adjacent levels share a common
 * coordinate system so zooming doesn't recompute the network on every tick. */
function regions(box: Rect, sizes: number[], columns = 0) {
  if (sizes.length <= 1) return [box];
  const cols = columns || Math.max(1, Math.round(Math.sqrt(sizes.length * box.w / box.h * .83)));
  const rows = Math.max(1, Math.round(sizes.length / cols));
  const areas: Rect[] = [];
  for (let i = 0; i < rows; i++) {
    const start = Math.round(i * sizes.length / rows);
    const slice = sizes.slice(start, Math.round((i + 1) * sizes.length / rows));
    const weights = slice.map((n) => .7 + Math.sqrt(n) * .22);
    const sum = weights.reduce((n, w) => n + w, 0);
    let x = box.x;
    weights.forEach((v) => {
      const w = v / sum * box.w;
      areas.push({ x, y: box.y + i * box.h / rows, h: box.h / rows, w });
      x += w;
    });
  }
  return areas;
}

type Body = { dot: Dot; box: Rect; vx: number; vy: number; ax: number; ay: number };
function arrange(bodies: Body[], links: { a: Body; b: Body }[]) {
  const count = bodies.length;
  // A stratified start is stable and readable on its own in the very large view.
  if (count > 220) return;
  for (let step = 0; step < 105; step++) {
    const heat = 1 - .82 * step / 105;
    for (const p of bodies) {
      const origin = middle(p.box);
      p.vx += (.022 * (origin.x - p.dot.x) + .012 * (p.ax - p.dot.x)) * heat;
      p.vy += (.022 * (origin.y - p.dot.y) + .012 * (p.ay - p.dot.y)) * heat;
    }
    for (const { a, b } of links) {
      if (a === b) continue;
      const dx = b.dot.x - a.dot.x, dy = b.dot.y - a.dot.y;
      const d = Math.hypot(dx, dy) || 1;
      const pull = (a.box === b.box ? .046 * (d - 48) : .015 * Math.min(150, d - 82)) * heat / d;
      a.vx += dx * pull; b.vx -= dx * pull;
      a.vy += dy * pull; b.vy -= dy * pull;
    }
    for (let i = 0; i < count; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < count; j++) {
        const b = bodies[j];
        const dx = b.dot.x - a.dot.x, dy = b.dot.y - a.dot.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 190 * 190) continue;
        const d = Math.max(1, Math.sqrt(d2));
        const gap = a.dot.radius + b.dot.radius + 20;
        const shove = (.12 * Math.max(0, gap - d) + heat * 4700 / (180 + d2)) / d;
        a.vx -= dx * shove; b.vx += dx * shove;
        a.vy -= dy * shove; b.vy += dy * shove;
      }
    }
    for (const p of bodies) {
      const { dot: d, box: b } = p;
      d.x = clip(d.x + (p.vx *= .63), b.x, b.x + b.w);
      d.y = clip(d.y + (p.vy *= .63), b.y, b.y + b.h);
    }
  }
}

export function layout(layer: Layer, aspect = 1.7): Drawing {
  const { marks, traces, scope } = layer;
  const dots: Dot[] = marks.map((m) => ({ ...m, x: 0, y: 0, degree: 0, radius: 4, index: 0 }));
  const byPath = new Map(dots.map((d) => [d.path, d]));
  const zones: Zone[] = [];
  const top = groups(dots, (d) => d.group);
  const level = marks.length && marks.every((m) => m.collapsed);
  const regionsCount = level ? 1 : top.length;
  const area = Math.max(370000, 5600 * dots.length, regionsCount * 72500);
  const width = Math.round(Math.sqrt(area * clip(aspect, .7, 3)));
  const height = Math.round(area / width);
  const bounds = inset({ x: 0, y: 0, w: width, h: height }, 16);
  const boxes = regions(bounds, top.map(([, d]) => d.length));
  const limits = new Map<string, Rect>();
  if (level) {
    for (const d of dots) limits.set(d.path, bounds);
  } else top.forEach(([path, members], i) => {
    const named = path !== scope.path;
    const box = inset(boxes[i], 7);
    const body = inset(box, 26, named ? 25 : 0);
    if (named) zones.push({ path, box, members, index: i, inner: false });
    for (const d of members) { d.index = i; limits.set(d.path, body); }
    if (!named || box.w < 180 || box.h < 160 || members.length <= 5) return;
    const sets = groups(members, (d) => d.path.slice(path.length + 1).includes(".") ? d.path.split(".").slice(0, path.split(".").length + 1).join(".") : path);
    if (sets.length < 2 || sets.length > 4 || !sets.some(([k, list]) => k !== path && list.length >= 3)) return;
    const nested = regions(inset(box, 10, 23), sets.map(([, d]) => d.length));
    sets.forEach(([key, list], j) => {
      const inner = inset(nested[j], 3);
      if (inner.w < 68 || inner.h < 72) return;
      const header = key === path ? 0 : 18;
      if (header) zones.push({ path: key, box: inner, members: list, index: i, inner: true });
      const extent = inset(inner, 14, header);
      for (const d of list) limits.set(d.path, extent);
    });
  });
  for (const link of traces) {
    byPath.get(link.from)!.degree++;
    byPath.get(link.to)!.degree++;
  }
  const cells = new Map<Rect, Dot[]>();
  for (const dot of dots) {
    const box = limits.get(dot.path)!;
    if (!cells.has(box)) cells.set(box, []);
    cells.get(box)!.push(dot);
  }
  const points = new Map<string, Body>();
  for (const [box, list] of cells) {
    const center = middle(box);
    list.forEach((dot, i) => {
      const angle = 2.399963 * (i + dot.index * 2);
      const r = list.length === 1 ? 0 : .47 * Math.sqrt((i + .5) / list.length);
      dot.x = center.x + box.w * Math.cos(angle) * r;
      dot.y = center.y + box.h * Math.sin(angle) * r;
      const base = { system: 12, stock: 7.2, flow: 5, constant: 3, auxiliary: 4.8, agent: 7, cloud: 4 };
      dot.radius = base[dot.kind] + Math.min(dot.degree, 6) * .49;
      points.set(dot.path, { dot, box, vx: 0, vy: 0, ax: dot.x, ay: dot.y });
    });
  }
  arrange([...points.values()], traces.map((e) => ({ a: points.get(e.from)!, b: points.get(e.to)! })));
  return { width, height, dots, byPath, zones };
}

/** A rounded envelope around a subsystem, including its name. The polygon
 * encloses its members without swallowing the labels in adjacent regions. */
export function contour(zone: Zone, gap = zone.inner ? 12 : 23) {
  const points: Point[] = [];
  const { box: b, members } = zone;
  const width = Math.min(b.w - 14, 26 + (zone.inner ? 7 : 8) * zone.path.split(".").at(-1)!.length);
  const center = b.x + b.w / 2;
  points.push({ x: center - width / 2, y: b.y + 2 }, { x: center + width / 2, y: b.y + 2 });
  for (const dot of members) {
    for (let i = 0; i < 10; i++) {
      const theta = Math.PI * .2 * i;
      points.push({ x: dot.x + Math.cos(theta) * gap, y: dot.y + Math.sin(theta) * gap });
    }
  }
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  function hull(ps: Point[]) {
    const path: Point[] = [];
    for (const v of ps) {
      while (path.length >= 2) {
        const a = path.at(-2)!, b = path.at(-1)!;
        if ((b.x - a.x) * (v.y - a.y) - (b.y - a.y) * (v.x - a.x) > 0) break;
        path.pop();
      }
      path.push(v);
    }
    return path.slice(0, -1);
  }
  const shape = [...hull(points), ...hull(points.reverse())];
  const halfway = (a: Point, b: Point) => [(a.x + b.x) / 2, (a.y + b.y) / 2].join(" ");
  return "M " + halfway(shape.at(-1)!, shape[0]) + shape.map((p, i) => " Q " + p.x + " " + p.y + " " + halfway(p, shape[(i + 1) % shape.length])).join("") + " Z";
}

export function focusDot(d: Dot, path: string) { return within(d.path, path) || within(path, d.path); }
