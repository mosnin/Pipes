import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { createStepper, simulate, type StepState } from "@/domain/dynamics";
import type { SystemGraph, SystemNode } from "@/domain/dynamics/types";
import { compile } from "@/domain/dynamics/compile";
import { MODEL_TEMPLATES } from "@/domain/dynamics/archetypes";
import { fromDynamics } from "@/domain/systemgraph/from_dynamics";
import { addEquations, composeShared, deriveEquations, renameEquations, renamer, type OpenModel, type Sharing } from "@/domain/systemgraph/shared_stock";
import { run } from "@/domain/systemgraph/system";
import { randomModel, rng, seeds } from "../support/systemgraph-arbitraries";

// Property runs are long on a loaded machine; the work, not the clock, is what is tested.
vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 60 });

/** Two or three random models, sharing the first stock of each. */
function sharedCase(seed: number) {
  const r = rng(seed);
  const models: OpenModel[] = Array.from({ length: r.int(2, 3) }, (_, i) => randomModel(r, `m${i}`));
  const sharing: Sharing[] = [{ id: "backlog", feet: models.map((m, i) => ({ model: i, stock: m.feet[0] })) }];
  // One stock has one starting level, so every foot starts where the first does.
  const start = models[0].graph.nodes.find((n) => n.id === models[0].feet[0]);
  for (const m of models) {
    m.graph.method = models[0].graph.method;
    m.graph.nodes = m.graph.nodes.map((n) => (n.id === m.feet[0] && n.kind === "stock" && start?.kind === "stock" ? { ...n, initial: start.initial } : n));
  }
  return { r, models, sharing };
}

describe("shared stocks (law L7)", () => {
  it("generated models compile", () => {
    fc.assert(fc.property(seeds, (s) => compile(randomModel(rng(s)).graph).compiled !== null));
  });

  it("composing then deriving equals deriving each and adding on the shared stock", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const { models, sharing } = sharedCase(s);
        const { graph, problems } = composeShared(models, sharing);
        if (!graph) throw new Error(problems.map((p) => p.message).join(" "));
        const together = deriveEquations(graph);
        const apart = addEquations(models.map((m, i) => renameEquations(deriveEquations(m.graph)!, renamer(models, sharing, i))));
        expect(together).toEqual(apart);
        return true;
      })
    );
  });

  it("the shared stock's first step is the sum of every model's net flow into it", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const { models, sharing } = sharedCase(s);
        for (const m of models) m.graph.method = "euler";
        const { graph } = composeShared(models, sharing);
        const together = simulate(graph!, { stop: 0.25 });
        const dt = together.dt;
        const delta = together.series.backlog[1] - together.series.backlog[0];
        // Each model alone, from the same start, contributes its own flows at time 0.
        const sum = models.reduce((acc, m) => {
          const alone = simulate(m.graph, { stop: 0.25 });
          const foot = m.feet[0];
          const eq = deriveEquations(m.graph)!.stocks[foot];
          return acc + eq.inflows.reduce((a, f) => a + alone.series[f][0], 0) - eq.outflows.reduce((a, f) => a + alone.series[f][0], 0);
        }, 0);
        return Math.abs(delta - dt * sum) <= 1e-9 * Math.max(1, Math.abs(delta));
      })
    );
  });

  it("refuses sharing a non-foot, mismatched units and a missing model", () => {
    const a = randomModel(rng(1), "a");
    const b = randomModel(rng(2), "b");
    const lone: OpenModel = { ...b, feet: [] };
    expect(composeShared([a, lone], [{ id: "x", feet: [{ model: 0, stock: "s0" }, { model: 1, stock: "s0" }] }]).problems.map((p) => p.code)).toContain("not_a_foot");
    const other: OpenModel = { ...b, graph: { ...b.graph, nodes: b.graph.nodes.map((n) => (n.id === "s0" && n.kind === "stock" ? { ...n, unit: "usd" } : n)) } };
    expect(composeShared([a, other], [{ id: "x", feet: [{ model: 0, stock: "s0" }, { model: 1, stock: "s0" }] }]).problems.map((p) => p.code)).toContain("unit_mismatch");
    expect(composeShared([a], [{ id: "x", feet: [{ model: 0, stock: "s0" }, { model: 3, stock: "s0" }] }]).problems.map((p) => p.code)).toContain("unknown_model");
  });
});

describe("the dynamics adapter", () => {
  const asNode = (graph: SystemGraph, ports: SystemNode["ports"] = []): SystemNode => ({ id: "sys", name: "sys", kind: "system", ports, graph });

  it("round-trips: an S1 model stepped through the adapter gives simulate's trajectory", () => {
    fc.assert(
      fc.property(seeds, (s) => {
        const model = randomModel(rng(s)).graph;
        const direct = simulate(model);
        const { system } = fromDynamics(asNode(model));
        const steps = direct.times.length - 1;
        const states = run(system!, Array(steps).fill({})).states;
        const ids = compile(model).compiled!.stocks;
        ids.forEach((id, j) => expect(states.map((x) => x.stocks[j])).toEqual(direct.series[id]));
        return true;
      })
    );
  });

  it("an info_in port bound to a constant, held fixed, matches simulate with that constant overridden", () => {
    fc.assert(
      fc.property(seeds, fc.integer({ min: 1, max: 20 }), (s, v) => {
        const model = randomModel(rng(s)).graph;
        const value = v / 40;
        const direct = simulate(model, { overrides: { k0: value } });
        const { system } = fromDynamics(asNode(model, [{ id: "rate", kind: "info_in", name: "rate", binds: "k0" }, { id: "level", kind: "info_out", name: "level", binds: "s0" }]));
        const out = run(system!, Array(direct.times.length - 1).fill({ rate: value })).outputs.map((o) => o.level);
        expect(out).toEqual(direct.series.s0);
        return true;
      })
    );
  });

  it("exposes typed ports and refuses what it cannot step, by name", () => {
    const model = randomModel(rng(3)).graph;
    const { system } = fromDynamics(asNode(model, [{ id: "rate", kind: "info_in", name: "rate", binds: "k0" }, { id: "add", kind: "inflow", name: "add", binds: "s0" }, { id: "level", kind: "info_out", name: "level", binds: "s0" }]));
    expect(system!.iface.inputs.map((p) => [p.name, p.kind, p.unit])).toEqual([
      ["rate", "information", { week: -1 }],
      ["add", "material", { tasks: 1, week: -1 }]
    ]);
    expect(system!.iface.outputs[0].unit).toEqual({ tasks: 1 });
    expect(fromDynamics(asNode(model, [{ id: "o", kind: "outflow", name: "o", binds: "k0" }])).problems[0].code).toBe("port_binding");
    expect(fromDynamics(asNode(model, [{ id: "rate", kind: "info_in", name: "rate", binds: "k0" }, { id: "f", kind: "info_out", name: "f", binds: "f0" }])).problems[0].code).toBe("not_moore");
    expect(fromDynamics({ id: "bb", name: "bb", kind: "system", ports: [] }).problems[0].code).toBe("black_box");
  });

  it("a material inflow port adds its rate to the bound stock", () => {
    const model = randomModel(rng(5)).graph;
    const { system } = fromDynamics(asNode(model, [{ id: "add", kind: "inflow", name: "add", binds: "s0" }]), { method: "euler" });
    const still = run(system!, [{ add: 0 }]).states[1].stocks[0];
    const fed = run(system!, [{ add: 4 }]).states[1].stocks[0];
    expect(fed - still).toBeCloseTo(4 * model.time.dt, 12);
  });

  it("a material outflow port drains the bound stock at its rate", () => {
    const model = randomModel(rng(5)).graph;
    const { system } = fromDynamics(asNode(model, [{ id: "drain", kind: "outflow", name: "drain", binds: "s0" }]), { method: "euler" });
    expect(system!.iface.inputs.map((p) => [p.name, p.kind])).toEqual([["drain", "material"]]);
    const still = run(system!, [{ drain: 0 }]).states[1].stocks[0];
    const drained = run(system!, [{ drain: 3 }]).states[1].stocks[0];
    expect(still - drained).toBeCloseTo(3 * model.time.dt, 12);
  });

  it("L6: stocks plus material in transit change only by what crosses the boundary, and stocks alone do not", () => {
    // A delay template with a material delay on the pipe into its first stock, fed and drained through ports.
    const t = MODEL_TEMPLATES.find((m) => m.id === "fixes-that-fail")!;
    const into = t.graph.edges.find((e) => e.kind === "material" && t.graph.nodes.find((n) => n.id === e.to)?.kind === "stock")!;
    const graph: SystemGraph = { ...t.graph, edges: t.graph.edges.map((e) => (e === into ? { ...e, delay: { order: 3 as const, time: 4 } } : e)) };
    const stock = into.to;
    const ports: SystemNode["ports"] = [
      { id: "feed", kind: "inflow", name: "feed", binds: stock },
      { id: "drain", kind: "outflow", name: "drain", binds: stock }
    ];
    const { system } = fromDynamics(asNode(graph, ports), { method: "euler" });
    const { stepper } = createStepper(graph, { method: "euler" });
    const dt = graph.time.dt;
    const stocksOnly = (x: StepState) => stepper!.stocks.reduce((a, _, i) => a + x.stocks[i], 0);
    const r = rng(11);
    let x = system!.initial;
    let stocksOnlyHeld = true;
    for (let k = 0; k < 200; k++) {
      const u = { feed: r.int(0, 8), drain: r.int(0, 4) };
      const crossing = dt * (u.feed - u.drain + stepper!.boundary(stepper!.observe(x, { rates: { [stock]: u.feed - u.drain } })));
      const next = system!.update(x, u);
      const expected = system!.held!(x) + crossing;
      expect(Math.abs(system!.held!(next) - expected)).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(expected)));
      if (Math.abs(stocksOnly(next) - (stocksOnly(x) + crossing)) > 1e-6) stocksOnlyHeld = false;
      x = next;
    }
    // Without the material in transit, the books do not balance while the delay fills and drains.
    expect(stocksOnlyHeld).toBe(false);
  });

  it("steps models with delays exactly as simulate does", () => {
    const base = MODEL_TEMPLATES.filter((t) => compile(t.graph).compiled!.delays.length);
    expect(base.length).toBeGreaterThan(0);
    // The same models with every delay a pipeline, and with the first pipe into a stock delayed too.
    const pipelined = base.map((t) => ({ graph: { ...t.graph, edges: t.graph.edges.map((e) => (e.delay ? { ...e, delay: { order: "pipeline" as const, time: e.delay.time } } : e)) } }));
    const material = base.map((t) => {
      const into = t.graph.edges.find((e) => e.kind === "material" && t.graph.nodes.find((n) => n.id === e.to)?.kind === "stock");
      return { graph: { ...t.graph, edges: t.graph.edges.map((e) => (e === into ? { ...e, delay: { order: 3 as const, time: 2 } } : e)) } };
    });
    const withDelays = [...base, ...pipelined, ...material];
    for (const t of withDelays) expect(compile(t.graph).compiled).not.toBeNull();
    for (const t of withDelays) {
      const direct = simulate(t.graph);
      const { system } = fromDynamics(asNode(t.graph));
      const states = run(system!, Array(direct.times.length - 1).fill({})).states;
      compile(t.graph).compiled!.stocks.forEach((id, j) => expect(states.map((x) => x.stocks[j])).toEqual(direct.series[id]));
    }
  });
});
