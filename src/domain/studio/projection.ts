import type { Assembly, Scope, Variable, Wire } from "./assemble";
import { join, within } from "./format";

export type Mark = {
  path: string; name: string; group: string; kind: Variable["part"]["kind"] | "system"; collapsed: boolean;
};
export type Trace = { from: string; to: string; wires: Wire[] };
export type Layer = { marks: Mark[]; traces: Trace[]; visible: Map<string, string>; scope: Scope; clipped: number };

/** Every view is a quotient of the same addressed network. An opaque child
 * keeps its external wires while hiding edges entirely inside the boundary. */
export function project(a: Assembly, scope: Scope, depth = 32, bound = 320, open?: ReadonlySet<string>): Layer {
  const visible = new Map<string, string>();
  const marks: Mark[] = [];
  let clipped = 0;
  const descend = (s: Scope, level: number, root: string, reserved: number) => {
    const parts = s.definition.parts;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const path = join(s.path, part.id);
      const group = root || (part.kind === "system" ? path : scope.path);
      const child = s.children.get(part.id);
      const left = reserved + parts.length - i - 1;
      const expand = open ? open.has(path) : level < depth;
      if (child && expand && child.definition.parts.length && marks.length + left + child.definition.parts.length <= bound) {
        descend(child, level + 1, group, left);
      } else {
        if (child && expand && child.definition.parts.length) clipped++;
        marks.push({ path, name: part.name, group, kind: a.sharing?.members.has(path)?"auxiliary":part.kind, collapsed: !!child });
        if (child) {
          for (const [name] of a.variables) if (within(name, path)) visible.set(name, path);
        } else visible.set(path, path);
      }
    }
  };
  descend(scope, 1, "", 0);
  const paths = new Map<string, Trace>();
  for (const w of a.wires) {
    const from = visible.get(w.source)??(w.local&&visible.get(w.local.source));
    const to = visible.get(w.target)??(w.local&&visible.get(w.local.target));
    if (!from || !to || (!w.shared && !within(w.scope, scope.path))) continue;
    if (from === to && a.scopes.has(from) && within(w.scope, from)) continue;
    const key = from + "→" + to;
    const trace = paths.get(key) ?? { from, to, wires: [] };
    trace.wires.push(w);
    paths.set(key, trace);
  }
  return { marks, traces: [...paths.values()], visible, scope, clipped };
}

export function scopeWires(a: Assembly, path: string) {
  const incoming: Wire[] = [], outgoing: Wire[] = [];
  for (const wire of a.wires) {
    const from = within(wire.source, path), to = within(wire.target, path);
    if (from && !to) outgoing.push(wire);
    if (to && !from) incoming.push(wire);
  }
  return { incoming, outgoing };
}

export function describe(a: Assembly, path: string) {
  return a.scopes.get(path)?.name ?? a.variables.get(path)?.part.name ?? path;
}

export function trail(a: Assembly, path: string) {
  const parts = path ? path.split(".") : [];
  return ["", ...parts.map((_, i) => parts.slice(0, i + 1).join("."))].map((id) => ({ id, name: describe(a, id) }));
}
