import type { Assembly, Wire } from "./assemble";
import { fail, parentOf, within } from "./format";

/** Use the same causal orientation for impact, cross-boundary accounting
 * and structural path checks. The underlying wire identity never changes. */
export function influenceWire(a:Assembly,original:Wire):Wire|undefined {
  const material = original.kind === "material";
  const kind = a.variables.get(original.source)?.part.kind;
  if (material && (kind === "cloud" || a.variables.get(original.target)?.part.kind === "cloud")) return;
  // A withdrawal determines a stock's derivative. The reverse relation
  // only exists if a policy or equation actually reads that stock.
  return material && kind === "stock" ? {
    ...original, source: original.target, target: original.source, from: original.to, to: original.from,
    polarity: "-", label: "Withdrawal lowers stock"
  } : original;
}

/** Breadth first over resolved signal endpoints. A route describes a
 * possible influence, never an assertion that the response is non-zero. */
export function impact(a: Assembly, start: string, reverse = false, shared = false) {
  const variable = a.variables.get(start);
  const owner = a.scopes.get(variable ? parentOf(start) : start) ?? fail("Choose a part to trace.");
  const sources = shared ? [...a.scopes.values()].filter((s) => s.definition.id === owner.definition.id) : [owner];
  const first = new Set<string>();
  for (const s of sources) {
    if (variable) first.add((s.path ? s.path + "." : "") + variable.part.id);
    else for (const v of a.variables.keys()) if (within(v, s.path)) first.add(v);
  }
  const edges = new Map<string, Wire[]>();
  for (const original of a.wires) {
    const wire=influenceWire(a,original);
    if(!wire)continue;
    const key = reverse ? wire.target : wire.source;
    const row = edges.get(key) ?? [];
    row.push(wire);
    edges.set(key, row);
  }
  const queue = [...first];
  const result = new Map<string, { distance: number; via?: Wire }>(queue.map((k) => [k, { distance: 0 }]));
  for (const path of queue) {
    for (const via of edges.get(path) ?? []) {
      const next = reverse ? via.source : via.target;
      if (!result.has(next)) {
        result.set(next, { distance: result.get(path)!.distance + 1, via });
        queue.push(next);
      }
    }
  }
  const route = (end: string) => {
    const path: Wire[] = [];
    let point = end;
    for (;;) {
      const via = result.get(point)?.via;
      if (!via) break;
      path.push(via);
      point = reverse ? via.target : via.source;
    }
    return reverse ? path : path.reverse();
  };
  const targets = a.goals.filter((g) => result.has(g.variable));
  const systems = new Set([...result.keys()].map(parentOf));
  return { first, result, targets, systems, route };
}
