import { assemble, control, type Assembly, type Scope, type Wire } from "./assemble";
import { constant, component, flow, input, outside, output, stock, carry, mount, wire } from "./examples/helpers";
import { fail, join, parentOf, unprefix, within, type Book, type Definition, type Link, type Use } from "./format";
import { unitOf, type Settings } from "./evaluate";

export function freeName(stem: string, taken: Iterable<string>) {
  const names = new Set(taken);
  const base = stem.slice(0, 59);
  let name = names.has(stem) ? base : stem;
  for (let i = 2; names.has(name); i++) name = base + "_" + i;
  return name;
}

export function here(a: Assembly, path: string) {
  return a.scopes.get(path) ?? fail("System path " + path + " does not exist.");
}

export function change(book: Book, id: string, fn: (d: Definition) => void) {
  const next = structuredClone(book);
  const d = next.definitions.find((d) => d.id === id) ?? fail("System definition " + id + " does not exist.");
  fn(d);
  return next;
}

/** A release carries its transitive definitions and local instance settings.
 * Measuring an extracted component uses its unconnected input defaults. */
export function extract(a: Assembly, path: string): Book {
  const scope = here(a, path);
  const ids = new Set<string>();
  function take(s: Scope) {
    if (ids.has(s.definition.id)) return;
    ids.add(s.definition.id);
    for (const child of s.children.values()) take(child);
  }
  take(scope);
  const book = structuredClone({ ...a.book, root: scope.definition.id, definitions: a.book.definitions.filter((d) => ids.has(d.id)) });
  if (!path) return book;
  // Test scenarios belong to the enclosing environment. The definition,
  // internal guards and its local state machines travel with the component.
  delete book.scenarios;
  delete book.family;
  delete book.adaptive;
  delete book.recourse;
  delete book.switching;
  // Carry the effective settings of this occurrence, including overrides
  // applied several boundaries above it. Never capture live input signals.
  const root = book.definitions.find((d) => d.id === book.root)!;
  const changes = new Map<string, number>();
  for (let key = path; key; key = parentOf(key)) {
    for (const [name, value] of Object.entries(here(a, key).instance?.settings ?? {})) {
      const address = join(key, name);
      if (within(address, path)) changes.set(unprefix(address, path), value);
    }
  }
  for (const [key, value] of changes) {
    const [first, ...rest] = key.split(".");
    const part = root.parts.find((p) => p.id === first);
    if (part?.kind === "constant") part.value = value;
    if (part?.kind === "system") part.settings = { ...part.settings, [rest.join(".")]: value };
  }
  if (book.pools) {
    const referenced = new Set(book.definitions.flatMap((d) => (d.reservations ?? []).map((r) => r.pool)));
    book.pools = book.pools.filter((pool) => referenced.has(pool.id));
    if (!book.pools.length) delete book.pools;
  }
  return book;
}

/** Drop the old dependency closure after a replacement or deletion. */
export function prune(book: Book) {
  const defs = new Map(book.definitions.map((d) => [d.id, d]));
  const seen = new Set([book.root]);
  for (const id of seen) for (const node of defs.get(id)?.parts ?? []) if (node.kind === "system") seen.add(node.ref);
  return { ...book, definitions: book.definitions.filter((d) => seen.has(d.id)) };
}

export function occurrences(a: Assembly, ref: string) {
  return [...a.scopes.values()].filter((s) => s.definition.id === ref);
}

/** Copy on write along the containment chain. Other uses keep their original
 * definitions even when the immediate parent is also a repeated instance. */
export function isolate(a: Assembly, path: string): Book {
  if (!path) return structuredClone(a.book);
  const steps = path.split(".");
  const book = structuredClone(a.book);
  const names = new Set(book.definitions.map((d) => d.id));
  let cursor = a.root, target = book.definitions.find((d) => d.id === book.root)!;
  for (const id of steps) {
    cursor = cursor.children.get(id) ?? fail("Cannot isolate " + path + ".");
    const via = target.parts.find((n) => n.id === id) as Use;
    if (occurrences(a, via.ref).length === 1) {
      target = book.definitions.find((d) => d.id === via.ref)!;
      continue;
    }
    const next = freeName(via.ref, names);
    names.add(next);
    via.ref = next;
    target = structuredClone(cursor.definition);
    target.id = next;
    target.name = cursor.name;
    book.definitions.push(target);
  }
  return book;
}

export function applySettings(a: Assembly, settings: Settings): Book {
  control(a, settings);
  return change(a.book, a.book.root, (root) => {
    for (const [path, value] of Object.entries(settings)) {
      const [id, ...rest] = path.split(".");
      const node = root.parts.find((n) => n.id === id);
      if (node?.kind === "constant") node.value = value;
      if (node?.kind === "system") node.settings = { ...node.settings, [rest.join(".")]: value };
    }
  });
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return "{" + Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
      .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v)).join(",") + "}";
  return JSON.stringify(value);
}
export function sameContent(a: unknown, b: unknown) { return canonical(a) === canonical(b); }
export function sourceOf(book: Book | Definition) { return canonical(book); }

/** Import with hygienic renaming. Resolve children first. Reuse an existing
 * definition only when its entire revised content (including refs) matches. */
export function nest(a: Assembly, path: string, source: Book, instanceId?: string, replace?: string) {
  const child = assemble(source);
  if (child.book.time.unit !== a.book.time.unit) fail("Choose a system on the same time unit. Convert the rates and delays before combining models.");
  const target = here(a, path);
  const next = structuredClone(a.book);
  const ancestors = new Set([...a.scopes.values()].filter((s) => within(path, s.path)).map((s) => s.definition.id));
  for (const pool of child.book.pools ?? []) {
    const original = next.pools?.find((p) => p.id === pool.id);
    if (!original) (next.pools ??= []).push(structuredClone(pool));
    else if (!sameContent(original, pool))
      fail("Resource " + pool.id + " differs. Match the unit, name and limit to share the pool, or rename one pool first.");
  }
  const ids = new Map(next.definitions.map((d) => [d.id, d]));
  const translated = new Map<string, string>();
  function place(scope: Scope): string {
    const prior = translated.get(scope.definition.id);
    if (prior) return prior;
    const def = structuredClone(scope.definition);
    for (const p of def.parts) if (p.kind === "system") p.ref = place(scope.children.get(p.id)!);
    const used = ids.get(def.id);
    if (!used || ancestors.has(def.id) || !sameContent(used, def)) {
      def.id = freeName(def.id, ids.keys());
      ids.set(def.id, def);
      next.definitions.push(def);
    }
    translated.set(scope.definition.id, def.id);
    return def.id;
  }
  const ref = place(child.root);
  const parent = ids.get(target.definition.id)!;
  let id = instanceId ?? freeName(ref, parent.parts.map((p) => p.id));
  if (replace) {
    const old = parent.parts.find((p) => p.id === replace);
    if (old?.kind !== "system") fail("Choose an existing system to replace.");
    id = old.id;
    old.ref = ref;
  } else parent.parts.push(mount(id, child.root.name, ref));
  const result = assemble(prune(next));
  return { book: result.book, path: join(path, id), translation: translated };
}

export function setConnection(a: Assembly, path: string, link: Link, previous?: Wire) {
  const owner = here(a, path);
  return change(a.book, owner.definition.id, (d) => {
    const i = previous ? owner.wires.indexOf(previous) : -1;
    if (i >= 0 && i < d.links.length) d.links[i] = link;
    else d.links.push(link);
  });
}

export function rawLink(w: Wire): Link {
  const { source: _source, target: _target, scope: _scope, id: _id, implicit: _implicit, initial: _initial, ...link } = w;
  return link;
}

/** Replace one signal by a first-order transfer system. Explicit startup
 * state is useful when a step response must begin away from equilibrium. */
export function addResponse(a: Assembly, w: Wire, time: number, initial = 0, name = "Signal filter") {
  const parent = here(a, w.scope);
  const unit = unitOf(a, w.source) || "1";
  const rateUnit = unit + "/" + a.book.time.unit;
  if (!(time > 0 && Number.isFinite(time))) fail("Enter a positive response time.");
  if (w.kind === "material" || w.implicit || !w.to.includes(".")) fail("Choose a signal into a system input.");
  const id = freeName("filter", parent.definition.parts.map((p) => p.id));
  const ref = freeName("response", a.book.definitions.map((d) => d.id));
  const response = component(ref, name, "Apply a signal gradually. The output closes 63% of a constant gap in one time constant.",
    [constant("reference", "Input", initial, unit), constant("tau", "Response time", time, a.book.time.unit),
      stock("actual", "Output", initial, unit), flow("rate", "Adjustment", "(reference - actual) / tau", rateUnit), outside()],
    [...carry("outside", "rate", "actual"), wire("reference", "rate"), wire("actual", "rate", undefined, "-")],
    [input("reference", "Input"), output("actual", "Output")]);
  const link = rawLink(w);
  const next = change(a.book, parent.definition.id, (d) => {
    d.parts.push(mount(id, name, ref));
    d.links.splice(parent.wires.indexOf(w), 1, { ...link, to: id + ".reference" }, wire(id + ".actual", w.to, name, "+", w.kind));
  });
  next.definitions.push(response);
  return { book: assemble(next).book, path: join(parent.path, id) };
}
