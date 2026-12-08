import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { accepts, checkWire, dimensions, sameDimensions, type Interface, type PortType } from "@/domain/systemgraph/ports";
import { errorsOf, identityDiagram, substitute, validateDiagram, type Diagram } from "@/domain/systemgraph/wiring";
import { MATERIAL, diagrams, randomDiagram, rng, seeds } from "../support/systemgraph-arbitraries";

// Property runs are long on a loaded machine; the work, not the clock, is what is tested.
vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 100 });

const num = (name: string, unit = {}): PortType => ({ name, kind: "information", unit, schema: { type: "number" } });
const mat = (name: string): PortType => ({ name, ...MATERIAL });

describe("port types", () => {
  it("reads units as dimension vectors", () => {
    expect(dimensions("tasks/week")).toEqual({ tasks: 1, week: -1 });
    expect(dimensions("dimensionless")).toEqual({});
    expect(sameDimensions({ tasks: 1, week: -1 }, dimensions("tasks / week")!)).toBe(true);
    expect(sameDimensions({ tasks: 1 }, { tasks: 1, week: 0 })).toBe(true);
  });

  it("accepts labels by subset and records by width", () => {
    expect(accepts({ type: "label", values: ["a", "b", "c"] }, { type: "label", values: ["a", "b"] })).toBe(true);
    expect(accepts({ type: "label", values: ["a"] }, { type: "label", values: ["a", "b"] })).toBe(false);
    expect(accepts({ type: "record", fields: { n: { type: "number" } } }, { type: "record", fields: { n: { type: "number" }, m: { type: "boolean" } } })).toBe(true);
    expect(accepts({ type: "record", fields: { n: { type: "number" } } }, { type: "record", fields: { m: { type: "number" } } })).toBe(false);
    expect(accepts({ type: "event", eventType: "run.finished" }, { type: "event", eventType: "run.started" })).toBe(false);
  });

  it("rule P1 refuses a wire whose kind, unit or schema differ", () => {
    expect(checkWire(num("a"), num("b"))).toBeNull();
    expect(checkWire(num("a"), { ...num("b"), kind: "control" })).toMatch(/carries information/);
    expect(checkWire(num("a", { tasks: 1 }), num("b", { usd: 1 }))).toMatch(/is in tasks/);
    expect(checkWire(num("a"), { name: "b", kind: "information", unit: {}, schema: { type: "boolean" } })).toMatch(/does not accept/);
  });
});

describe("diagram checks", () => {
  const box: Interface = { inputs: [num("in")], outputs: [num("out")] };

  it("names rule P1 when an inner input is wired to the wrong unit", () => {
    const d: Diagram = {
      outer: { inputs: [num("x", { usd: 1 })], outputs: [] },
      boxes: [box],
      inputs: [{ in: { outer: "x" } }],
      outputs: {}
    };
    const problems = errorsOf(validateDiagram(d));
    expect(problems.map((p) => p.code)).toEqual(["P1"]);
    expect(problems[0].message).toMatch(/^Rule P1:/);
  });

  it("names rule P2 when one material output feeds two inputs", () => {
    const pipe: Interface = { inputs: [mat("in")], outputs: [mat("out")] };
    const d: Diagram = {
      outer: { inputs: [], outputs: [] },
      boxes: [pipe, pipe, pipe],
      inputs: [{ in: { box: 2, port: "out" } }, { in: { box: 0, port: "out" } }, { in: { box: 0, port: "out" } }],
      outputs: {}
    };
    const codes = validateDiagram(d).map((p) => `${p.severity}:${p.code}`);
    expect(codes).toContain("error:P2");
    expect(codes).toContain("warning:material_unconsumed");
  });

  it("names rule P3 when a box output feeds a drain, and allows only an outer drain there", () => {
    const drain = (name: string): PortType => ({ ...mat(name), drain: true });
    const tank: Interface = { inputs: [mat("in"), drain("out")], outputs: [] };
    const source: Interface = { inputs: [], outputs: [mat("o")] };
    const fedByBox: Diagram = {
      outer: { inputs: [mat("x")], outputs: [] },
      boxes: [tank, source],
      inputs: [{ in: { outer: "x" }, out: { box: 1, port: "o" } }, {}],
      outputs: {}
    };
    const p3 = errorsOf(validateDiagram(fedByBox)).filter((p) => p.code === "P3");
    expect(p3).toHaveLength(1);
    expect(p3[0].message).toMatch(/^Rule P3: box 1 output o cannot feed box 0 input out\./);

    const fedByOuterDrain: Diagram = { outer: { inputs: [mat("x"), drain("y")], outputs: [] }, boxes: [tank], inputs: [{ in: { outer: "x" }, out: { outer: "y" } }], outputs: {} };
    expect(errorsOf(validateDiagram(fedByOuterDrain))).toEqual([]);

    const fedByPlainOuter: Diagram = { ...fedByOuterDrain, outer: { inputs: [mat("x"), mat("y")], outputs: [] } };
    expect(errorsOf(validateDiagram(fedByPlainOuter)).map((p) => p.code)).toEqual(["P3"]);

    const drainIntoPlain: Diagram = { outer: { inputs: [drain("y")], outputs: [] }, boxes: [{ inputs: [mat("in")], outputs: [] }], inputs: [{ in: { outer: "y" } }], outputs: {} };
    expect(errorsOf(validateDiagram(drainIntoPlain)).map((p) => p.code)).toEqual(["P3"]);

    const drainOutput: Diagram = { outer: { inputs: [], outputs: [] }, boxes: [{ inputs: [], outputs: [drain("o")] }], inputs: [{}], outputs: {} };
    expect(errorsOf(validateDiagram(drainOutput)).map((p) => p.code)).toEqual(["P3"]);
  });

  it("lets information fan out", () => {
    const d: Diagram = { outer: { inputs: [num("x")], outputs: [] }, boxes: [box, box], inputs: [{ in: { outer: "x" } }, { in: { outer: "x" } }], outputs: {} };
    expect(errorsOf(validateDiagram(d))).toEqual([]);
  });

  it("refuses a missing source, an unknown port and a missing outer output", () => {
    const d: Diagram = { outer: { inputs: [], outputs: [num("y")] }, boxes: [box], inputs: [{ nope: { box: 0, port: "out" } }], outputs: {} };
    expect(errorsOf(validateDiagram(d)).map((p) => p.code).sort()).toEqual(["missing_output", "missing_source", "unknown_port"]);
  });

  it("refuses two ports with one name", () => {
    const d = identityDiagram({ inputs: [num("a"), num("a")], outputs: [] });
    expect(errorsOf(validateDiagram(d)).map((p) => p.code)).toContain("duplicate_port");
  });

  it("generated diagrams are legal and leak no material", () => {
    fc.assert(fc.property(diagrams(4), (d) => validateDiagram(d).length === 0));
  });

  it("every composed diagram contains only legal wires (L5)", () => {
    fc.assert(
      fc.property(seeds, seeds, (a, b) => {
        const r = rng(a);
        const outer = randomDiagram(r, { inputs: [num("x"), mat("m")], outputs: [mat("w")] });
        const k = r.int(0, outer.boxes.length - 1);
        const inner = randomDiagram(rng(b), outer.boxes[k]);
        return validateDiagram(substitute(outer, k, inner)).length === 0;
      })
    );
  });
});
