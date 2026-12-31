import { z } from "zod";
import { formatUnit, parseUnit } from "@/domain/dynamics/units";
import type { Assembly } from "../assemble";
import { here } from "../composition";
import { address, fail, join, leaf, parentOf, type Link } from "../format";

export const signal = z.strictObject({ from: address, to: address });
export type Signal = z.infer<typeof signal>;
export type Match = Signal & { input: boolean; unit: string; fromName: string; toName: string };

function dimension(unit?: string) {
  const value = unit && parseUnit(unit);
  return value ? formatUnit(value) : null;
}

// The unqualified end is a public port on the incoming component. The
// qualified end is a public port on an existing sibling. No internal paths,
// actuator bindings, implicit scaling or material connections are inferred.
export function matches(host: Assembly, path: string, incoming: Assembly) {
  const scope = here(host, path);
  const ports = new Map<string, typeof incoming.root.ports>();
  const fed = new Set(host.wires.filter(w => w.to.includes(".") && w.kind !== "material").map(w => w.target));
  const already = new Set(incoming.wires.filter(w => w.to.includes(".") && w.kind !== "material").map(w => w.target));
  for (const p of incoming.root.ports) {
    const unit = dimension(p.unit);
    if (!unit || (p.kind !== "info_in" && p.kind !== "info_out")) continue;
    if (p.kind === "info_in" && already.has(p.binds)) continue;
    const key = p.kind + "/" + unit;
    ports.set(key, [...(ports.get(key) ?? []), p]);
  }
  const pairs: Match[] = [];
  let count = 0;
  for (const [id, neighbor] of scope.children) for (const p of neighbor.ports) {
    if (p.kind !== "info_in" && p.kind !== "info_out") continue;
    const input = p.kind === "info_out";
    if (!input && fed.has(join(neighbor.path, p.binds))) continue;
    const unit = dimension(p.unit);
    if (!unit) continue;
    const group = ports.get((input ? "info_in" : "info_out") + "/" + unit) ?? [];
    count += group.length;
    for (const q of group) {
      if (pairs.length === 256) break;
      const key = join(id, p.id);
      const title = neighbor.name + " · " + p.name;
      pairs.push(input ? { from: key, to: q.id, fromName: title, toName: q.name, unit, input }
        : { from: q.id, to: key, fromName: q.name, toName: title, unit, input });
    }
  }
  return { count, pairs };
}

export function connect(a: Assembly, path: string, options: ReturnType<typeof matches>, selected: Signal[]) {
  if (selected.length > 16) fail("Choose up to 16 signals.");
  const links: Link[] = [];
  const child = leaf(path);
  const targets = new Set<string>();
  for (const { from, to } of selected) {
    const pair = options.pairs.find(p => p.from === from && p.to === to);
    if (!pair) fail("Select a compatible public signal at this installation.");
    const target = pair.input ? join(child, to) : to;
    if (targets.has(target)) fail("Only one signal can supply " + target + ".");
    targets.add(target);
    links.push({ from: pair.input ? from : join(child, from), to: target, kind: "information" });
  }
  const next = structuredClone(a.book);
  const owner = here(a, parentOf(path)).definition.id;
  next.definitions.find(d => d.id === owner)!.links.push(...links);
  return next;
}
