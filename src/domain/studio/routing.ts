import type { Scope, Wire } from "./assemble";
import type { Part } from "./format";
import type { Point } from "./layout";

type Junction = Point & { node: Part; col: number; row: number };
type Line = { wire: Wire; from: Junction; to: Junction; points: Point[] };
export type Schematic = { width: number; height: number; nodes: Junction[]; lines: Line[] };
const dx = 60, dy = 39;
const point = (col: number, row: number) => ({ x: col * dx, y: row * dy });
const dist = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** A small lattice with each part at the centre of its cell. Search two
 * directions per point. Penalize bends, then crossings and shared runs.
 * Only the end parts can be entered, so no wire can pass through a label. */
function router(columns: number, rows: number, devices: Junction[]) {
  const width = columns * 4 + 1, height = rows * 4 + 1;
  const size = width * height, id = (p: Junction) => p.row * width + p.col;
  const locks = new Set(devices.map(id));
  const turns = new Uint16Array(2 * size);
  const starts = new Map<number, number>();
  const asPoint = (i: number) => point(i % width, Math.floor(i % size / width));
  function addEdge(a: number, b: number) {
    const key = Math.min(a, b) * 2 + Number(Math.abs(a - b) > 1);
    starts.set(key, 1 + (starts.get(key) ?? 0));
  }
  return function trace(from: Junction, to: Junction): Point[] {
    if (from === to) return [
      { x: from.x + 54, y: from.y }, { x: from.x + 80, y: from.y },
      { x: from.x + 80, y: from.y - 46 }, { x: from.x, y: from.y - 46 }, { x: from.x, y: from.y - 28 }
    ];
    const a = id(from), b = id(to);
    const cost = new Float64Array(2 * size).fill(Infinity);
    const before = new Int32Array(2 * size).fill(-1);
    const open: { index: number; rank: number }[] = [];
    function push(index: number, rank: number) {
      const entry = { index, rank };
      let i = open.length;
      while (i && open[(i - 1) >> 1].rank > rank) {
        open[i] = open[(i - 1) >> 1];
        i = (i - 1) >> 1;
      }
      open[i] = entry;
    }
    function pop() {
      const v = open[0], last = open.pop()!;
      if (open.length) {
        let i = 0;
        while (2 * i + 1 < open.length) {
          let j = 2 * i + 1;
          if (j + 1 < open.length && open[j + 1].rank < open[j].rank) j++;
          if (open[j].rank >= last.rank) break;
          open[i] = open[j]; i = j;
        }
        open[i] = last;
      }
      return v.index;
    }
    cost[a] = cost[a + size] = 0;
    push(a, 0); push(a + size, 1);
    const closed = new Uint8Array(size * 2);
    while (open.length) {
      const u = pop();
      if (closed[u]) continue;
      closed[u] = 1;
      const k = u % size;
      if (k === b) {
        const path: number[] = [];
        for (let p = u; p >= 0; p = before[p]) {
          if (p % size !== b && p % size !== a) turns[p]++;
          if (before[p] >= 0) addEdge(p % size, before[p] % size);
          path.push(p % size);
        }
        const sequence = path.reverse().filter((p, i) => !i || i === path.length - 1 || p - path[i - 1] !== path[i + 1] - p);
        const pts = sequence.map(asPoint);
        for (const i of [0, pts.length - 1]) {
          const p = pts[i], next = pts[i ? i - 1 : 1];
          p.x += Math.sign(next.x - p.x) * 55;
          p.y += Math.sign(next.y - p.y) * 26;
        }
        return pts;
      }
      for (const stride of [1, width, -1, -width]) {
        const j = k + stride;
        if (j < 0 || j >= size || (stride === 1 && j % width === 0) || (stride === -1 && k % width === 0)) continue;
        if (locks.has(j) && j !== b) continue;
        const vertical = Math.abs(stride) !== 1;
        const index = j + (vertical ? size : 0);
        if (closed[index]) continue;
        const key = Math.min(k, j) * 2 + Number(vertical);
        const penalty = (vertical !== (u >= size) ? 37 : 0) + (starts.get(key) ?? 0) * 128 +
          (j === b ? 0 : turns[j + (vertical ? 0 : size)] * 12);
        const value = cost[u] + penalty + (vertical ? dy : dx);
        if (value >= cost[index]) continue;
        cost[index] = value;
        before[index] = u;
        push(index, value + dist(asPoint(j), to));
      }
    }
    throw new Error("Unroutable schematic.");
  };
}

export function schematic(scope: Scope, aspect: number, order: string[] = []): Schematic {
  const parts = scope.definition.parts;
  const n = parts.length;
  const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt(n * Math.max(.5, Math.min(aspect, 3)) * .76))));
  const rows = Math.max(1, Math.ceil(n / cols));
  const nodes: Junction[] = parts.map((node, i) => {
    const row = 2 + 4 * Math.floor(i / cols), col = 2 + 4 * (i % cols);
    return { node, row, col, ...point(col, row) };
  });
  const ends = scope.wires.map((w) => [w.from.split(".")[0], w.to.split(".")[0]]);
  const costs = new Map(parts.map((p) => [p.id, new Set<string>()]));
  for (const [a, b] of ends) { costs.get(a)!.add(b); costs.get(b)!.add(a); }
  const pos = new Map(nodes.map((d) => [d.node.id, d]));
  const score = (j: Junction) => {
    let n = 0;
    for (const id of costs.get(j.node.id)!) n += dist(j, pos.get(id)!);
    return n;
  };
  function swap(a: Junction, b: Junction) {
    [a.node, b.node] = [b.node, a.node];
    pos.set(a.node.id, a); pos.set(b.node.id, b);
  }
  if (order.length === parts.length && new Set(order).size === n && order.every((id) => pos.has(id))) {
    order.forEach((id, i) => swap(nodes[i], pos.get(id)!));
  } else if (n < 70) {
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = nodes[i], b = nodes[j], total = score(a) + score(b);
      swap(a, b);
      if (score(a) + score(b) >= total) swap(a, b);
    }
  }
  const trace = router(cols, rows, nodes);
  const lines = scope.wires.map((wire, i) => {
    const [a, b] = ends[i], from = pos.get(a)!, to = pos.get(b)!;
    return { wire, from, to, points: trace(from, to) };
  });
  return { nodes, lines, width: cols * dx * 4, height: rows * dy * 4 };
}

/** Label clearance uses the same coordinates as the routing lattice. Reserve
 * both the full device rectangle and a corridor around every wire. Try both
 * sides of a segment and skip a tag if it cannot be placed legibly. */
export function wireLabels(model: Schematic, unit: string) {
  type Box = { l: number; r: number; t: number; b: number };
  const occupied = new Map<number, Box[]>(), tags = new Map<string, Point & { text: string }>();
  const cols = Math.ceil(model.width / 120) + 2;
  function area(box: Box, add: boolean) {
    for (let x = Math.floor(box.l / 120); x <= Math.floor(box.r / 120); x++) {
      for (let y = Math.floor(box.t / 80); y <= Math.floor(box.b / 80); y++) {
        const i = y * cols + x;
        const bucket = occupied.get(i);
        if (add) {
          if (bucket) bucket.push(box); else occupied.set(i, [box]);
        } else if (bucket?.some((p) => p.l < box.r && p.r > box.l && p.t < box.b && p.b > box.t)) return false;
      }
    }
    return true;
  }
  for (const p of model.nodes) area({ l: p.x-58, r: p.x+58, t: p.y-30, b: p.y+30 }, true);
  for (const { points } of model.lines) for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    area({ l: Math.min(a.x,b.x)-3, r: Math.max(a.x,b.x)+3, t: Math.min(a.y,b.y)-3, b: Math.max(a.y,b.y)+3 }, true);
  }
  for (const { points, wire: e } of model.lines) {
    const tag = e.label || (e.polarity === "-" ? "−" : e.polarity) || (e.kind === "material" ? "Flow" : "");
    const text = [tag, e.delay && e.delay.time + " " + unit].filter(Boolean).join(" · ");
    if (!text) continue;
    const half = 4 + [...text].reduce((n, ch) => n + (/[WM\u0100-\uffff]/.test(ch) ? 5.5 : /[.i lt]/.test(ch) ? 1.9 : 3.45), 0);
    const segments = points.slice(1).map((b, i) => {
      const a = points[i]; return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, w: Math.abs(b.x-a.x), h: Math.abs(b.y-a.y) };
    }).sort((a,b) => b.w-a.w || b.h-a.h);
    outer: for (const p of segments) {
      if (p.w ? p.w < half * 2 : p.h < 26) continue;
      const slack = p.w ? p.w / 2 - half : p.h / 2 - 12;
      for (const shift of [0, slack * .6, -slack * .6]) for (const side of [-1, 1]) {
        const x = p.x + (p.w ? shift : side * (6 + half));
        const y = p.y + (p.w ? 13 * side : shift);
        const box = { l: x-half, r: x+half, t: y-9, b: y+9 };
        if (box.l < 3 || box.r > model.width-3 || box.t < 3 || box.b > model.height-3 || !area(box, false)) continue;
        tags.set(e.id, { x, y: y+4, text });
        area(box, true);
        break outer;
      }
    }
  }
  return tags;
}
