import { describe, expect, it } from "vitest";
import { MODEL_TEMPLATES, compile, findLoops, getTerm, normalizeGraph, runModel } from "@/domain/dynamics";

describe("archetype templates", () => {
  for (const template of MODEL_TEMPLATES) {
    describe(template.name, () => {
      it("is a well formed graph that validates with no errors", () => {
        expect(normalizeGraph(JSON.parse(JSON.stringify(template.graph))).ok).toBe(true);
        const errors = compile(template.graph).problems.filter((p) => p.severity === "error");
        expect(errors).toEqual([]);
        expect(getTerm(template.term), template.term).not.toBeNull();
      });

      it("has every loop it labels, with the polarity it labels", () => {
        const { loops } = findLoops(template.graph);
        const labelled = template.graph.annotations.filter((a) => a.kind === "loop");
        expect(labelled.length).toBeGreaterThan(0);
        for (const a of labelled) {
          if (a.kind !== "loop") continue;
          const key = [...a.nodes].sort().join(",");
          const found = loops.filter((l) => [...l.nodes].sort().join(",") === key);
          expect(found.length, `${template.id}: ${a.name}`).toBeGreaterThan(0);
          expect(found.map((l) => l.polarity), `${template.id}: ${a.name}`).toContain(a.polarity);
        }
      });

      it("runs to completion", () => {
        const r = runModel(template.graph);
        expect(r.run.status).toBe("completed");
        expect(r.run.series[template.focus].every(Number.isFinite)).toBe(true);
        expect(r.dominance.windows.length).toBeGreaterThan(0);
      });
    });
  }

  it("tells the story it promises", () => {
    const modeOf = (id: string) => {
      const t = MODEL_TEMPLATES.find((x) => x.id === id)!;
      return runModel(t.graph).modes[t.focus];
    };
    expect(modeOf("limits-to-growth")).toBe("s_shaped");
    expect(modeOf("escalation")).toBe("growth");
    expect(modeOf("tragedy-of-the-commons")).toMatch(/overshoot|oscillation/);
  });

  it("shifts dominance from growth to the limit in limits to growth", () => {
    const t = MODEL_TEMPLATES.find((x) => x.id === "limits-to-growth")!;
    const r = runModel(t.graph);
    const label = (id: string | null) => r.loops.loops.find((l) => l.id === id)?.polarity;
    expect(label(r.dominance.windows[0].dominant)).toBe("R");
    expect(label(r.dominance.windows.at(-1)!.dominant)).toBe("B");
    expect(r.dominance.phases.length).toBeGreaterThan(1);
  });
});

describe("confidence building", () => {
  it("extreme conditions keep the archetypes physical", async () => {
    const { extremeConditions } = await import("@/domain/dynamics");
    const t = MODEL_TEMPLATES.find((x) => x.id === "limits-to-growth")!;
    const r = extremeConditions(t.graph);
    expect(r.tested).toBeGreaterThan(0);
    // A lifetime of zero divides by zero, which the test rightly reports; no stock goes negative.
    expect(r.findings.filter((f) => f.kind === "negative_stock")).toEqual([]);
    expect(r.findings.every((f) => f.constant === "lifetime")).toBe(true);
  });

  it("extreme conditions catch a stock that goes negative", async () => {
    const { extremeConditions, emptyGraph } = await import("@/domain/dynamics");
    const g = { ...emptyGraph(), time: { start: 0, stop: 10, dt: 0.25, unit: "week" }, nodes: [
      { id: "x", name: "x", kind: "stock" as const, initial: "10", nonNegative: true },
      { id: "out", name: "out", kind: "flow" as const, equation: "rate" },
      { id: "rate", name: "rate", kind: "constant" as const, value: 0.5 },
      { id: "sink", name: "sink", kind: "cloud" as const }
    ], edges: [
      { id: "a", kind: "material" as const, from: "x", to: "out" },
      { id: "b", kind: "material" as const, from: "out", to: "sink" },
      { id: "c", kind: "information" as const, from: "rate", to: "out", polarity: "+" as const }
    ] };
    expect(extremeConditions(g).findings.map((f) => f.kind)).toContain("negative_stock");
  });

  it("sensitivity analysis scales one constant", async () => {
    const { sensitivity } = await import("@/domain/dynamics");
    const t = MODEL_TEMPLATES.find((x) => x.id === "limits-to-growth")!;
    const rows = sensitivity(t.graph, "capacity", "population");
    expect(rows.map((r) => r.factor)).toEqual([0.5, 0.75, 1, 1.25, 1.5]);
    expect(rows[0].final).toBeLessThan(rows[4].final);
  });
});
