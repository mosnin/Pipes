import { describe, expect, it } from "vitest";
import reference from "../../connectors/mlflow/examples/connection-cases.json";
import { assemble } from "@/domain/studio/assemble";
import { evaluate } from "@/domain/studio/evaluate";
import { example } from "@/domain/studio/examples";
import { book, carry, component, constant, flow, input, measure, mount, output, outside, read, rule, stock, wire } from "@/domain/studio/examples/helpers";
import { duration, equalityText, fixedScale, rate, timeScale } from "@/domain/studio/clock/scale";
import { commonGrid } from "@/domain/studio/clock/grid";
import { matches } from "@/domain/studio/clock/exchange";
import { install, tryInstall } from "@/domain/studio/clock/install";
import { convert } from "@/domain/studio/clock/verify";
import { reviewedBook, reviewClock } from "@/domain/studio/clock/record";
import { inspectClock, saveClock } from "@/domain/studio/clock/agent";
import { releaseId } from "@/domain/studio/release";

const load = (id: string) => assemble(example(id));
const readSource = async (id: string) => load(id);
const single = { all: false, path: "" };
const seconds = { target: "s" };
const rise = { from: "rise", to: "pool.rise" };
const heat = { from: "pool.heat", to: "load" };
const signals = [rise, heat];
const combined = "fct_a0070d661571faa8431eeed84f462c062f873040582210d9c66325d64ee94665";

describe("fixed-duration clocks", () => {
  it("reduces scales, distinguishes a duration from a rate and requires explicit calendar assumptions", () => {
    const scale = timeScale("hour", { ...seconds, equality: { source: 2, target: 7200 } });
    expect(equalityText(scale)).toBe("1 hour = 3600 s");
    expect(duration(scale, -.25)).toBe(-900);
    expect(rate(scale, 7200)).toBe(2);
    expect(fixedScale("seconds", "min")).toEqual({ source: 60, target: 1 });
    expect(fixedScale("ms", "week")).toEqual({ source: 604800000, target: 1 });
    expect(fixedScale("day", "hours")).toEqual({ source: 1, target: 24 });
    expect(fixedScale("week", "month")).toBeUndefined();
    expect(timeScale("month", { target: "day", equality: { source: 2, target: 60 } }))
      .toMatchObject({ basis: "declared", equality: { source: 1, target: 30 } });
    expect(timeScale("cycle", { target: "cycle" }).basis).toBe("same");
    for (const source of [0, .5, 1e9 + 1, Infinity, NaN])
      expect(() => timeScale("cycle", { ...seconds, equality: { source, target: 2 } })).toThrow();
    for (const target of ["dimensionless", "dmnl", "unitless", "s/s", "1", "a".repeat(33)])
      expect(() => timeScale("cycle", { target, equality: { source: 2, target: 1 } })).toThrow();
    expect(() => timeScale("h", { ...seconds, equality: { source: 1, target: 60 } })).toThrow(/disagree/);
    expect(() => timeScale("minute", { target: "month" })).toThrow(/calendar/);
    expect(() => duration(scale, Number.MAX_VALUE)).toThrow(/range/);
    expect(() => rate(scale, Number.MIN_VALUE)).toThrow(/range/);
  });
  it("selects the coarsest shared step and refuses phase shifts and excessive refinements", () => {
    const a = { start: -60, stop: 7140, dt: 60, unit: "s" };
    expect(commonGrid(a, { ...a, dt: 90 })).toEqual({
      host: 2, component: 3, dt: 30, steps: 240, originalSteps: 120, covered: 80, window: "same"
    });
    expect(commonGrid(a, { ...a, dt: 300, stop: 240 }).window).toBe("longer");
    expect(() => commonGrid(a, { ...a, start: 0 })).toThrow(/start/);
    expect(() => commonGrid(a, { ...a, dt: .0001 })).toThrow(/20,000/);
    expect(() => commonGrid(a, { ...a, dt: 90.00001 })).toThrow(/common step/);
    expect(() => commonGrid(a, { ...a, unit: "h" })).toThrow(/unit/);
    expect(() => commonGrid(a, { ...a, dt: 0 })).toThrow(/positive/);
  });
  it("matches an independent integer gcd for decimal grids", () => {
    for (let x = 1; x <= 40; x++) for (let y = 1; y <= 40; y++) {
      const frame = { start: 0, stop: x, unit: "h" };
      const g = commonGrid({ ...frame, dt: x / 10 }, { ...frame, stop: y, dt: y / 10 });
      let d = Math.min(x, y);
      while (x % d !== 0 || y % d !== 0) d--;
      if (g.host !== x / d || g.component !== y / d || Math.abs(g.dt - d / 10) > 1e-10)
        throw Error("Wrong shared step for " + x + " and " + y);
    }
  });
});

function gates() {
  return book(5, .25, "hour", component("engine", "Batch engine", "Check gates, limits, initial conditions and delays.", [
    outside(), constant("clock_rate", "Time to start", 2, "hour"),
    constant("rate", "Source rate", 4, "part/hour"),
    constant("slope", "Growth", 2, "part/hour/hour"),
    stock("buffer", "Inventory", "(time + dt) * rate", "part", true),
    flow("fill", "Production", "step(rate, clock_rate) - rate * pulse(0, 1) + ramp(slope, 1, 3)", "part/hour", true),
    rule("signal", "Release", "step(rate, 3) + ramp(slope, dt, 4)", "part/hour"),
    read("act", "Commanded rate", "signal", "part/hour"),
    read("age", "Age", "time - dt", "hour"), read("transfer_fill", "Current flow", "fill", "part/hour")
  ], [...carry("outside", "fill", "buffer", { order: "pipeline", time: .5 }),
    wire("signal", "act", "Set command", "+", "control")], [], [
    measure("Production", "fill", "integral", { from: 1, until: 4, min: 5, max: 25 }),
    measure("Clipped", "fill", "minimum", { min: 0 }), measure("Stored parts", "buffer")
  ]));
}

describe("component conversion", () => {
  it("preserves the original state and signal space while changing the material transfer", () => {
    const source = assemble(gates());
    const copy = structuredClone(source.book);
    const changed = convert(source, seconds);
    expect(source.book).toEqual(copy);
    expect(changed.summary).toMatchObject({ rates: 1, cases: 1, after: { dt: 900, stop: 18000 } });
    expect(changed.changes).toMatchObject({ delays: 1, windows: 1, gates: 5, initial: 1, integrals: 1 });
    const [f] = changed.changes.flows;
    expect(f).toMatchObject({ original: "fill", before: "part/hour", after: "part/s" });
    expect(f.material).not.toBe("transfer_fill");
    expect(changed.target.variables.get("fill")?.part).toMatchObject({ kind: "auxiliary", unit: "part/hour" });
    expect(changed.target.variables.get(f.material)?.part).toMatchObject({ kind: "flow", unit: "part/s" });
    expect(changed.target.root.definition.measures[0]).toMatchObject({ from: 3600, until: 14400, min: 18000, max: 90000 });
    expect(changed.target.root.definition.links[1].delay?.time).toBe(1800);
    const run = evaluate(changed.target);
    expect(run.run.series.buffer[0]).toBe(1);
    expect(run.run.series.fill[0]).toBe(0);
    expect(run.run.series.fill.at(-1)).toBe(8);
    expect(run.run.series[f.material].at(-1)).toBeCloseTo(8 / 3600, 12);
    expect(run.run.series.age.at(-1)).toBeCloseTo(4.75);
    expect(changed.comparisons[0].highest).toBeLessThan(1e-12);
  });
  it("rejects stochastic adapter streams", () => {
    const model = gates();
    model.definitions[0].parts.push(read("noise", "Noise", "random(1, 2)"));
    expect(() => convert(assemble(model), seconds)).toThrow(/random/);
  });
  it("preserves timed attempts, timing rules, alternatives, resource claims and delayed returns", () => {
    const shifts = convert(load("shifts"), { target: "min" });
    expect(shifts.comparisons).toHaveLength(5);
    expect(shifts.changes.contracts).toBe(1);
    expect(shifts.changes.commands).toBeGreaterThan(0);
    expect(shifts.comparisons.some(r => r.events)).toBe(true);
    expect(shifts.target.book.definitions.flatMap(d => d.contracts ?? [])[0].timeUnit).toBe("min");
    const choices = convert(load("handoff"), seconds);
    expect(choices.comparisons).toHaveLength(3);
    expect(choices.target.book.family?.variants.map(v => v.model.time.unit)).toEqual(["s", "s"]);
    const water = convert(load("water"), seconds);
    expect(water.changes.delays).toBeGreaterThan(0);
    expect(water.summary).toMatchObject({ scenarios: 1, cases: 2 });
    expect(water.summary.highest).toBeLessThan(1e-10);
  }, 60000);
  it("changes horizons, minimum dwell times and drift rates in opposite directions", () => {
    const plan = load("adaptive"), sensor = plan.book.adaptive!;
    const future = convert(plan, seconds).target.book.adaptive!;
    expect(future.horizon).toBe(sensor.horizon * 3600);
    expect(future.sensors[0].drift).toBeCloseTo(sensor.sensors[0].drift / 3600, 12);
    const fleet = load("shifting"), signal = fleet.book.recourse!;
    const after = convert(fleet, seconds).target.book.recourse!;
    expect(after.horizon).toBe(signal.horizon * 3600);
    expect(after.signals[0].drift).toBeCloseTo(signal.signals[0].drift / 3600, 12);
    const handoff = load("handoff"), options = convert(handoff, seconds).target.book.switching!;
    expect(options.modes[0].hold).toBeCloseTo(handoff.book.switching!.modes[0].hold * 3600);
    const disturbance = load("rework");
    const pressure = convert(disturbance, seconds).target.book.propagation!;
    expect(pressure.loads[0].rate).toBeCloseTo(disturbance.book.propagation!.loads[0].rate / 3600, 12);
  }, 60000);
});

describe("installed systems", () => {
  it("separates numerical changes on the shared grid from the effect of the feedback", async () => {
    const a = load("compute"), source = load("radiator");
    expect(matches(a, "", source)).toMatchObject({ count: 2, pairs: [rise, heat] });
    const input = await reviewClock(source, seconds, { a, where: { ...single, signals } });
    const { report } = input;
    expect(report.expected).toBe(combined);
    expect(report.installation).toMatchObject({ systems: 4, signals: 2, checked: 4, passing: 4,
      grid: { dt: 30, host: 2, component: 3, steps: 240 }, forcing: true, sourceForcing: false });
    const total = report.measures!.find(m => m.path === "pool.completed")!;
    const queue = report.measures!.find(m => m.path === "pool.queue")!;
    expect(total.separate).toBeCloseTo(25200);
    expect(total.original).toBeCloseTo(total.separate);
    expect(total.connected).toBeCloseTo(22570.44, 2);
    expect(total.connected + queue.connected).toBeCloseTo(25200);
    const series = report.series![total.signal!];
    expect(series.points).toHaveLength(241);
    expect(series.points[240]).toEqual({ at: 7200, separate: total.separate, connected: total.connected });
    const energy = report.measures!.find(m => m.path === "rack.release")!;
    expect(energy.unit).toBe("kwh");
    expect(energy.connected).toBeCloseTo(29.634, 3);
    const result = reviewedBook(input, combined);
    expect(result.time).toMatchObject({ dt: 30, unit: "s", stop: 7200 });
    expect(await releaseId(result)).toBe(report.models.result);
    expect(a.book.time.dt).toBe(60);
    expect(source.book.time.dt).toBe(.025);
    expect(() => reviewedBook(input, combined + "x")).toThrow(/changed/);
  });
  it("does not silently scale a port or replace an existing driver", () => {
    const a = load("compute"), child = convert(load("radiator"), seconds);
    const attempt = (list: typeof signals) => install(a, child, { ...single, signals: list });
    expect(() => attempt([heat, heat])).toThrow(/one signal/);
    expect(() => attempt([{ from: "rise", to: "pool.completed" }])).toThrow(/compatible/);
    expect(() => attempt([{ from: "pool.process", to: "load" }])).toThrow(/compatible/);
    expect(() => attempt(Array.from({ length: 17 }, () => rise))).toThrow(/16/);
    const built = attempt(signals);
    expect(matches(assemble(built.book), "", child.target).pairs).toMatchObject([heat]);
  });
  it("holds a newly failed parent requirement and keeps the standalone result available", async () => {
    const model = example("compute");
    model.definitions[0].measures[0].min = 24000;
    const result = await reviewClock(load("radiator"), seconds, { a: assemble(model), where: { ...single, signals } });
    expect(result.report.blocked).toMatch(/Cases completed/);
    expect(result.installed).toBeUndefined();
    expect(result.converted.time.dt).toBe(90);
    expect(() => reviewedBook(result, result.report.expected)).toThrow(/Cases completed/);
  });
  it("retains matching clocks without adding adapters and refines even if the units only differ by spelling", async () => {
    const packing = load("packing");
    const same = await reviewClock(packing, { target: "hour" }, { a: load("thermal"), where: single });
    expect(same.report.models.original).toBe(same.report.models.translated);
    expect(same.report.installation?.grid).toMatchObject({ host: 1, component: 10 });
    expect(same.report.flows).toEqual([]);
    const alias = install(load("rework"), convert(packing, { target: "h" }), single);
    expect(alias.summary.grid).toMatchObject({ host: 2, component: 5, dt: .05 });
    const multi = install(packing, convert(load("motors"), { target: "hour" }), single);
    expect(multi.summary.grid).toMatchObject({ host: 5, component: 12, dt: .05 });
  }, 60000);
  it("can place a component under one shared instance or all, and blocks excessive work", () => {
    const drive = load("drive");
    const component = convert(load("cooling"), seconds);
    const path = "cooling.pack.coil";
    for (const all of [false, true]) {
      const r = install(drive, component, { path, id: "reviewed", all });
      expect(r.summary).toMatchObject({ copies: all ? 2 : 1, available: 2, path: path + ".reviewed", parentCases: 4 });
      const targets = [...assemble(r.book).scopes.keys()].filter(p => p.endsWith(".reviewed"));
      expect(targets.sort()).toEqual(all ? [...drive.scopes.values()].filter(t => t.definition.id === drive.scopes.get(path)!.definition.id).map(t => t.path + ".reviewed").sort() : [path + ".reviewed"]);
    }
    const large = tryInstall(load("water"), convert(drive, { target: "hour" }), single);
    expect(large).toMatchObject({ ok: false, reason: expect.stringMatching(/20,000/) });
  }, 60000);
  it("reconstructs a draft from the receipt and refuses changed inputs, unknown fields, stale pages and blocked installations", async () => {
    const parent = load("compute"), request = { child: "radiator", signals };
    const page = (options: object) => inspectClock(parent, { request, ...options }, readSource, 0, 2);
    const result = await page({ show: "patch", expected: combined });
    if (!("patch" in result)) throw Error("Missing patch");
    const resultBook = await saveClock(parent, result.patch.clock, readSource);
    expect(resultBook.time.dt).toBe(30);
    await expect(page({ show: "patch" })).rejects.toThrow(/summary/);
    await expect(page({ show: "trace", index: 14 })).rejects.toThrow(/index/);
    await expect(page({ show: "trace" })).rejects.toThrow(/index/);
    await expect(page({ show: "signals", expected: combined, request: { ...request, signals: [heat] } })).rejects.toThrow(/changed/);
    await expect(page({ show: "patch", expected: combined, approve: true })).rejects.toThrow();
    const changed = example("radiator");
    changed.definitions[0].note = "Different source";
    await expect(saveClock(parent, result.patch.clock, async () => assemble(changed))).rejects.toThrow(/changed/);
    await expect(saveClock(parent, { ...result.patch.clock, id: "moved" }, readSource)).rejects.toThrow();
    await expect(page({ request: { target: "s" } })).rejects.toThrow(/different time/);
  }, 60000);
});

function fixture(n: number, expression: string, steps = 12) {
  const ids = Array.from({ length: n }, (_, i) => "signal_" + i);
  const bank = component("bank", "Bank", "Signal sources",
    ids.map(id => constant(id, id, 1)), [], ids.map(id => output(id, id)));
  const hub = component("hub", "Hub", "Connect one signal or several", [mount("bank", "Bank")]);
  const machine = component("device", "Device", "Measure an output", [
    ...ids.map(id => constant(id, id, 0)), read("total", "Joint result", expression)
  ], [], ids.map(id => input(id, id)), [measure("Joint result", "total", "end", { min: .5 })]);
  const host = assemble(book(60, 60 / steps, "s", hub, bank));
  const child = convert(assemble(book(1, 1 / steps, "min", machine)), seconds);
  const where = { ...single, signals: ids.map(id => ({ from: "bank." + id, to: id })) };
  return install(host, child, where, true);
}

describe("connection effects", () => {
  it("reuses all subset results and separates the individual changes from the interaction", async () => {
    const a = load("compute");
    const args = { request: { child: "radiator", signals }, expected: combined, measure: 2 };
    const info = await inspectClock(a, { ...args, show: "effects" }, readSource);
    const tracker = await inspectClock(a, { ...args, show: "tracking" }, readSource);
    expect(tracker).toMatchObject({ packet: reference, expected: combined, external_action_authorized: false });
    if (!("packet" in tracker)) throw Error("Missing numeric study");
    expect(JSON.stringify(tracker.packet)).toEqual(JSON.stringify(reference));
    expect(JSON.stringify(tracker.packet)).not.toMatch(/rack|case|pool|cool|rise|heat|hour|fct_|fs_/i);
    if (!("main" in info)) throw Error("Missing analysis");
    expect(info).toMatchObject({ path: "pool.completed", refined: true, orders: 2, sets: 4, held: 0, changedVerdicts: 0 });
    expect(info.drift).toBeGreaterThan(.0009);
    expect(info.drift).toBeLessThan(.001);
    expect(info.main.pairs[0].value).toBeCloseTo(-2629.534, 3);
    expect(info.main.shares[0].alone).toBeCloseTo(-.02725, 5);
    expect(info.main.shares[1].alone).toBe(0);
    for (const r of [info.main, info.half!]) {
      expect(r.shares[0].share + r.shares[1].share).toBeCloseTo(r.delta, 9);
      expect(r.shares[0].alone + r.shares[1].alone + r.pairs[0].value).toBeCloseTo(r.delta, 9);
    }
    expect(await inspectClock(a, { ...args, show: "combinations" }, readSource, 2, 2)).toMatchObject({
      total: 4, rows: [{ mask: 1, held: false }, { mask: 2, held: false }]
    });
    await expect(inspectClock(a, { ...args, expected: undefined, show: "effects" }, readSource)).rejects.toThrow(/expected/);
    await expect(inspectClock(a, { ...args, show: "summary" }, readSource)).rejects.toThrow(/measurement/);
    await expect(inspectClock(a, { ...args, measure: 23, show: "effects" }, readSource)).rejects.toThrow(/first 64/);
  }, 60000);
  it("uses six equal shares for a six-way dependency, keeping all 63 failed checks", () => {
    const result = fixture(6, Array.from({ length: 6 }, (_, i) => "signal_" + i).join(" * "));
    const e = result.explanation;
    if (!e?.ok) throw Error(e?.reason);
    expect(e).toMatchObject({ orders: 720, sets: 64, tested: 128, held: 63, changedVerdicts: 0 });
    const { base } = e.effects[0];
    expect(base.delta).toBe(1);
    for (const v of base.shares) {
      expect(v.alone).toBe(0);
      expect(v.share).toBeCloseTo(1 / 6, 13);
    }
    expect(base.pairs).toHaveLength(15);
    for (const pair of base.pairs) expect(pair.value).toBeCloseTo(1 / 15, 13);
  }, 60000);
  it("never presents incomplete subsets as a full allocation or changes the draft", () => {
    const undefinedSubset = fixture(2, "1 / (1 - signal_0 + signal_1)");
    expect(undefinedSubset.measures[0]).toMatchObject({ separate: 1, connected: 1 });
    expect(undefinedSubset.explanation).toMatchObject({ ok: false });
    expect(undefinedSubset.explanation).not.toHaveProperty("effects");
    expect(fixture(7, "signal_0 + signal_1").explanation).toMatchObject({ ok: false, reason: expect.stringMatching(/six/) });
    const large = fixture(2, "signal_0 + signal_1", 12000);
    expect(large.explanation).toMatchObject({ ok: true, sets: 4, tested: 4, refined: false });
  }, 60000);
});
