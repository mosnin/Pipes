// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MODEL_TEMPLATES } from "@/domain/dynamics/archetypes";
import { assemble } from "@/domain/studio/assemble";
import { applySettings, extract, isolate, nest, occurrences } from "@/domain/studio/composition";
import { editDefinition } from "@/domain/studio/editing";
import { evaluate, analyze } from "@/domain/studio/evaluate";
import { csv, balance as ledger } from "@/domain/studio/analysis";
import { capacity } from "@/domain/studio/capacity";
import { example, EXAMPLES, balance, blank } from "@/domain/studio/examples";
import { book, carry, component, constant, flow, input, measure, mount, output, outside, read, stock, wire } from "@/domain/studio/examples/helpers";
import { decode, diagram, fromDynamics } from "@/domain/studio/exchange";
import { impact } from "@/domain/studio/impact";
import { releaseId } from "@/domain/studio/release";
import { BOUNDS, type Book } from "@/domain/studio/format";
import { schematic, wireLabels } from "@/domain/studio/routing";

const drive = () => assemble(example("drive"));
function tank(): Book {
  return book(30, .1, "day", component("store", "Store", "A constant-flow tank",
    [outside(), constant("supply", "Supply", 12, "item/day"),
      flow("intake", "Intake", "supply", "item/day"), stock("level", "Level", 2, "item")],
    carry("outside", "intake", "level"), [input("feed", "Feed", "supply"), output("amount", "Amount", "level")],
    [measure("End", "level"), measure("Window", "level", "mean", { from: 5, until: 10 }), measure("Integral", "level", "integral")]));
}

describe("System studio simulation", () => {
  it.each([["drive", 10], ["company", 18], ["water", 3], ["research", 8]] as const)(
    "reports complete feedback and reconciles every stock in %s", (id, loops) => {
      const a = assemble(example(id));
      const r = analyze(a);
      expect(r.feedback.loops).toHaveLength(loops);
      expect(r.feedback.truncated).toBe(false);
      expect(r.run.ok).toBe(true);
      expect(r.negatives).toEqual([]);
      for (const [path, { part }] of a.variables) if (part.kind === "stock") {
        expect(Math.abs(ledger(a, r, path).residual), path).toBeLessThan(1e-7);
      }
      if (id === "drive") {
        expect(a.scopes.size).toBe(12);
        expect(a.variables.size).toBe(69);
        expect(r.passed).toBe(3);
        expect(r.tested).toBe(4);
        expect(r.readings.find((v) => v.variable === "shaft.rpm" && v.reading === "end")?.value).toBeCloseTo(1718.87, 2);
        expect(r.readings.find((v) => v.variable === "motor.armature.current" && v.reading === "maximum")?.value).toBeCloseTo(64.02, 2);
      }
    }
  );

  it.each(["euler", "rk4"] as const)("checks %s against a known solution with windowed observations", (method) => {
    const a = assemble({ ...tank(), method });
    const r = analyze(a);
    expect(r.readings[0].value).toBeCloseTo(362, 8);
    expect(r.readings[1].value).toBeCloseTo(92, 8);
    expect(r.readings[2].value).toBeCloseTo(5460, 8);
    expect(ledger(a, r, "level").net).toBeCloseTo(360, 9);
    expect(csv(a, r).split(/\r?\n/)[0]).toBe("time,supply,intake,level");
    expect(impact(a, "supply").route("level").map((v) => v.target)).toEqual(["intake", "level"]);
    expect(impact(a, "level", true).route("supply").map((v) => v.source)).toEqual(["supply", "intake"]);
    expect(impact(a, "level").result.size).toBe(1);
  });

  it("accounts for in-transit material without treating dispatch as receipt", () => {
    const data = tank();
    data.definitions[0].links[1].delay = { order: 3, time: 3 };
    const a = assemble(data), r = analyze(a), result = ledger(a, r, "level");
    expect(result.rows[0].delayed).toBe(true);
    expect(Math.abs(result.residual)).toBeLessThan(1e-8);
    expect(result.net).toBeLessThan(360);
  });

  it("handles feedback through a measurement exported across multiple system boundaries", () => {
    const c = tank();
    const branch = component("arm", "Arm", "Re-export both ports", [mount("inner", "Inner", c.root)], [],
      [input("rate", "Rate", "inner.feed"), output("level", "Level", "inner.amount")]);
    const top = component("root", "Root", "Feedback", [mount("child", "Child", branch.id), constant("max", "Limit", 20, "item"),
      constant("tau", "Time", 2, "day"), read("rate", "Rate", "(max - child.level) / tau", "item/day")],
      [wire("rate", "child.rate")]);
    const a = assemble(book(30, .1, "day", top, branch, c.definitions[0]));
    expect(a.controls.has("child.inner.supply")).toBe(false);
    expect(a.wires.find((v) => v.from === "child.level")?.source).toBe("child.inner.level");
    expect(analyze(a).run.series["child.inner.level"].at(-1)).toBeCloseTo(20, 4);
    expect(() => applySettings(a, { "child.inner.supply": 5 })).toThrow(/adjustable/);
  });
});

describe("Reusable definitions", () => {
  it("isolates the requested copy along a repeated ancestor chain, and extracts inherited overrides", () => {
    const arm = nest(assemble(blank("Holder")), "", tank(), "inner").book;
    const instance = nest(assemble(blank("Fleet")), "", arm, "left");
    const pair = assemble(nest(assemble(instance.book), "", arm, "right").book);
    const id = pair.scopes.get("left.inner")!.definition.id;
    expect(occurrences(pair, id)).toHaveLength(2);
    const configured = assemble(applySettings(pair, { "left.inner.supply": 8 }));
    expect(assemble(extract(configured, "left.inner")).controls.get("supply")).toBe(8);
    expect(configured.controls.get("right.inner.supply")).toBe(12);
    const split = assemble(isolate(configured, "left.inner"));
    expect(occurrences(split, id)).toHaveLength(1);
    expect(split.scopes.get("right.inner")?.definition.id).toBe(id);
    expect(impact(configured, "right.inner.supply", false, true).first.size).toBe(2);
    expect(impact(split, "right.inner.supply", false, true).first.size).toBe(1);
    const draft = assemble(editDefinition(pair, "left.inner", [{ op: "part", value: constant("supply", "Supply", 9, "item/day") }], true));
    const r = evaluate(draft);
    expect(r.run.series["right.inner.level"].at(-1)).toBeCloseTo(362);
    expect(r.run.series["left.inner.level"].at(-1)).toBeCloseTo(272);
  });

  it("aligns units at boundaries and refuses recursive containment, dangling paths or ambiguous signals", () => {
    const a = drive();
    expect(() => nest(a, "", tank())).toThrow(/time unit/);
    expect(() => editDefinition(a, "", [{ op: "part", value: mount("cycle", "Nested", a.book.root) }])).toThrow(/again/);
    expect(() => editDefinition(a, "", [{ op: "measure", value: { path: "nowhere", name: "Missing" } }])).toThrow(/cannot measure/);
    expect(() => editDefinition(a, "", [{ op: "link", value: a.root.definition.links[0] }])).toThrow(/repeated/);
    expect(() => editDefinition(assemble(tank()), "", [{ op: "port", value: { ...output("level", "Mass"), unit: "kg" } }])).toThrow(/incompatible/);
    expect(() => editDefinition(assemble(tank()), "", [{ op: "remove", id: "supply" }])).toThrow(/no part/);
    expect(() => assemble({ ...tank(), root: "constructor" })).toThrow();
    expect(() => assemble({ ...tank(), root: "x".repeat(BOUNDS.bytes) })).toThrow(/bytes/);
  });

  it("batches changes atomically, resolves formula dependencies and respects clock budgets", async () => {
    const a = assemble(blank("New"));
    const before = await releaseId(a.book);
    const parts = tank().definitions[0];
    const next = editDefinition(a, "", [
      ...parts.parts.map((value) => ({ op: "part" as const, value })),
      ...parts.links.map((value) => ({ op: "link" as const, value })),
      ...parts.measures.map((value) => ({ op: "measure" as const, value }))
    ]);
    expect(await releaseId(a.book)).toBe(before);
    expect(await releaseId(next)).not.toBe(before);
    expect(assemble(next).wires.filter((w) => w.implicit)).toHaveLength(1);
    expect(evaluate(assemble(next)).readings[0].value).toBeCloseTo(362);
    expect(() => assemble({ ...next, time: { start: 0, stop: 31, dt: .3, unit: "day" } })).toThrow(/whole/);
    expect(() => editDefinition(assemble(next), "", [{ op: "part", value: read("bad", "Bad", "process.exit()") }])).toThrow();
  });
});

describe("Exchange and routing", () => {
  it("round trips every example and keeps all earlier template graphs executable", async () => {
    for (const { build } of EXAMPLES) {
      const a = assemble(build());
      const copy = decode(JSON.stringify(a.book));
      expect(await releaseId(copy)).toBe(await releaseId(a.book));
      expect(diagram(a)).toContain("flowchart");
    }
    for (const item of MODEL_TEMPLATES) {
      const a = assemble(fromDynamics(item.graph, item.name, item.summary));
      expect(evaluate(a).run.ok, item.id).toBe(true);
    }
  });
  it("routes orthogonal segments clear of all device rectangles on narrow and wide sheets", () => {
    for (const { build } of EXAMPLES.slice(0, 4)) for (const scope of assemble(build()).scopes.values()) {
      for (const aspect of [.6, 1.5, 3]) {
        const model = schematic(scope, aspect);
        expect(model.lines).toHaveLength(scope.wires.length);
        for (const { points } of model.lines) for (let i = 1; i < points.length; i++) {
          const a = points[i-1], b = points[i];
          if (a.x !== b.x && a.y !== b.y) throw new Error("Unexpected diagonal");
          for (const p of model.nodes) if (Math.max(a.x, b.x) > p.x - 54 && Math.min(a.x, b.x) < p.x + 54 &&
              Math.max(a.y, b.y) > p.y - 25 && Math.min(a.y, b.y) < p.y + 25) throw new Error("Crossed " + p.node.id);
        }
        for (const tag of wireLabels(model, scope.graph.time.unit).values()) {
          expect(tag.x).toBeGreaterThan(0);
          expect(tag.y).toBeLessThan(model.height);
        }
      }
    }
  });
  it("preserves per-instance settings when capacity and demand change", () => {
    const a = assemble(example("research"));
    expect(capacity(a)[0]).toMatchObject({ peak: 15, limit: 14, fits: false, declared: 6, engine: "pion-wasm" });
    expect(capacity(a, { "data.capacity": 7 })[0]).toMatchObject({ peak: 14, margin: 0, fits: true });
    expect(() => assemble(applySettings(a, { "data.capacity": -1 }))).toThrow(/integer/);
    expect(() => assemble(applySettings(a, { "data.capacity": 1.1 }))).toThrow(/integer/);
  });
});
