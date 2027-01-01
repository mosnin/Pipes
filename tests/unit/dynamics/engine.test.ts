import fc from "fast-check";
import {createStepper,simulationSeries,type StepInputs} from "@/domain/dynamics/simulate";
import { describe, expect, it } from "vitest";
import {
  classifyBehaviour,
  compile,
  elementaryCycles,
  emptyGraph,
  findLoops,
  flatten,
  loopPolarity,
  normalizeGraph,
  runModel,
  simulate,
  tableLookup,
  type GraphEdge,
  type GraphNode,
  type SystemGraph
} from "@/domain/dynamics";
import { evaluate, parse, references } from "@/domain/dynamics/expr";
import { formatUnit, parseUnit } from "@/domain/dynamics/units";

const SEED = 20261208;
fc.configureGlobal({ seed: SEED, numRuns: 60 });

function model(nodes: GraphNode[], edges: Array<Omit<GraphEdge, "id"> & { id?: string }>, time: Partial<SystemGraph["time"]> = {}, method: SystemGraph["method"] = "rk4"): SystemGraph {
  const g = emptyGraph();
  return { ...g, method, time: { ...g.time, start: 0, stop: 20, dt: 0.125, unit: "week", ...time }, nodes, edges: edges.map((e, i) => ({ id: e.id ?? `e${i}`, ...e })) };
}
const stock = (id: string, initial: number | string, unit?: string): GraphNode => ({ id, name: id, kind: "stock", initial: String(initial), ...(unit ? { unit } : {}) });
const flow = (id: string, equation: string, unit?: string): GraphNode => ({ id, name: id, kind: "flow", equation, ...(unit ? { unit } : {}) });
const aux = (id: string, equation: string, unit?: string): GraphNode => ({ id, name: id, kind: "auxiliary", equation, ...(unit ? { unit } : {}) });
const konst = (id: string, value: number, unit?: string): GraphNode => ({ id, name: id, kind: "constant", value, ...(unit ? { unit } : {}) });
const cloud = (id: string): GraphNode => ({ id, name: id, kind: "cloud" });
const mat = (from: string, to: string, extra: Partial<GraphEdge> = {}) => ({ kind: "material" as const, from, to, ...extra });
const info = (from: string, to: string, polarity?: "+" | "-", extra: Partial<GraphEdge> = {}) => ({ kind: "information" as const, from, to, ...(polarity ? { polarity } : {}), ...extra });
const codes = (g: SystemGraph) => compile(g).problems.filter((p) => p.severity === "error").map((p) => p.code);

/** A stock that drains at stock / tau into a sink: x(t) = x0 * exp(-t / tau). */
describe("isolated simulation trials",()=>{
  for(const method of ["euler","rk4"] as const) for(const order of [1,3,"pipeline"] as const)
    it("matches independent public steps, sampled rates and transfers with "+method+" / "+order,()=>{
      const graph=model([
        cloud("outside"),konst("drive",2),aux("seen","drive"),flow("feed","seen + random(0, 1)"),
        stock("x",1),flow("move","x * 0.15"),stock("y",0)
      ],[
        info("drive","seen","+",{delay:{time:.5,order}}),info("seen","feed","+"),
        mat("outside","feed"),mat("feed","x"),info("x","move","+"),
        mat("x","move"),mat("move","y",{delay:{time:.5,order}})
      ],{stop:3,dt:.125},method);
      const sample=(_:number,i:number):StepInputs=>({
        ...(i%3===0?{values:{drive:5+i}}:{}),...(i%5===1?{rates:{x:-.1}}:{})
      });
      const session=simulationSeries(graph);
      for(const seed of [71,88,71]) {
        const opts={seed,sample,traceTransfers:true,account:true};
        const result=session(opts);
        expect(result.ok).toBe(true);
        const s=createStepper(graph,opts).stepper!;
        let state=s.initial;
        const first=s.step(state,sample(0,0));
        const frozen=structuredClone(first);
        for(const [i,t] of result.times.entries()){
          const inputs=sample(t,i);
          const step=s.step(state,inputs);
          const out=step.outputs;
          for(const [name,value] of Object.entries(out.values)) expect(result.series[name][i]).toBe(value);
          for(const [name,value] of Object.entries(out.delayed)) expect(result.delayed[name][i]).toBe(value);
          expect(result.boundary[i]).toBe(s.boundary(out));
          expect(result.transit[i]).toBe(s.held(state));
          if(i+1<result.times.length) for(const [name,n] of Object.entries(out.transfers!))
            expect(result.material!.movement[name][i]).toBe(n);
          state=step.next;
        }
        expect(first).toEqual(frozen);
      }
    });

  it("pins nested graph data while single runs continue to honor edits and failed trials stay separate",()=>{
    const graph=model([konst("amount",2),stock("x","amount"),flow("feed","1 / amount"),cloud("inlet")],
      [info("amount","feed","-"),mat("inlet","feed"),mat("feed","x")],{stop:2});
    const session=simulationSeries(graph),before=simulate(graph);
    expect(before.ok).toBe(true);
    const changed=structuredClone(graph);
    graph.time.stop=4;
    graph.nodes[0]=konst("amount",6);
    const first=session();
    expect(first).toEqual(before);
    first.series.x[0]=123456;
    expect(simulate(graph).series.x[0]).toBe(6);
    expect(session({overrides:{amount:0}}).status).toBe("diverged");
    const trial={impulse:{step:1,changes:{x:4}},dt:.0625,traceTransfers:true};
    expect(session(trial)).toEqual(simulate(changed,trial));
    expect(session()).toEqual(before);
  });

  it("cannot mutate a later refusal through earlier diagnostics",()=>{
    const graph=model([aux("x","missing")],[]);
    const session=simulationSeries(graph),issue=session();
    expect(issue.status).toBe("refused");
    issue.problems[0].message="edited";
    issue.problems.length=0;
    expect(session()).toEqual(simulate(graph));
  });
});

function decay(x0: number, tau: number, method: SystemGraph["method"], dt: number) {
  return model([stock("x", x0), konst("tau", tau), flow("out", "x / tau"), cloud("sink")], [mat("x", "out"), mat("out", "sink"), info("x", "out", "+"), info("tau", "out", "-")], { stop: 10, dt }, method);
}

describe("equations", () => {
  it("parses and evaluates the closed language", () => {
    const env = { get: (n: string) => ({ a: 2, b: 3 })[n] ?? Number.NaN, time: 5, dt: 1, draw: () => 0.5 };
    expect(evaluate(parse("a + b * 2 ^ 2"), env)).toBe(14);
    expect(evaluate(parse("-a ^ 2"), env)).toBe(-4);
    expect(evaluate(parse("if(a > b, 1, min(a, b, 7))"), env)).toBe(2);
    expect(evaluate(parse("step(10, 5) + ramp(2, 3)"), env)).toBe(14);
    expect(evaluate(parse("safediv(a, 0, 9)"), env)).toBe(9);
    expect(evaluate(parse("random(0, 10)"), env)).toBe(5);
    expect([...references(parse("a * time + b / dt"))].sort()).toEqual(["a", "b"]);
  });

  it("refuses anything outside the language", () => {
    for (const bad of ["", "a +", "eval(a)", "a.b(c)", "a; b", "'x'", "a[0]", "(a", "max(a)"]) expect(() => parse(bad), bad).toThrow();
  });

  it("reads units", () => {
    expect(formatUnit(parseUnit("people/week")!)).toBe("people/week");
    expect(formatUnit(parseUnit("issues/week/harms")!)).toBe("issues/harms/week");
    expect(parseUnit("dimensionless")!.size).toBe(0);
    expect(parseUnit("1/week")!.get("week")).toBe(-1);
    expect(parseUnit("people $")).toBeNull();
  });

  it("interpolates table functions and holds the ends", () => {
    const t: Array<[number, number]> = [[0, 0], [1, 10], [2, 0]];
    expect(tableLookup(t, -5)).toBe(0);
    expect(tableLookup(t, 0.5)).toBe(5);
    expect(tableLookup(t, 1.5)).toBe(5);
    expect(tableLookup(t, 9)).toBe(0);
  });
});

describe("shape", () => {
  it("refuses a malformed graph and names every problem", () => {
    const r = normalizeGraph({ nodes: [{ id: "A", kind: "stock" }, { id: "x", kind: "valve" }, { id: "y", kind: "constant", value: "3" }], edges: [{ id: "e", kind: "material", from: "x", to: "nowhere" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problems.length).toBeGreaterThanOrEqual(4);
  });

  it("accepts a well formed graph", () => {
    const r = normalizeGraph({ nodes: [{ id: "x", kind: "stock", initial: 1, unit: "people" }, { id: "c", kind: "cloud" }], edges: [] });
    expect(r.ok).toBe(true);
  });
});

describe("validation refuses what cannot be system dynamics", () => {
  it("a flow must run between stocks or clouds", () => {
    expect(codes(model([stock("x", 1), flow("f", "1")], [mat("f", "x")]))).toContain("flow_unconnected");
    expect(codes(model([cloud("a"), cloud("b"), flow("f", "1")], [mat("a", "f"), mat("f", "b")]))).toContain("flow_between_clouds");
    expect(codes(model([stock("x", 1), aux("a", "1"), flow("f", "1"), cloud("c")], [mat("x", "a"), mat("c", "f"), mat("f", "x")]))).toContain("material_endpoint");
  });

  it("a material link must not cross units", () => {
    const g = model([stock("a", 1, "people"), stock("b", 1, "dollars"), flow("f", "1", "people/week")], [mat("a", "f"), mat("f", "b")]);
    expect(codes(g)).toContain("material_unit_mismatch");
  });

  it("units must balance", () => {
    const flowUnit = model([stock("x", 1, "people"), flow("f", "x", "people/week"), cloud("c")], [mat("c", "f"), mat("f", "x"), info("x", "f", "+")]);
    expect(codes(flowUnit)).toContain("unit_mismatch");
    const wrongFlow = model([stock("x", 1, "people"), konst("k", 1, "1/week"), flow("f", "x * k", "people"), cloud("c")], [mat("c", "f"), mat("f", "x"), info("x", "f", "+"), info("k", "f", "+")]);
    expect(codes(wrongFlow)).toContain("flow_unit");
    const plus = model([stock("x", 1, "people"), konst("k", 1, "dollars"), aux("a", "x + k", "people")], [info("x", "a", "+"), info("k", "a", "+")]);
    expect(codes(plus)).toContain("unit_mismatch");
    const fine = model([stock("x", 1, "people"), konst("k", 1, "1/week"), flow("f", "x * k", "people/week"), cloud("c")], [mat("c", "f"), mat("f", "x"), info("x", "f", "+"), info("k", "f", "+")]);
    expect(codes(fine)).toEqual([]);
  });

  it("no algebraic loop without a stock, and a delay breaks one", () => {
    const loop = model([aux("a", "b + 1"), aux("b", "a * 0.5")], [info("a", "b", "+"), info("b", "a", "+")]);
    expect(codes(loop)).toContain("algebraic_loop");
    const broken = model([aux("a", "b + 1"), aux("b", "a * 0.5")], [info("a", "b", "+", { delay: { order: 1, time: 2 } }), info("b", "a", "+")]);
    expect(codes(broken)).not.toContain("algebraic_loop");
  });

  it("an equation reads only what is linked into it, and an agent sees only its links", () => {
    expect(codes(model([konst("k", 1), aux("a", "k * 2")], []))).toContain("unlinked_reference");
    const agent: GraphNode = { id: "ag", name: "Agent", kind: "agent", rule: "k + j" };
    expect(codes(model([konst("k", 1), konst("j", 1), agent, aux("a", "ag")], [info("k", "ag", "+"), info("ag", "a", "+")]))).toContain("agent_unseen_input");
    expect(codes(model([konst("k", 1), { ...agent, rule: "k" }], [info("k", "ag", "+")]))).toContain("agent_sets_nothing");
  });

  it("only flows change a stock", () => {
    expect(codes(model([stock("x", 1), konst("k", 1)], [info("k", "x", "+")]))).toContain("stock_information_input");
  });
});

describe("loops", () => {
  it("labels a loop R or B from its link polarities", () => {
    const g = model(
      [stock("pop", 10), flow("births", "pop * 0.1"), flow("deaths", "pop / 20"), cloud("s"), cloud("t")],
      [mat("s", "births"), mat("births", "pop"), mat("pop", "deaths"), mat("deaths", "t"), info("pop", "births", "+"), info("pop", "deaths", "+")]
    );
    const { loops } = findLoops(g);
    expect(loops.map((l) => `${l.label}:${[...l.nodes].sort().join(",")}`).sort()).toEqual(["B1:deaths,pop", "R1:births,pop"]);
  });

  it("polarity is the parity of the negative links (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<"+" | "-">("+", "-"), { minLength: 2, maxLength: 9 }), (signs) => {
        const n = signs.length;
        const nodes = signs.map((_, i) => aux(`v${i}`, `v${(i + n - 1) % n}`));
        const edges = signs.map((s, i) => info(`v${i}`, `v${(i + 1) % n}`, s));
        const { loops } = findLoops(model(nodes, edges));
        expect(loops).toHaveLength(1);
        const negatives = signs.filter((s) => s === "-").length;
        expect(loops[0].polarity).toBe(negatives % 2 === 1 ? "B" : "R");
        expect(loopPolarity(signs)).toBe(loops[0].polarity);
      })
    );
  });

  it("Johnson's algorithm finds every elementary cycle of a complete graph", () => {
    // K4 with every directed edge has 4*3/2 two-cycles + 8 three-cycles + 6 four-cycles = 20.
    const nodes = ["a", "b", "c", "d"];
    const { cycles } = elementaryCycles(nodes, (v) => nodes.filter((w) => w !== v));
    expect(cycles).toHaveLength(20);
    expect(new Set(cycles.map((c) => c.join(">"))).size).toBe(20);
  });

  it("caps the number of loops it returns", () => {
    const nodes = Array.from({ length: 9 }, (_, i) => `n${i}`);
    const { cycles, truncated } = elementaryCycles(nodes, (v) => nodes.filter((w) => w !== v), 50);
    expect(cycles).toHaveLength(50);
    expect(truncated).toBe(true);
  });
});

describe("simulation", () => {
  it("is deterministic, including random(), for a seed", () => {
    const g = model([stock("x", 0), flow("f", "random(0, 1)"), cloud("c")], [mat("c", "f"), mat("f", "x")]);
    const a = simulate(g);
    const b = simulate(g);
    expect(a.series.x).toEqual(b.series.x);
    expect(simulate(g, { seed: 1 }).series.x).not.toEqual(a.series.x);
  });

  it("RK4 matches exponential decay closely", () => {
    const r = simulate(decay(100, 2, "rk4", 0.25));
    const last = r.series.x[r.series.x.length - 1];
    expect(last).toBeCloseTo(100 * Math.exp(-5), 4);
  });

  it("Euler converges toward RK4 as DT shrinks (property)", () => {
    fc.assert(
      fc.property(fc.double({ min: 1, max: 1000, noNaN: true }), fc.double({ min: 1, max: 10, noNaN: true }), (x0, tau) => {
        const truth = simulate(decay(x0, tau, "rk4", 0.0625)).series.x.at(-1)!;
        const errors = [0.5, 0.25, 0.125].map((dt) => Math.abs(simulate(decay(x0, tau, "euler", dt)).series.x.at(-1)! - truth));
        expect(errors[1]).toBeLessThan(errors[0]);
        expect(errors[2]).toBeLessThan(errors[1]);
      }),
      { numRuns: 25 }
    );
  });

  it("conserves material: the change in stocks equals the integrated boundary flows (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.double({ min: 0, max: 100, noNaN: true }), { minLength: 2, maxLength: 5 }),
        fc.array(fc.double({ min: 0.05, max: 0.9, noNaN: true }), { minLength: 5, maxLength: 5 }),
        fc.double({ min: 0, max: 20, noNaN: true }),
        fc.constantFrom<1 | 3 | "pipeline" | null>(1, 3, "pipeline", null),
        (initials, rates, inflow, delayOrder) => {
          // A chain: cloud -> s0 -> s1 -> ... -> sink, each link a flow, one link delayed.
          const n = initials.length;
          const nodes: GraphNode[] = [cloud("src"), cloud("snk"), flow("fin", String(inflow))];
          const edges: Parameters<typeof model>[1] = [mat("src", "fin"), mat("fin", "s0")];
          initials.forEach((v, i) => nodes.push(stock(`s${i}`, v)));
          for (let i = 0; i < n; i++) {
            nodes.push(flow(`f${i}`, `s${i} * ${rates[i]}`));
            edges.push(mat(`s${i}`, `f${i}`), info(`s${i}`, `f${i}`, "+"));
            const delay = i === 0 && delayOrder ? { delay: { order: delayOrder, time: 2 } } : {};
            edges.push(mat(`f${i}`, i === n - 1 ? "snk" : `s${i + 1}`, delay));
          }
          const g = model(nodes, edges, { stop: 10, dt: 0.25 }, "euler");
          const r = simulate(g);
          expect(r.ok).toBe(true);
          const total = (k: number) => initials.reduce((acc, _, i) => acc + r.series[`s${i}`][k], 0) + r.transit[k];
          let integrated = 0;
          for (let k = 0; k < r.times.length - 1; k++) integrated += r.boundary[k] * r.dt;
          const last = r.times.length - 1;
          expect(total(last) - total(0)).toBeCloseTo(integrated, 6);
        }
      ),
      { numRuns: 40 }
    );
  });

  it("a first-order information delay closes about 63% of a step in one time constant", () => {
    const g = model(
      [konst("k", 1), aux("input", "step(10, 1)"), aux("seen", "input")],
      [info("input", "seen", "+", { delay: { order: 1, time: 4 } })],
      { stop: 12, dt: 0.0625 }
    );
    const r = simulate(g);
    const at = (t: number) => r.series.seen[r.times.findIndex((x) => Math.abs(x - t) < 1e-9)];
    expect(at(5)).toBeCloseTo(10 * (1 - Math.exp(-1)), 1);
  });

  it("a third-order delay starts slower than a first-order one, and a pipeline shifts exactly", () => {
    const run = (order: 1 | 3 | "pipeline") => {
      const g = model([aux("input", "step(10, 1)"), aux("seen", "input")], [info("input", "seen", "+", { delay: { order, time: 4 } })], { stop: 12, dt: 0.0625 });
      const r = simulate(g);
      return (t: number) => r.series.seen[r.times.findIndex((x) => Math.abs(x - t) < 1e-9)];
    };
    const first = run(1);
    const third = run(3);
    const pipe = run("pipeline");
    expect(third(2)).toBeLessThan(first(2));
    expect(pipe(4.875)).toBeCloseTo(0, 6);
    expect(pipe(5.125)).toBeCloseTo(10, 6);
  });

  it("refuses to run a model with errors", () => {
    const r = simulate(model([stock("x", 1), flow("f", "1")], [mat("f", "x")]));
    expect(r.ok).toBe(false);
    expect(r.status).toBe("refused");
  });
});

describe("behaviour modes", () => {
  const range = (n: number, f: (t: number) => number) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
  it("names the classic shapes", () => {
    expect(classifyBehaviour(range(100, () => 3))).toBe("equilibrium");
    expect(classifyBehaviour(range(301, (t) => 2 + t * 360))).toBe("linear_growth");
    expect(classifyBehaviour(range(301, (t) => 2 - t * 360))).toBe("linear_decline");
    expect(classifyBehaviour(range(100, (t) => Math.exp(4 * t)))).toBe("growth");
    expect(classifyBehaviour(range(100, (t) => 10 - 8 * Math.exp(-5 * t)))).toBe("goal_seeking");
    expect(classifyBehaviour(range(100, (t) => 1 / (1 + Math.exp(-12 * (t - 0.5)))))).toBe("s_shaped");
    expect(classifyBehaviour(range(200, (t) => Math.sin(t * 30)))).toBe("oscillation");
    expect(classifyBehaviour(range(100, (t) => Math.exp(-((t - 0.4) ** 2) * 30)))).toBe("overshoot_and_collapse");
    expect(classifyBehaviour(range(200, (t) => 10 * (1 - Math.exp(-4 * t) * Math.cos(25 * t))))).toBe("overshoot_and_oscillation");
  });
});

describe("composition", () => {
  const inner = model(
    [stock("tank", 5, "litres"), flow("drain", "tank / tau", "litres/week"), konst("tau", 4, "week"), cloud("out")],
    [mat("tank", "drain"), mat("drain", "out"), info("tank", "drain", "+"), info("tau", "drain", "-")],
    {},
    "rk4"
  );
  const outer = (withGraph: boolean) =>
    model(
      [
        cloud("src"),
        flow("fill", "2", "litres/week"),
        { id: "plant", name: "Plant", kind: "system", ports: [{ id: "intake", kind: "inflow", name: "Intake", binds: "tank" }, { id: "level", kind: "info_out", name: "Level", binds: "tank" }], ...(withGraph ? { graph: inner } : {}) },
        aux("reading", "plant.level * 1", "litres")
      ],
      [mat("src", "fill"), { kind: "material", from: "fill", to: "plant", toPort: "intake" }, { kind: "information", from: "plant", fromPort: "level", to: "reading", polarity: "+" }]
    );

  it("flattens a system through its ports and simulates it as one model", () => {
    const g = outer(true);
    const flat = flatten(g);
    expect(flat.problems).toEqual([]);
    expect(flat.graph.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(["plant.tank", "plant.drain", "reading"]));
    const r = simulate(g);
    expect(r.ok).toBe(true);
    // tank' = 2 - tank/4, so it settles at 8.
    expect(r.series["plant.tank"].at(-1)).toBeCloseTo(8, 1);
    expect(r.series.reading.at(-1)).toBeCloseTo(r.series["plant.tank"].at(-1)!, 9);
    expect(findLoops(g).loops.map((l) => l.label)).toEqual(["B1"]);
  });

  it("draws a system with no graph but refuses to simulate it", () => {
    expect(codes(outer(false))).toContain("black_box");
  });

  it("keeps the engine pure: running twice changes nothing", () => {
    const g = outer(true);
    const before = JSON.stringify(g);
    runModel(g);
    runModel(g);
    expect(JSON.stringify(g)).toBe(before);
  });
});
