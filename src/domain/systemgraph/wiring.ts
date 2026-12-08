import { checkWire, interfaceProblems, sameInterface, type Interface, type PortType, type WireProblem } from "./ports";

/**
 * Wiring diagrams (spec section 3.1). A diagram has an outer interface and a
 * list of inner boxes, each with its own interface. Two maps wire them:
 * `inputs[k][port]` names the one source that feeds input `port` of box `k`
 * (an inner output or an outer input), and `outputs[port]` names the inner
 * output that outer output `port` reads.
 *
 * Diagrams are plain data. Boxes are numbered by position; substitution and
 * permutation renumber them deterministically, so two diagrams built by
 * different routes can be compared as JSON (see `canonical`).
 */

export type Source = { box: number; port: string } | { outer: string };
export type Tap = { box: number; port: string };

export type Diagram = {
  outer: Interface;
  boxes: readonly Interface[];
  /** One entry per box: its input port names to their sources. */
  inputs: ReadonlyArray<Readonly<Record<string, Source>>>;
  /** Outer output port names to the inner outputs they read. */
  outputs: Readonly<Record<string, Tap>>;
};

const isOuter = (s: Source): s is { outer: string } => "outer" in s;

function portOf(list: readonly PortType[], name: string): PortType | undefined {
  return list.find((p) => p.name === name);
}

function sourceType(d: Diagram, s: Source): PortType | undefined {
  return isOuter(s) ? portOf(d.outer.inputs, s.outer) : portOf(d.boxes[s.box]?.outputs ?? [], s.port);
}

const describe = (s: Source) => (isOuter(s) ? `outer input ${s.outer}` : `box ${s.box} output ${s.port}`);
const keyOf = (s: Source) => (isOuter(s) ? `outer:${s.outer}` : `${s.box}:${s.port}`);

/**
 * Checks a diagram. Errors: P1 (a wire whose kind, unit or schema does not
 * match), P2 (a material source feeding more than one input), P3 (a drain
 * fed by anything but an outer drain, or an outer drain feeding an ordinary
 * input), and structural
 * faults (a missing or unknown port, a box list that disagrees with its wiring).
 * Warning: a material source that feeds nothing, which leaks material and so
 * breaks conservation (law L6) unless an explicit loss is intended.
 */
export function validateDiagram(d: Diagram): WireProblem[] {
  const problems: WireProblem[] = [...interfaceProblems(d.outer, "The outer box")];
  const error = (code: WireProblem["code"], message: string) => problems.push({ code, severity: "error", message });
  if (d.inputs.length !== d.boxes.length) error("box_mismatch", `The diagram has ${d.boxes.length} boxes and wiring for ${d.inputs.length}.`);
  const uses = new Map<string, number>();
  const count = (s: Source) => uses.set(keyOf(s), (uses.get(keyOf(s)) ?? 0) + 1);

  d.boxes.forEach((box, k) => {
    problems.push(...interfaceProblems(box, `Box ${k}`));
    const wires = d.inputs[k] ?? {};
    for (const name of Object.keys(wires)) if (!portOf(box.inputs, name)) error("unknown_port", `Box ${k} has no input ${name}.`);
    for (const input of box.inputs) {
      const source = wires[input.name];
      if (!source) {
        error("missing_source", `Box ${k} input ${input.name} has no source; every input is fed by exactly one.`);
        continue;
      }
      const from = sourceType(d, source);
      if (!from) {
        error("unknown_port", `Box ${k} input ${input.name} reads ${describe(source)}, which does not exist.`);
        continue;
      }
      const why = checkWire(from, input);
      if (why) error("P1", `Rule P1: ${describe(source)} cannot feed box ${k} input ${input.name}. ${why}`);
      const drainWhy = checkDrain(source, from, input);
      if (drainWhy) error("P3", `Rule P3: ${describe(source)} cannot feed box ${k} input ${input.name}. ${drainWhy}`);
      count(source);
    }
  });

  for (const out of d.outer.outputs) {
    const tap = d.outputs[out.name];
    if (!tap) {
      error("missing_output", `Outer output ${out.name} reads nothing.`);
      continue;
    }
    const from = sourceType(d, tap);
    if (!from) {
      error("unknown_port", `Outer output ${out.name} reads ${describe(tap)}, which does not exist.`);
      continue;
    }
    const why = checkWire(from, out);
    if (why) error("P1", `Rule P1: ${describe(tap)} cannot feed outer output ${out.name}. ${why}`);
    count(tap);
  }
  for (const name of Object.keys(d.outputs)) if (!portOf(d.outer.outputs, name)) error("unknown_port", `The outer box has no output ${name}.`);

  const materialSources: Source[] = [
    ...d.outer.inputs.filter((p) => p.kind === "material").map((p) => ({ outer: p.name })),
    ...d.boxes.flatMap((b, k) => b.outputs.filter((p) => p.kind === "material").map((p) => ({ box: k, port: p.name })))
  ];
  for (const s of materialSources) {
    const n = uses.get(keyOf(s)) ?? 0;
    if (n > 1) error("P2", `Rule P2: ${describe(s)} is material and feeds ${n} places; material goes to one place, or through a splitter that conserves it.`);
    if (n === 0) problems.push({ code: "material_unconsumed", severity: "warning", message: `${describe(s)} is material and feeds nothing, so what it carries is lost.` });
  }
  return problems;
}

/**
 * Rule P3: a drain takes material out, so it is fed only from outside the
 * diagram, by an outer input that is itself a drain. A box's material output
 * wired into another box's drain would count the same material as leaving
 * twice; an outer drain wired into an ordinary input would count leaving
 * material as arriving. Either way the books (L6) stop balancing.
 */
function checkDrain(source: Source, from: PortType, to: PortType): string | null {
  if (to.drain && !isOuter(source)) return `${to.name} is a drain, and only an outer drain may feed a drain; a box's output may not.`;
  if (to.drain && !from.drain) return `${to.name} is a drain, and ${from.name} is not.`;
  if (from.drain && !to.drain) return `${from.name} is a drain and may feed only a drain.`;
  return null;
}

export const errorsOf = (problems: WireProblem[]) => problems.filter((p) => p.severity === "error");

/** One box wired straight through: the unit of substitution (law L1). */
export function identityDiagram(iface: Interface): Diagram {
  return {
    outer: iface,
    boxes: [iface],
    inputs: [Object.fromEntries(iface.inputs.map((p) => [p.name, { outer: p.name }]))],
    outputs: Object.fromEntries(iface.outputs.map((p) => [p.name, { box: 0, port: p.name }]))
  };
}

/**
 * Substitutes `inner` into box `k` of `outer` (written `outer ∘ₖ inner`). The
 * inner diagram's outer interface must equal box `k`'s. Its boxes take box
 * `k`'s place, in order; boxes after `k` shift by `inner.boxes.length - 1`.
 * A wire that read box `k` now reads the inner output that inner's `outputs`
 * names; an inner wire that read inner's outer input now reads whatever fed
 * box `k` in `outer`.
 */
export function substitute(outer: Diagram, k: number, inner: Diagram): Diagram {
  if (k < 0 || k >= outer.boxes.length) throw new Error(`There is no box ${k} to substitute into.`);
  if (!sameInterface(inner.outer, outer.boxes[k])) throw new Error(`The diagram substituted into box ${k} must have that box's interface.`);
  const m = inner.boxes.length;
  const shift = (j: number) => (j < k ? j : j + m - 1);
  const fromOuter = (s: Source): Source => {
    if (isOuter(s)) return s;
    if (s.box !== k) return { box: shift(s.box), port: s.port };
    const tap = inner.outputs[s.port];
    if (!tap) throw new Error(`Box ${k} output ${s.port} is not produced by the substituted diagram.`);
    return { box: k + tap.box, port: tap.port };
  };
  const fromInner = (s: Source): Source => {
    if (!isOuter(s)) return { box: k + s.box, port: s.port };
    const fed = outer.inputs[k]?.[s.outer];
    if (!fed) throw new Error(`Box ${k} input ${s.outer} has no source.`);
    return fromOuter(fed);
  };
  const mapWires = (w: Readonly<Record<string, Source>>, f: (s: Source) => Source) => Object.fromEntries(Object.entries(w).map(([p, s]) => [p, f(s)]));
  return {
    outer: outer.outer,
    boxes: [...outer.boxes.slice(0, k), ...inner.boxes, ...outer.boxes.slice(k + 1)],
    inputs: [
      ...outer.inputs.slice(0, k).map((w) => mapWires(w, fromOuter)),
      ...inner.inputs.map((w) => mapWires(w, fromInner)),
      ...outer.inputs.slice(k + 1).map((w) => mapWires(w, fromOuter))
    ],
    outputs: Object.fromEntries(Object.entries(outer.outputs).map(([p, t]) => [p, fromOuter(t) as Tap]))
  };
}

/**
 * Renumbers boxes: box `j` of the result is box `order[j]` of `d`. Filling the
 * result with systems permuted the same way gives the same composite (law L3).
 */
export function permute(d: Diagram, order: readonly number[]): Diagram {
  if (order.length !== d.boxes.length || new Set(order).size !== order.length || order.some((j) => j < 0 || j >= order.length)) throw new Error("A renumbering must name every box once.");
  const where = new Map(order.map((old, j) => [old, j]));
  const move = (s: Source): Source => (isOuter(s) ? s : { box: where.get(s.box)!, port: s.port });
  return {
    outer: d.outer,
    boxes: order.map((j) => d.boxes[j]),
    inputs: order.map((j) => Object.fromEntries(Object.entries(d.inputs[j]).map(([p, s]) => [p, move(s)]))),
    outputs: Object.fromEntries(Object.entries(d.outputs).map(([p, t]) => [p, move(t) as Tap]))
  };
}

/** A stable JSON form: object keys sorted, list order kept. Equal diagrams give equal strings. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v
  );
}
