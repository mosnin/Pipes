import { Position, type Edge, type Node } from "@xyflow/react";

/**
 * Lay out one long chain for a narrow canvas. Keep detached nodes visible.
 * Ambiguous branches, disconnected chains and cycles keep their authored coordinates.
 */
export function wrapPath(nodes: Node[], edges: Edge[], width: number) {
  if (nodes.length < 3 || width <= 0 || width > 820 || edges.length < 2) return;
  const positions = nodes.map((node) => node.position.x);
  if (Math.max(...positions) - Math.min(...positions) + 192 < width * 1.3) return;
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const next = new Map<string, string>();
  const prev = new Set<string>();
  for (const { source, target } of edges) {
    if (next.has(source) || prev.has(target) || !byId.has(source) || !byId.has(target)) return;
    next.set(source, target);
    prev.add(target);
  }
  const start = nodes.find((node) => next.has(node.id) && !prev.has(node.id));
  if (!start) return;
  const chain: Node[] = [];
  for (let id: string | undefined = start.id; id && chain.length <= edges.length; id = next.get(id)) chain.push(byId.get(id)!);
  if (chain.length !== edges.length + 1) return;
  const cols = width > 545 ? 3 : 2;
  const turns = (i: number) => Math.floor(i / cols) % 2 === 1;
  const horizontal = (i: number) => turns(i) ? Position.Left : Position.Right;
  const layout = [...chain, ...nodes.filter((node) => !next.has(node.id) && !prev.has(node.id))];
  return layout.map((node, i) => {
    const from = i === 0 || i >= chain.length ? null : i % cols === 0 ? Position.Top : turns(i) ? Position.Right : Position.Left;
    const to = i >= chain.length - 1 ? null : (i + 1) % cols === 0 ? Position.Bottom : horizontal(i);
    const column = turns(i) ? cols - i % cols - 1 : i % cols;
    return { ...node, position: { x: column * 234, y: Math.floor(i / cols) * 118 },
      data: { ...node.data, sourcePosition: to, targetPosition: from } };
  });
}
