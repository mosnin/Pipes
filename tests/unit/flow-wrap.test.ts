import { describe, expect, it } from "vitest";
import { wrapPath } from "@/components/editor/flow-wrap";

const nodes = Array.from({ length: 6 }, (_, i) => ({ id: String(i), data: {}, position: { x: i * 260, y: 40 } }));
const edges = nodes.slice(0, 4).map(({ id }, i) => ({ id, source: id, target: String(i + 1) }));

describe("mobile workflow reading layout", () => {
  it("wraps in traversal order without moving the saved workflow or losing a detached node", () => {
    const wrapped = wrapPath([...nodes].reverse(), edges, 375)!;
    expect(wrapped.map((node) => node.id)).toEqual(nodes.map((node) => node.id));
    expect(wrapped[1].position.x).toBe(wrapped[2].position.x);
    expect(wrapped[1].data.sourcePosition).toBe("bottom");
    expect(wrapped[3].data.targetPosition).toBe("right");
    expect(wrapped[5].data.sourcePosition).toBeNull();
    expect(nodes[2].position.x).toBe(520);
  });
  it("leaves branches, cycles and wide canvases alone", () => {
    expect(wrapPath(nodes, [...edges, { id: "b", source: "3", target: "5" }], 375)).toBeUndefined();
    expect(wrapPath(nodes, [...edges, { id: "c", source: "4", target: "0" }], 375)).toBeUndefined();
    expect(wrapPath(nodes, edges, 1280)).toBeUndefined();
  });
});
