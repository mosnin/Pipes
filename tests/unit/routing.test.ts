import { Position } from "@xyflow/react";
import { expect, it } from "vitest";
import { crosses, drawPath, obstacles, route, type Ends } from "@/components/editor/routing";
import { collapseAwareGraph } from "@/components/editor/structure_model";

const node = (id: string, x: number, y: number) => ({ id, title: id, type: "Agent", portIds: [], position: { x, y }, data: {} });
const a = node("a", 0, 0);
const b = node("b", 536, 0);
const ends: Ends = { sourceX: 197, sourceY: 32, targetX: 531, targetY: 32, sourcePosition: Position.Right, targetPosition: Position.Left };

it("prefers straight pipes and detours around every intermediate card", () => {
  expect(route(ends, obstacles([a, b]))).toHaveLength(2);
  const blocker = node("block", 268, 0);
  const path = route(ends, obstacles([a, b, blocker]))!;
  expect(path).toBeDefined();
  expect(path.length).toBeGreaterThan(2);
  for (let i = 1; i < path.length; i++) expect(crosses(path[i - 1], path[i], obstacles([blocker]))).toBe(false);
  const [d, x, y] = drawPath(path);
  expect(d).toMatch(/^M197,32L.*Q.*L531,32$/);
  expect(Number.isFinite(x + y)).toBe(true);
});

it("keeps the identity of a loop, retries and alternate outcomes when the same steps are connected", () => {
  const pipe = (id: string, toNodeId: string) => ({ id, systemId: "s", fromNodeId: "a", toNodeId, fromPortId: "a_out", toPortId: toNodeId + "_in" });
  const view = collapseAwareGraph({ nodes: [a, b], pipes: [pipe("main", "b"), pipe("other", "b"), pipe("loop", "a")], subsystems: [] });
  expect(view.flowEdges.map((e) => e.id)).toEqual(["main", "other", "loop"]);
  const boxes = obstacles([a, b]);
  expect(route(ends, boxes, -12)).not.toEqual(route(ends, boxes, 12));
  const cycle = route({ ...ends, targetX: -5 }, boxes)!;
  expect(cycle.some((point) => point.y < 0 || point.y > 72)).toBe(true);
});

it("respects the measured height and the handles when routing a vertical fork", () => {
  const guard = { ...node("guard", 536, 168), measured: { width: 192, height: 110 } };
  const branch = node("billing", 268, 168);
  const path = route({ sourcePosition: Position.Bottom, sourceX: 632, sourceY: 69,
    targetPosition: Position.Right, targetX: 465, targetY: 200 }, obstacles([guard, b, branch]))!;
  expect(path.at(0)).toEqual({ x: 632, y: 69 });
  expect(path.at(-1)).toEqual({ x: 465, y: 200 });
  for (let i = 1; i < path.length; i++) expect(crosses(path[i - 1], path[i], obstacles([guard]))).toBe(false);
});
