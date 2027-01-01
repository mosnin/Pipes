import { shareStocks, type Sharing } from "./sharing/model";
import { validateFamily } from "./architecture/declarations";
import { timingPrograms } from "./temporal/resolve";
import { validateScenarios } from "./scenario";
import { compileFailures, type Network as FailureNetwork } from "./failure/network";
import { compileProtocol, type Network } from "./protocol";
import { parse, references } from "@/domain/dynamics/expr";
import { GRAPH_VERSION, type GraphEdge, type GraphNode, type Port, type SystemGraph } from "@/domain/dynamics/types";
import { parseUnit, sameUnit } from "@/domain/dynamics/units";
import { BOUNDS, MAX_QUANTITY, fail, join, readBook, type Book, type Definition, type Element, type Link, type Measure, type Part, type Use } from "./format";

export type Variable = { path: string; owner: string; part: Element };
export type Wire = Link & { id: string; scope: string; source: string; target: string; implicit: boolean; initial?: boolean; shared?:boolean; local?:{source:string;target:string} };
export type Scope = {
  path: string; definition: Definition; name: string; instance?: Use;
  children: Map<string, Scope>; ports: Port[]; wires: Wire[]; graph: SystemGraph;
};
export type Goal = Measure & { scope: string; variable: string };
export type Assembly = {
  sharing?:Sharing;
  timing?: ReturnType<typeof timingPrograms>;
  faults?: FailureNetwork; network?: Network; book: Book; root: Scope; scopes: Map<string, Scope>; variables: Map<string, Variable>;
  controls: Map<string, number>; wires: Wire[]; goals: Goal[]; work: number;
};

export function indexById<T extends { id: string }>(items: T[], name: string) {
  const byId = new Map<string, T>();
  for (const x of items) {
    if (byId.has(x.id)) fail(name + " contains two entries called " + x.id + ".");
    byId.set(x.id, x);
  }
  return byId;
}

export function formula(node: Part) {
  return "equation" in node ? node.equation : node.kind === "agent" ? node.rule : undefined;
}

/** Explicit connections carry a sign, a delay or other semantics. Add the
 * remaining equation dependencies so a hidden link cannot escape the map. */
export function connections(def: Definition) {
  const links: (Link & { implicit: boolean; initial?: boolean })[] = def.links.map((e) => ({ ...e, implicit: false }));
  const isSignal = (e: Link) => e.kind !== "material";
  const key = (e: Link) => (isSignal(e) ? "s" : "m") + "/" + e.from + "/" + e.to;
  const seen = new Set(links.map(key));
  if (seen.size < links.length) fail(def.name + " has a repeated link.");
  for (const part of def.parts) {
    const equation = formula(part) ?? (part.kind === "stock" ? part.initial : undefined);
    if (!equation) continue;
    let refs: Set<string>;
    try { refs = references(parse(equation)); }
    catch (error) { fail(def.name + " / " + part.name + " · " + (error instanceof Error ? error.message : "Check the expression.")); }
    for (const from of refs) {
      const link = { from, to: part.id, kind: "information" as const, implicit: true };
      if (from.split(".").length > 2) fail(part.name + " can read a child only through one of its output ports.");
      if (part.kind === "stock") {
        if (!def.parts.some((p) => p.id === from && ["constant", "stock"].includes(p.kind))) fail(part.name + " needs a local stock or constant for its initial value.");
        if (!seen.has(key(link))) links.push({ ...link, initial: true, label: "Initial value" });
      } else if (!seen.has(key(link))) links.push(link);
    }
  }
  return links;
}

function checkUnits(from: string | undefined, to: string | undefined, title: string) {
  if (!from && !to) return;
  const a = from && parseUnit(from);
  const b = to && parseUnit(to);
  if (!a || !b || !sameUnit(a, b)) fail(title + " · " + (from || "No unit") + " and " + (to || "no unit") + " are incompatible. Add an explicit conversion.");
}

function checkMeasure(measure: Measure, book: Book) {
  const { min, max, from = book.time.start, until = book.time.stop } = measure;
  const t = book.time;
  if (min !== undefined && max !== undefined && min > max) fail(measure.name + " needs a minimum at or below its maximum.");
  if (from < t.start || until > t.stop || until < from ||
      Math.ceil((from - t.start) / t.dt - 1e-8) > Math.floor((until - t.start) / t.dt + 1e-8))
    fail(measure.name + " needs a window that contains at least one sample in the simulation.");
}

/** Keep reusable definitions separate from their occurrences. Only the
 * numerical backend receives a fully expanded stock and flow graph. */
export function assemble(input: unknown): Assembly {
  const book = readBook(input);
  const definitions = indexById(book.definitions, "The library");
  const pools = indexById(book.pools ?? [], "Resource limits");
  const scopes = new Map<string, Scope>();
  const variables = new Map<string, Variable>();
  const controls = new Map<string, number>();
  const drive = new Set<string>();
  const configured = new Set<string>();
  const wires: Wire[] = [];
  const goals: Goal[] = [];
  const stack = new Set<string>();
  const used = new Set<string>();
  const resolved = new Map<string, ReturnType<typeof connections>>();
  const unitOf = (path: string) => {
    const node = variables.get(path)?.part;
    return node && "unit" in node ? node.unit : undefined;
  };

  function expand(id: string, path: string, instance?: Use): Scope {
    const def = definitions.get(id) ?? fail((path || "Root") + " refers to an unknown system " + id + ".");
    if (stack.has(id)) fail(path + " contains " + id + " again. Connect a feedback signal instead of nesting a system in itself.");
    if (stack.size > BOUNDS.depth) fail("Nesting exceeds " + BOUNDS.depth + " levels at " + path + ".");
    if (variables.size + scopes.size > BOUNDS.parts) fail("This system exceeds the expanded part budget.");
    used.add(id);
    stack.add(id);
    const parts = indexById(def.parts, def.name);
    indexById(def.ports, def.name + " ports");
    const assigned = new Set<string>();
    for (const rule of def.reservations ?? []) {
      const pool = pools.get(rule.pool) ?? fail(def.name + " reserves an unknown resource " + rule.pool + ".");
      if (assigned.has(rule.pool)) fail(def.name + " reserves " + pool.name + " twice.");
      assigned.add(rule.pool);
      if (typeof rule.own === "string") {
        const part = parts.get(rule.own);
        if (part?.kind !== "constant") fail(def.name + " must reserve a quantity or a local parameter for " + pool.name + ".");
        checkUnits(part.unit ?? "1", pool.unit, def.name + " / " + pool.name);
      }
    }
    const nodes: GraphNode[] = [], edges: GraphEdge[] = [];
    const scope: Scope = {
      path, name: instance?.name ?? def.name, definition: def, instance,
      children: new Map(), ports: [], wires: [],
      graph: { version: GRAPH_VERSION, time: book.time, method: book.method, seed: book.seed, nodes, edges, annotations: def.annotations ?? [] }
    };
    scopes.set(path, scope);
    for (const part of def.parts) {
      const key = join(path, part.id);
      if (part.kind === "system") {
        const sub = expand(part.ref, key, part);
        scope.children.set(part.id, sub);
        nodes.push({ id: part.id, name: part.name, kind: "system", ports: sub.ports, graph: sub.graph, position: part.position, note: part.note });
      } else {
        if (variables.size + scopes.size > BOUNDS.parts) fail("This system exceeds the expanded part budget.");
        const value = { ...part };
        variables.set(key, { path: key, owner: path, part: value });
        if (value.kind === "constant") controls.set(key, value.value);
        nodes.push(value);
      }
    }
    for (const [address, value] of Object.entries(instance?.settings ?? {})) {
      const key = join(path, address);
      const node = variables.get(key)?.part;
      if (node?.kind !== "constant") fail(key + " cannot take a setting. Choose a constant.");
      node.value = value;
      controls.set(key, value);
      configured.add(key);
    }

    function resolve(endpoint: string, want: Port["kind"]) {
      const [name, portId] = endpoint.split(".");
      const part = parts.get(name) ?? fail(def.name + " has no part called " + name + ".");
      if (part.kind !== "system") {
        if (portId) fail(name + " is not a system. Remove the port name.");
        return name;
      }
      const port = scope.children.get(name)?.ports.find((p) => p.id === portId);
      if (port?.kind !== want) fail(def.name + " needs a " + want + " port at " + endpoint + ".");
      return join(name, port.binds);
    }
    for (const port of def.ports) {
      const binds = resolve(port.binds, port.kind);
      const key = join(path, binds);
      const value = variables.get(key)?.part;
      if (!value || value.kind === "cloud" ||
          (port.kind === "info_in" && value.kind !== "constant" && value.kind !== "auxiliary") ||
          ((port.kind === "inflow" || port.kind === "outflow") && value.kind !== "stock"))
        fail(def.name + " · " + port.name + " cannot bind to " + binds + ".");
      if (port.unit) checkUnits(port.unit, unitOf(key), def.name + " / " + port.name);
      scope.ports.push({ ...port, binds, unit: port.unit ?? unitOf(key) });
    }
    const local = resolved.get(id) ?? connections(def);
    resolved.set(id, local);
    for (const [i, link] of local.entries()) {
      if (wires.length >= BOUNDS.links) fail("This system exceeds the expanded connection budget.");
      const material = link.kind === "material";
      const from = resolve(link.from, material ? "outflow" : "info_out");
      const to = resolve(link.to, material ? "inflow" : "info_in");
      const source = join(path, from), target = join(path, to);
      const [a, fromPort] = link.from.split("."), [b, toPort] = link.to.split(".");
      const edgeId = "e" + (i + 1);
      if (!material && toPort) {
        if (drive.has(target)) fail(target + " already has a source. Combine the signals explicitly.");
        drive.add(target);
        checkUnits(unitOf(source), unitOf(target), source + " → " + target);
      }
      if (material && link.polarity) fail(link.from + " → " + link.to + " has a material direction. Remove the polarity.");
      if (!link.initial) edges.push({ id: edgeId, from: a, to: b, fromPort, toPort, kind: material ? "material" : "information",
        polarity: link.polarity, delay: link.delay });
      const wire: Wire = { ...link, scope: path, id: join(path, edgeId), source, target };
      scope.wires.push(wire);
      wires.push(wire);
    }
    for (const m of def.measures) {
      if (goals.length >= BOUNDS.measures) fail("Too many measurements in the expanded system.");
      const variable = join(path, m.path);
      const part = variables.get(variable)?.part;
      if (!part || part.kind === "cloud") fail(m.name + " cannot measure " + variable + ".");
      checkMeasure(m, book);
      goals.push({ ...m, scope: path, variable });
    }
    stack.delete(id);
    return scope;
  }

  const root = expand(book.root, "");
  const unused = book.definitions.filter((d) => !used.has(d.id));
  if (unused.length) fail("These definitions have no instances. Remove them or place them inside a system. " + unused.map((x) => x.id).join(", "));
  for (const key of drive) {
    if (configured.has(key)) fail(key + " has both a connected input and a setting. Choose one.");
    controls.delete(key);
  }
  for (const scope of scopes.values()) for (const rule of scope.definition.reservations ?? []) {
    if (typeof rule.own !== "string") continue;
    const key = join(scope.path, rule.own);
    const n = controls.get(key);
    if (n === undefined || !Number.isInteger(n) || n < 0 || n > MAX_QUANTITY)
      fail(key + " must be an adjustable integer from 0 to " + MAX_QUANTITY + " to reserve " + rule.pool + ".");
  }
  const { start, stop, dt } = book.time;
  const steps = (stop - start) / dt;
  if (Math.abs(steps - Math.round(steps)) > 1e-7) fail("The time span must contain a whole number of steps.");
  const work = (Math.round(steps) + 1) * (variables.size + wires.length + goals.length + 1);
  const network = compileProtocol(root, scopes);
  const faults=compileFailures({scopes});
  const result: Assembly = { book, root, scopes, variables, controls, wires, goals, work, network, ...(faults ? {faults} : {}) };
  shareStocks(result);
  validateScenarios(result);
  const programs = timingPrograms(result);
  if (programs.length) {
    result.timing = programs;
    result.work += (Math.round(steps)+1) * programs.reduce((sum,p) => sum+p.contract.rows.length,0);
  }
  if(book.family) validateFamily(result,book.family,assemble);
  return result;
}

export function control(assembly: Assembly, settings: Record<string, number>) {
  for (const [name, v] of Object.entries(settings)) {
    if (!assembly.controls.has(name)) fail("No adjustable constant at " + name + ".");
    if (!Number.isFinite(v)) fail("Use a finite setting for " + name + ".");
  }
}
