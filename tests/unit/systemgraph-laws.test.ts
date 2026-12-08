import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { compose, CompositionError } from "@/domain/systemgraph/compose";
import { run, type Signals, type System } from "@/domain/systemgraph/system";
import { canonical, identityDiagram, permute, substitute, type Diagram } from "@/domain/systemgraph/wiring";
import { fromDynamics } from "@/domain/systemgraph/from_dynamics";
import { createStepper, type Stepper, type StepState } from "@/domain/dynamics/simulate";
import { MODEL_TEMPLATES } from "@/domain/dynamics/archetypes";
import type { SystemGraph, SystemNode } from "@/domain/dynamics/types";
import { randomDiagram, randomInputs, randomInterface, randomMachine, rng, seeds, type Rng } from "../support/systemgraph-arbitraries";

/**
 * The composition laws of spec section 3.3, as properties over random legal
 * diagrams filled with random finite state Moore machines.
 */

// Property runs are long on a loaded machine; the work, not the clock, is what is tested.
vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 40 });

const SEQUENCES = 200;
const LENGTH = 50;

const fill = (r: Rng, d: Diagram): System[] => d.boxes.map((b) => randomMachine(r, b));
const outputsOf = (s: System, inputs: Signals[]) => canonical(run(s, inputs).outputs);

/** A two level case: Φ, a box k in it, and Ψ that fits box k. */
function nested(seedA: number, seedB: number) {
  const r = rng(seedA);
  const phi = randomDiagram(r, randomInterface(r));
  const k = r.int(0, phi.boxes.length - 1);
  const psi = randomDiagram(rng(seedB), phi.boxes[k]);
  return { r, phi, k, psi };
}

/** Splices a nested composite's state (box k holds Ψ's list of states) into the flat list. */
const splice = (x: readonly unknown[], k: number) => [...x.slice(0, k), ...(x[k] as unknown[]), ...x.slice(k + 1)];

describe("composition laws", () => {
  it("L1 unit: substituting an identity changes nothing, as diagrams", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const phi = randomDiagram(r, randomInterface(r));
        const k = r.int(0, phi.boxes.length - 1);
        const right = substitute(phi, k, identityDiagram(phi.boxes[k]));
        const left = substitute(identityDiagram(phi.outer), 0, phi);
        return canonical(right) === canonical(phi) && canonical(left) === canonical(phi);
      })
    );
  });

  it("L1 identity: a box wired straight through behaves as the box", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const iface = randomInterface(r);
        const machine = randomMachine(r, iface);
        const wrapped = compose(identityDiagram(iface), [machine]);
        for (let j = 0; j < 20; j++) {
          const inputs = randomInputs(r, iface, LENGTH);
          if (outputsOf(wrapped, inputs) !== outputsOf(machine, inputs)) return false;
        }
        return true;
      })
    );
  });

  it("L2 associativity of substitution, nested", () => {
    fc.assert(
      fc.property(seeds, seeds, seeds, (a, b, c) => {
        const { r, phi, k, psi } = nested(a, b);
        const i = r.int(0, psi.boxes.length - 1);
        const theta = randomDiagram(rng(c), psi.boxes[i]);
        return canonical(substitute(substitute(phi, k, psi), k + i, theta)) === canonical(substitute(phi, k, substitute(psi, i, theta)));
      })
    );
  });

  it("L2 associativity of substitution, into two different boxes", () => {
    fc.assert(
      fc.property(seeds, seeds, seeds, (a, b, c) => {
        const r = rng(a);
        const phi = randomDiagram(r, randomInterface(r), 4);
        fc.pre(phi.boxes.length >= 2);
        const j = r.int(0, phi.boxes.length - 2);
        const k = r.int(j + 1, phi.boxes.length - 1);
        const psi = randomDiagram(rng(b), phi.boxes[k]);
        const theta = randomDiagram(rng(c), phi.boxes[j]);
        const oneWay = substitute(substitute(phi, k, psi), j, theta);
        const otherWay = substitute(substitute(phi, j, theta), k + theta.boxes.length - 1, psi);
        return canonical(oneWay) === canonical(otherWay);
      })
    );
  });

  it("L3 equivariance: renumbering boxes and systems together gives the same composite", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const phi = randomDiagram(r, randomInterface(r), 4);
        const systems = fill(r, phi);
        const order = phi.boxes.map((_, j) => j);
        for (let j = order.length - 1; j > 0; j--) {
          const t = r.int(0, j);
          [order[j], order[t]] = [order[t], order[j]];
        }
        const a = compose(phi, systems);
        const b = compose(permute(phi, order), order.map((j) => systems[j]));
        for (let n = 0; n < 20; n++) {
          const inputs = randomInputs(r, phi.outer, LENGTH);
          if (outputsOf(a, inputs) !== outputsOf(b, inputs)) return false;
        }
        return true;
      })
    );
  });

  it("L4 nested simulation equals flattened simulation (200 sequences of 50 per case)", () => {
    fc.assert(
      fc.property(seeds, seeds, (a, b) => {
        const { r, phi, k, psi } = nested(a, b);
        const outerSystems = fill(r, phi);
        const innerSystems = fill(r, psi);
        const nestedSystem = compose(phi, [...outerSystems.slice(0, k), compose(psi, innerSystems), ...outerSystems.slice(k + 1)]);
        const flatSystem = compose(substitute(phi, k, psi), [...outerSystems.slice(0, k), ...innerSystems, ...outerSystems.slice(k + 1)]);
        for (let n = 0; n < SEQUENCES; n++) {
          const inputs = randomInputs(r, phi.outer, LENGTH);
          const x = run(nestedSystem, inputs);
          const y = run(flatSystem, inputs);
          if (canonical(x.outputs) !== canonical(y.outputs)) return false;
          if (canonical(x.states.map((s) => splice(s, k))) !== canonical(y.states)) return false;
        }
        return true;
      }),
      { numRuns: 25 }
    );
  });

  it("L6 material is conserved through composition: held changes by dt times what crosses the boundary", () => {
    fc.assert(
      fc.property(seeds, seeds, (a, b) => {
        const { r, phi, k, psi } = nested(a, b);
        const dt = r.pick([0.25, 0.5, 1]);
        const { diagram, dynamics } = withDynamicsBoxes(r, substitute(phi, k, psi), dt);
        const systems = diagram.boxes.map((box, i) => dynamics.get(i)?.system ?? randomMachine(r, box, dt));
        const flat = compose(diagram, systems);
        const materialIn = phi.outer.inputs.filter((p) => p.kind === "material").map((p) => p.name);
        const materialOut = phi.outer.outputs.filter((p) => p.kind === "material").map((p) => p.name);
        // Flow across the boundaries of the dynamics boxes' own clouds, at the rate fed in this step.
        const clouds = (x: readonly unknown[]) =>
          [...dynamics].reduce((sum, [i, d]) => {
            const rate = systems[d.from.box].readout(x[d.from.box])[d.from.port] as number;
            return sum + d.stepper.boundary(d.stepper.observe(x[i] as StepState, { values: {}, rates: { [d.stock]: rate } }));
          }, 0);
        let x = flat.initial;
        for (const u of randomInputs(r, phi.outer, LENGTH)) {
          const y = flat.readout(x);
          const next = flat.update(x, u);
          const crossing = materialIn.reduce((s, p) => s + (u[p] as number), 0) - materialOut.reduce((s, p) => s + (y[p] as number), 0) + clouds(x);
          const expected = flat.held!(x) + dt * crossing;
          const got = flat.held!(next);
          if (Math.abs(got - expected) > 1e-9 * Math.max(1, Math.abs(expected))) return false;
          x = next;
        }
        return true;
      })
    );
  });
});

type DynamicsBox = { system: System; stepper: Stepper; stock: string; from: { box: number; port: string } };

/**
 * Adds one or two S1 models through the adapter to a diagram, each fed at one
 * stock by a new material output of a random existing box, and each with a
 * third order material delay on a pipe into a stock, so material in transit
 * counts. The models keep their clouds, so material also crosses their own
 * boundary; the L6 check counts that flow.
 */
function withDynamicsBoxes(r: Rng, d: Diagram, dt: number): { diagram: Diagram; dynamics: Map<number, DynamicsBox> } {
  const boxes = d.boxes.map((box) => ({ inputs: [...box.inputs], outputs: [...box.outputs] }));
  const inputs = d.inputs.map((i) => ({ ...i }));
  const dynamics = new Map<number, DynamicsBox>();
  for (let n = r.int(1, 2); n > 0; n--) {
    const t = r.pick(MODEL_TEMPLATES);
    const into = t.graph.edges.find((e) => e.kind === "material" && t.graph.nodes.find((v) => v.id === e.to)?.kind === "stock");
    if (!into) continue;
    const graph: SystemGraph = { ...t.graph, edges: t.graph.edges.map((e) => (e === into ? { ...e, delay: { order: 3 as const, time: 4 } } : e)) };
    const stock = into.to;
    const node: SystemNode = { id: "sys", name: t.id, kind: "system", ports: [{ id: "feed", kind: "inflow", name: "feed", binds: stock }], graph };
    const { system } = fromDynamics(node, { method: "euler", dt });
    const { stepper } = createStepper(graph, { method: "euler", dt });
    if (!system || !stepper) continue;
    const source = r.int(0, d.boxes.length - 1);
    const port = `o${boxes[source].outputs.length}`;
    boxes[source].outputs.push({ ...system.iface.inputs[0], name: port });
    const at = boxes.length;
    boxes.push({ inputs: [...system.iface.inputs], outputs: [...system.iface.outputs] });
    inputs.push({ feed: { box: source, port } });
    dynamics.set(at, { system, stepper, stock, from: { box: source, port } });
  }
  return { diagram: { ...d, boxes, inputs }, dynamics };
}

describe("compose", () => {
  it("refuses a system whose interface differs from its box, and an illegal diagram, naming why", () => {
    const r = rng(7);
    const phi = randomDiagram(r, randomInterface(r));
    const wrong = randomMachine(r, { inputs: [], outputs: [{ name: "zz", kind: "control", unit: {}, schema: { type: "boolean" } }] });
    expect(() => compose(phi, phi.boxes.map(() => wrong))).toThrow(CompositionError);
    const broken: Diagram = { ...phi, inputs: phi.inputs.map(() => ({})) };
    const hasInputs = phi.boxes.some((b) => b.inputs.length > 0);
    if (hasInputs) expect(() => compose(broken, fill(r, phi))).toThrow(/no source/);
  });

  it("a composite reads every output before any update, so feedback is a step, not an equation", () => {
    // Two counters in a ring: each adds what the other showed. Moore readouts make the ring well defined.
    const iface = { inputs: [{ name: "in", kind: "information" as const, unit: {}, schema: { type: "number" as const } }], outputs: [{ name: "out", kind: "information" as const, unit: {}, schema: { type: "number" as const } }] };
    const counter = (start: number): System<number> => ({ iface, initial: start, update: (x, u) => x + (u.in as number), readout: (x) => ({ out: x }) });
    const ring: Diagram = { outer: { inputs: [], outputs: [iface.outputs[0]] }, boxes: [iface, iface], inputs: [{ in: { box: 1, port: "out" } }, { in: { box: 0, port: "out" } }], outputs: { out: { box: 0, port: "out" } } };
    const out = run(compose(ring, [counter(1), counter(2)]), Array(4).fill({})).outputs.map((o) => o.out);
    expect(out).toEqual([1, 3, 6, 12, 24]);
  });
});
