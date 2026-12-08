import type { Interface } from "@/domain/systemgraph/ports";
import type { Library, SgGraph, SgNode } from "@/domain/systemgraph/recursion";
import type { Template } from "@/domain/systemgraph/templates";

/**
 * An L-system as a template: a branch is `branches` copies of itself one level
 * down, chained with `joins` primitive steps between them, and a single
 * primitive at depth zero. Primitives at depth d: P(0) = 1,
 * P(d) = branches * P(d - 1) + joins.
 */

const IFACE: Interface = {
  inputs: [{ name: "x", kind: "information", unit: {}, schema: { type: "number" } }],
  outputs: [{ name: "y", kind: "information", unit: {}, schema: { type: "number" } }]
};

export function lsystem(branches: number, joins: number): Library {
  const nodes: SgNode[] = [];
  for (let i = 0; i < branches; i++) {
    nodes.push({ id: `b${i}`, name: `Branch ${i}`, iface: IFACE, instance: { template: "branch", minus: 1 } });
    if (i < joins) nodes.push({ id: `j${i}`, name: `Join ${i}`, iface: IFACE, behaviour: { kind: "opaque" } });
  }
  for (let i = branches; i < joins; i++) nodes.push({ id: `j${i}`, name: `Join ${i}`, iface: IFACE, behaviour: { kind: "opaque" } });
  const inputs: Record<string, Record<string, { node: string; port: string } | { outer: string }>> = {};
  nodes.forEach((n, i) => (inputs[n.id] = { x: i === 0 ? { outer: "x" } : { node: nodes[i - 1].id, port: "y" } }));
  const body: SgGraph = { outer: IFACE, nodes, inputs, outputs: { y: { node: nodes[nodes.length - 1].id, port: "y" } } };
  const template: Template = { id: "branch", name: "Branch", iface: IFACE, base: { kind: "opaque" }, body };
  return { systems: {}, templates: { branch: template } };
}

/** A root graph holding one branch at `depth`. */
export function lsystemRoot(depth: number): SgGraph {
  return { outer: IFACE, nodes: [{ id: "tree", name: "Tree", iface: IFACE, instance: { template: "branch", depth } }], inputs: { tree: { x: { outer: "x" } } }, outputs: { y: { node: "tree", port: "y" } } };
}

export const primitives = (branches: number, joins: number, depth: number): number => (depth === 0 ? 1 : branches * primitives(branches, joins, depth - 1) + joins);
