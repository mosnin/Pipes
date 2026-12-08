import type { GraphEdge, GraphNode, Position, SystemGraph } from "@/domain/dynamics/types";

/**
 * Where things sit in the stock and flow drawing. Pure, so the shapes the
 * editor draws and the hit areas it tests are the same numbers.
 */

export type Box = { kind: "rect"; w: number; h: number } | { kind: "circle"; r: number };

export function shapeOf(node: GraphNode): Box {
  switch (node.kind) {
    case "stock":
      return { kind: "rect", w: 124, h: 56 };
    case "system":
      return { kind: "rect", w: 136, h: 60 };
    case "agent":
      return { kind: "rect", w: 116, h: 40 };
    case "cloud":
      return { kind: "circle", r: 20 };
    case "flow":
      return { kind: "circle", r: 11 };
    default:
      return { kind: "circle", r: 8 };
  }
}

export function positionOf(node: GraphNode, index: number): Position {
  return node.position ?? { x: 80 + (index % 6) * 150, y: 80 + Math.floor(index / 6) * 120 };
}

/** The point on a node's outline along the line from its centre toward `toward`. */
export function boundary(center: Position, box: Box, toward: Position, pad = 3): Position {
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  const len = Math.hypot(dx, dy) || 1;
  if (box.kind === "circle") return { x: center.x + (dx / len) * (box.r + pad), y: center.y + (dy / len) * (box.r + pad) };
  const hw = box.w / 2 + pad;
  const hh = box.h / 2 + pad;
  const scale = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

export type Layout = { pos: Map<string, Position>; box: Map<string, Box>; width: number; height: number; minX: number; minY: number };

export function layout(graph: SystemGraph): Layout {
  const pos = new Map<string, Position>();
  const box = new Map<string, Box>();
  graph.nodes.forEach((n, i) => {
    pos.set(n.id, positionOf(n, i));
    box.set(n.id, shapeOf(n));
  });
  const xs = [...pos.values()].map((p) => p.x);
  const ys = [...pos.values()].map((p) => p.y);
  for (const a of graph.annotations) if (a.position) {
    xs.push(a.position.x);
    ys.push(a.position.y);
  }
  const minX = Math.min(0, ...xs.map((x) => x - 90));
  const minY = Math.min(0, ...ys.map((y) => y - 60));
  const maxX = Math.max(640, ...xs.map((x) => x + 90));
  const maxY = Math.max(360, ...ys.map((y) => y + 60));
  return { pos, box, width: maxX - minX, height: maxY - minY, minX, minY };
}

/** An information link's curve: a quadratic bend so links between the same pair never overlap. */
export function linkCurve(edge: GraphEdge, l: Layout) {
  const a = l.pos.get(edge.from)!;
  const b = l.pos.get(edge.to)!;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(60, len * 0.18);
  const control = { x: mx - (dy / len) * bend, y: my + (dx / len) * bend };
  const start = boundary(a, l.box.get(edge.from)!, control);
  const end = boundary(b, l.box.get(edge.to)!, control, 5);
  const at = (t: number) => ({ x: (1 - t) ** 2 * start.x + 2 * (1 - t) * t * control.x + t ** 2 * end.x, y: (1 - t) ** 2 * start.y + 2 * (1 - t) * t * control.y + t ** 2 * end.y });
  const tangent = (t: number) => {
    const tx = 2 * (1 - t) * (control.x - start.x) + 2 * t * (end.x - control.x);
    const ty = 2 * (1 - t) * (control.y - start.y) + 2 * t * (end.y - control.y);
    const n = Math.hypot(tx, ty) || 1;
    return { x: tx / n, y: ty / n };
  };
  return { start, control, end, at, tangent, d: `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}` };
}

/** A material link: a straight pipe between outlines. */
export function pipe(edge: GraphEdge, l: Layout) {
  const a = l.pos.get(edge.from)!;
  const b = l.pos.get(edge.to)!;
  const start = boundary(a, l.box.get(edge.from)!, b, 0);
  const end = boundary(b, l.box.get(edge.to)!, a, 2);
  return { start, end };
}

/** An arrowhead at `tip` pointing along `dir`. */
export function arrowhead(tip: Position, dir: Position, size = 7): string {
  const bx = tip.x - dir.x * size;
  const by = tip.y - dir.y * size;
  const px = -dir.y * size * 0.55;
  const py = dir.x * size * 0.55;
  return `M ${tip.x} ${tip.y} L ${bx + px} ${by + py} L ${bx - px} ${by - py} Z`;
}

/**
 * Which way a loop turns on the page: +1 clockwise, -1 counterclockwise (SVG
 * y points down), read from the signed area of its nodes in causal order.
 */
export function turning(points: Position[]): 1 | -1 {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area >= 0 ? 1 : -1;
}

export function centroid(points: Position[]): Position {
  const n = points.length || 1;
  return { x: points.reduce((s, p) => s + p.x, 0) / n, y: points.reduce((s, p) => s + p.y, 0) / n };
}
