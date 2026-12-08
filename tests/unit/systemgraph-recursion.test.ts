import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { emptyGraph, simulate } from "@/domain/dynamics";
import { compile } from "@/domain/dynamics/compile";
import type { GraphEdge, SystemGraph, SystemNode } from "@/domain/dynamics/types";
import { compose } from "@/domain/systemgraph/compose";
import { fromDynamics } from "@/domain/systemgraph/from_dynamics";
import { levelView, ownerIn } from "@/domain/systemgraph/levels";
import { EMPTY_LIBRARY, expand, flatToDiagram, flattenGraph, referenceCycles, toDiagram, validateGraph, wouldCycle, type Library, type SgGraph } from "@/domain/systemgraph/recursion";
import { run, type System } from "@/domain/systemgraph/system";
import { canonical, errorsOf, substitute, validateDiagram, type Diagram } from "@/domain/systemgraph/wiring";
import { lsystem, lsystemRoot, primitives } from "../support/lsystem";
import { randomInterface, randomModel, randomSgGraph, rng, seeds } from "../support/systemgraph-arbitraries";

// Property runs are long on a loaded machine; the work, not the clock, is what is tested.
vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 80 });

const graphs = seeds.map((s) => {
  const r = rng(s);
  return randomSgGraph(r, randomInterface(r), 3);
});

/** Flattening by repeated S2 substitution, the reference the general flatten must agree with. */
function bySubstitution(g: SgGraph): Diagram {
  let d = toDiagram(g);
  for (let k = g.nodes.length - 1; k >= 0; k--) {
    const n = g.nodes[k];
    if ("expansion" in n) d = substitute(d, k, bySubstitution(n.expansion));
  }
  return d;
}

describe("recursion (spec section 4)", () => {
  it("generated graphs are legal at every level", () => {
    fc.assert(fc.property(graphs, (g) => validateGraph(g).length === 0));
  });

  it("flattening agrees with repeated S2 substitution, so law L4 carries over", () => {
    fc.assert(fc.property(graphs, (g) => canonical(flatToDiagram(flattenGraph(g))) === canonical(bySubstitution(g))));
  });

  it("R2: flattening after expanding any node equals flattening", () => {
    fc.assert(
      fc.property(graphs, (g) => {
        const whole = canonical(flattenGraph(g));
        return g.nodes.filter((n) => "expansion" in n).every((n) => canonical(flattenGraph(expand(g, n.id))) === whole);
      })
    );
  });

  it("R3: every level view partitions the primitives, and is itself a legal diagram", () => {
    fc.assert(
      fc.property(graphs, (g) => {
        const full = flattenGraph(g);
        const deepest = Math.max(...full.boxes.map((b) => b.depth));
        for (let k = 1; k <= deepest; k++) {
          const view = levelView(g, EMPTY_LIBRARY, k);
          if (!full.boxes.every((b) => ownerIn(view, b.path).length === 1)) return false;
          if (view.boxes.some((b) => b.depth > k)) return false;
          if (errorsOf(validateDiagram(flatToDiagram(view))).length) return false;
        }
        return canonical(levelView(g, EMPTY_LIBRARY, deepest)) === canonical(full);
      })
    );
  });

  it("R1: a reference that would let a system contain itself is refused, and nothing else is", () => {
    const empty = { inputs: [], outputs: [] };
    const holder = (refs: string[]): SgGraph => ({ outer: empty, nodes: refs.map((ref, i) => ({ id: `r${i}`, name: ref, iface: empty, ref })), inputs: {}, outputs: {} });
    fc.assert(
      fc.property(seeds, (s) => {
        const r = rng(s);
        const n = r.int(2, 7);
        const refs: string[][] = Array.from({ length: n }, () => []);
        // A random DAG: system i may refer only to later systems.
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (r.chance(0.35)) refs[i].push(`s${j}`);
        const lib = (rs: string[][]): Library => ({ systems: Object.fromEntries(rs.map((x, i) => [`s${i}`, holder(x)])), templates: {} });
        const before = lib(refs);
        if (referenceCycles(before).length) return false;
        const from = r.int(0, n - 1);
        const to = r.int(0, n - 1);
        // Brute force: does `to` reach `from` along the references?
        const reach = (a: number, b: number, seen = new Set<number>()): boolean => a === b || (!seen.has(a) && (seen.add(a), refs[a].some((x) => reach(Number(x.slice(1)), b, seen))));
        const cycles = reach(to, from);
        if (wouldCycle(before, `s${from}`, `s${to}`) !== cycles) return false;
        const after = lib(refs.map((x, i) => (i === from ? [...x, `s${to}`] : x)));
        return (referenceCycles(after).length > 0) === cycles && validateGraph(holder([]), after).some((p) => p.code === "R1") === cycles;
      })
    );
  });

  it("names the node, not a box number, when a wire is illegal, and refuses a missing reference or a misfit expansion", () => {
    const num = { name: "x", kind: "information" as const, unit: {}, schema: { type: "number" as const } };
    const flag = { name: "x", kind: "control" as const, unit: {}, schema: { type: "boolean" as const } };
    const g: SgGraph = {
      outer: { inputs: [flag], outputs: [] },
      nodes: [
        { id: "planner", name: "Planner", iface: { inputs: [num], outputs: [] }, behaviour: { kind: "opaque" } },
        { id: "worker", name: "Worker", iface: { inputs: [], outputs: [] }, ref: "nowhere" },
        { id: "shell", name: "Shell", iface: { inputs: [], outputs: [num] }, expansion: { outer: { inputs: [], outputs: [] }, nodes: [], inputs: {}, outputs: {} } }
      ],
      inputs: { planner: { x: { outer: "x" } } },
      outputs: {}
    };
    const problems = validateGraph(g);
    expect(problems.find((p) => p.code === "P1")?.message).toMatch(/node planner input x/);
    expect(problems.map((p) => p.code)).toEqual(expect.arrayContaining(["missing_reference", "expansion_interface"]));
    expect(validateGraph({ ...g, nodes: [{ ...g.nodes[0], id: "Bad.Id" }], inputs: {} }).map((p) => p.code)).toContain("node_id");
  });
});

describe("templates", () => {
  it("an instance unrolls to the count its recursion predicts, and depth zero is the base", () => {
    for (const [branches, joins, depth] of [[2, 1, 0], [2, 1, 5], [3, 0, 4], [1, 2, 7]] as const) {
      const flat = flattenGraph(lsystemRoot(depth), lsystem(branches, joins));
      expect(flat.boxes.length).toBe(primitives(branches, joins, depth));
      expect(errorsOf(validateDiagram(flatToDiagram(flat)))).toEqual([]);
    }
  });

  it("refuses a template that uses itself without lowering its depth", () => {
    const lib = lsystem(2, 1);
    const body = lib.templates.branch.body;
    const bad: Library = { systems: {}, templates: { branch: { ...lib.templates.branch, body: { ...body, nodes: body.nodes.map((n) => ("instance" in n ? { ...n, instance: { template: "branch", minus: 0 } } : n)) } } } };
    expect(validateGraph(lsystemRoot(3), bad).map((p) => p.code)).toContain("template_depth");
    expect(validateGraph(lsystemRoot(3), lib)).toEqual([]);
  });

  it("R4: depth 12 with over 10,000 primitives flattens in under one second", () => {
    const lib = lsystem(2, 2);
    expect(primitives(2, 2, 12)).toBeGreaterThan(10_000);
    let best = Number.POSITIVE_INFINITY;
    let count = 0;
    for (let i = 0; i < 3; i++) {
      const started = performance.now();
      count = flattenGraph(lsystemRoot(12), lib).boxes.length;
      best = Math.min(best, performance.now() - started);
    }
    expect(count).toBe(primitives(2, 2, 12));
    expect(best).toBeLessThan(1000);
  });
});

describe("agreement with the dynamics layer's flatten", () => {
  /** A dynamics model whose top level is only subsystems wired port to port, in a ring. */
  function ring(seed: number) {
    const r = rng(seed);
    const n = r.int(2, 3);
    const nodes: SystemNode[] = Array.from({ length: n }, (_, i) => {
      const m = randomModel(r).graph;
      m.method = "euler";
      m.nodes.push({ id: "g", name: "g", kind: "constant", unit: "tasks", value: 1 }, { id: "rr", name: "rr", kind: "constant", unit: "1/week", value: r.int(1, 10) / 40 });
      m.nodes.push({ id: "fin", name: "fin", kind: "flow", unit: "tasks/week", equation: "rr * g" });
      m.edges.push({ id: "fin_in", kind: "material", from: "src", to: "fin" }, { id: "fin_out", kind: "material", from: "fin", to: "s0" }, { id: "fin_g", kind: "information", from: "g", to: "fin", polarity: "+" }, { id: "fin_r", kind: "information", from: "rr", to: "fin", polarity: "+" });
      return { id: `sub${i}`, name: `sub${i}`, kind: "system", ports: [{ id: "gin", kind: "info_in", name: "gin", binds: "g" }, { id: "out", kind: "info_out", name: "out", binds: "s0" }], graph: m };
    });
    const edges: GraphEdge[] = nodes.map((_, i) => ({ id: `w${i}`, kind: "information", from: `sub${(i + 1) % n}`, fromPort: "out", to: `sub${i}`, toPort: "gin", polarity: "+" }));
    const outer: SystemGraph = { ...emptyGraph(), method: "euler", time: { start: 0, stop: 10, dt: 0.25, unit: "week" }, nodes, edges };
    return { outer, nodes };
  }

  it("a model of wired subsystems runs the same flattened by the dynamics layer and composed as a system graph", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const { outer, nodes } = ring(s);
        const direct = simulate(outer);
        if (!direct.ok) throw new Error(direct.problems.map((p) => p.message).join(" "));
        const systems = nodes.map((node) => fromDynamics(node, { method: "euler" }).system!);
        const g: SgGraph = {
          outer: { inputs: [], outputs: [] },
          nodes: nodes.map((node, i) => ({ id: node.id, name: node.name, iface: systems[i].iface, behaviour: { kind: "dynamics", model: node } })),
          inputs: Object.fromEntries(outer.edges.map((e) => [e.to, { gin: { node: e.from, port: "out" } }])),
          outputs: {}
        };
        expect(validateGraph(g)).toEqual([]);
        const flat = flattenGraph(g);
        const byPath = new Map(nodes.map((node, i) => [node.id, systems[i] as System]));
        const composite = compose(flatToDiagram(flat), flat.boxes.map((b) => byPath.get(b.path)!));
        const states = run(composite, Array(direct.times.length - 1).fill({})).states as unknown as Array<Array<{ stocks: number[] }>>;
        flat.boxes.forEach((b, k) => {
          const ids = compile(nodes.find((x) => x.id === b.path)!.graph!).compiled!.stocks;
          ids.forEach((id, j) => {
            const expected = direct.series[`${b.path}.${id}`];
            states.forEach((x, t) => expect(Math.abs(x[k].stocks[j] - expected[t])).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected[t]))));
          });
        });
        return true;
      }),
      { numRuns: 30 }
    );
  });
});
