import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { compose, CompositionError } from "@/domain/systemgraph/compose";
import { run, type Signals, type System } from "@/domain/systemgraph/system";
import { canonical, identityDiagram, permute, substitute, type Diagram } from "@/domain/systemgraph/wiring";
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

  it("L6 material is conserved through composition", () => {
    fc.assert(
      fc.property(seeds, seeds, (a, b) => {
        const { r, phi, k, psi } = nested(a, b);
        const outerSystems = fill(r, phi);
        const flat = compose(substitute(phi, k, psi), [...outerSystems.slice(0, k), ...fill(r, psi), ...outerSystems.slice(k + 1)]);
        const materialIn = phi.outer.inputs.filter((p) => p.kind === "material").map((p) => p.name);
        const materialOut = phi.outer.outputs.filter((p) => p.kind === "material").map((p) => p.name);
        let x = flat.initial;
        for (const u of randomInputs(r, phi.outer, LENGTH)) {
          const y = flat.readout(x);
          const next = flat.update(x, u);
          const expected = flat.held!(x) + materialIn.reduce((s, p) => s + (u[p] as number), 0) - materialOut.reduce((s, p) => s + (y[p] as number), 0);
          const got = flat.held!(next);
          if (Math.abs(got - expected) > 1e-9 * Math.max(1, Math.abs(expected))) return false;
          x = next;
        }
        return true;
      })
    );
  });
});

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
