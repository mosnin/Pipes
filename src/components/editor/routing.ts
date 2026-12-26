import { Position, type Node, type XYPosition } from "@xyflow/react";

type Point = XYPosition;
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Ends = {
  sourceX: number; sourceY: number; targetX: number; targetY: number;
  sourcePosition: Position; targetPosition: Position;
};

const gap = 10;
const diff = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export function obstacles(nodes: Node[]) {
  return nodes.map((n): Box => {
    const { x, y } = n.position;
    return { x0: x - gap, y0: y - gap, x1: x + (n.measured?.width ?? 192) + gap,
      y1: y + (n.measured?.height ?? (n.data.subtitle ? 100 : 64)) + gap };
  });
}

function offset(p: Point, side: Position, length: number, across = 0) {
  switch (side) {
    case Position.Bottom: return { x: p.x + across, y: p.y + length };
    case Position.Top: return { x: p.x + across, y: p.y - length };
    case Position.Left: return { x: p.x - length, y: p.y + across };
    case Position.Right: return { x: p.x + length, y: p.y + across };
  }
}

export function crosses(a: Point, b: Point, boxes: Box[]) {
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
  return boxes.some((box) => left < box.x1 && right > box.x0 && top < box.y1 && bottom > box.y0);
}

/** Remove repeated and collinear waypoints. A U-turn into a handle is never useful. */
function simplify(points: Point[]) {
  const result: Point[] = [];
  for (const p of points) {
    const b = result.at(-1), a = result.at(-2);
    if (b && !diff(b, p)) continue;
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) {
      if (diff(a, p) < diff(a, b) + diff(b, p) - 0.01) return null;
      result.pop();
    }
    result.push(p);
  }
  return result;
}

function viaX(a: Point, b: Point, x: number) { return [{ x, y: a.y }, { x, y: b.y }]; }
function viaY(a: Point, b: Point, y: number) { return [{ x: a.x, y }, { x: b.x, y }]; }

/**
 * Prefer a clear center line, then the shortest clear rectilinear detour along
 * a card gutter. Bound work on crowded imports. If cards overlap, React Flow
 * can still draw a fallback until the author separates them.
 */
export function route(ends: Ends, obstacles: Box[], lane = 0) {
  const start = { x: ends.sourceX, y: ends.sourceY }, end = { x: ends.targetX, y: ends.targetY };
  const { sourcePosition: from, targetPosition: to } = ends;
  const origin = offset(start, from, 14), goal = offset(end, to, 14);
  const a = offset(start, from, 14, lane), b = offset(end, to, 14, lane);
  const head = lane ? [start, origin, a] : [start, a];
  const tail = lane ? [b, goal, end] : [b, end];
  const x0 = Math.min(a.x, b.x) - 256, y0 = Math.min(a.y, b.y) - 160;
  const x1 = Math.max(a.x, b.x) + 256, y1 = Math.max(a.y, b.y) + 160;
  const boxes = obstacles.filter((box) => box.x0 <= x1 && box.x1 >= x0 && box.y0 <= y1 && box.y1 >= y0);
  let best: Point[] | undefined;
  let cost = Infinity;
  function consider(middle: Point[]) {
    const points = [origin, a, ...middle, b, goal];
    for (let i = 1; i < points.length; i++) {
      if (crosses(points[i - 1], points[i], boxes)) return;
    }
    const path = simplify([...head, ...middle, ...tail]);
    if (!path) return;
    const weight = path.length * 14 + path.reduce((v, p, i) => i === 0 ? 0 : v + diff(path[i - 1], p), 0);
    if (weight < cost) { cost = weight; best = path; }
  }
  if (a.x === b.x || a.y === b.y) {
    consider([]);
    if (best) return best;
  }
  if (from === Position.Left || from === Position.Right) {
    consider(viaX(a, b, (a.x + b.x) / 2));
    consider(viaY(a, b, (a.y + b.y) / 2));
  } else {
    consider(viaY(a, b, (a.y + b.y) / 2));
    consider(viaX(a, b, (a.x + b.x) / 2));
  }
  consider([{ x: a.x, y: b.y }]);
  consider([{ x: b.x, y: a.y }]);
  if (best) return best;

  const xs = new Set<number>(), ys = new Set<number>();
  for (const box of boxes.slice(0, 64)) {
    if (box.x0 - 6 >= x0) xs.add(box.x0 - 6);
    if (box.x1 + 6 <= x1) xs.add(box.x1 + 6);
    if (box.y0 - 6 >= y0) ys.add(box.y0 - 6);
    if (box.y1 + 6 <= y1) ys.add(box.y1 + 6);
  }
  for (const x of xs) consider(viaX(a, b, x));
  for (const y of ys) consider(viaY(a, b, y));
  if (best) return best;
  const near = (values: Set<number>, at: number) =>
    Array.from(values).sort((x, y) => Math.abs(x - at) - Math.abs(y - at)).slice(0, 8);
  for (const x of near(xs, a.x)) for (const y of near(ys, b.y)) {
    consider([{ x, y: a.y }, { x, y }, { x: b.x, y }]);
    consider([{ x: a.x, y }, { x, y }, { x, y: b.y }]);
  }
  return best;
}

export function drawPath(points: Point[]): [string, number, number] {
  let path = "M" + points[0].x + "," + points[0].y;
  let longest = -1, x = 0, y = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const span = diff(a, b);
    if (span > longest) {
      longest = span;
      x = (a.x + b.x) / 2;
      y = (a.y + b.y) / 2;
    }
    if (!c) { path += "L" + b.x + "," + b.y; break; }
    const r = Math.min(6, span / 2, diff(b, c) / 2);
    const pre = [b.x - Math.sign(b.x - a.x) * r, b.y - Math.sign(b.y - a.y) * r];
    const post = [b.x + Math.sign(c.x - b.x) * r, b.y + Math.sign(c.y - b.y) * r];
    path += "L" + pre.join(",") + "Q" + b.x + "," + b.y + " " + post.join(",");
  }
  return [path, x, y];
}
