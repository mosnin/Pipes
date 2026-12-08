import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { evalVersion, evaluateSystem, loopMeasureEvals, normalizeEvalDefinition, type EvalDefinition, type PortTrace } from "@/domain/evals/definition";
import { compose } from "@/domain/systemgraph/compose";
import { run, type Signals, type System } from "@/domain/systemgraph/system";
import { permute, substitute, type Diagram } from "@/domain/systemgraph/wiring";
import type { LoopMeasure } from "@/domain/loops/types";
import { randomDiagram, randomInputs, randomInterface, randomMachine, rng, seeds, type Rng } from "../support/systemgraph-arbitraries";

vi.setConfig({ testTimeout: 300_000 });
fc.configureGlobal({ seed: 20261208, numRuns: 40 });

const fill = (r: Rng, d: Diagram): System[] => d.boxes.map((b) => randomMachine(r, b));
const unit = (s: System, inputs: Signals[]): PortTrace => ({ inputs, outputs: run(s, inputs).outputs });

const systemEval = (port: string, stat: "sum" | "mean" | "last" | "min" | "max"): EvalDefinition =>
  normalizeEvalDefinition({
    target: { kind: "system", systemId: "sys_1" },
    unit: "run",
    metric: { kind: "port", side: "output", port, stat },
    data: { split: "heldout" },
    estimator: { kind: "mean" },
    uncertainty: { kind: "interval", level: 0.95 },
    decision: { kind: "report" }
  }).value!;

describe("eval laws", () => {
  it("V1 boundary invariance: rewiring a system's inside without changing its port traces leaves every system eval's score unchanged", () => {
    fc.assert(
      fc.property(seeds, seeds, (a, b) => {
        const r = rng(a);
        const phi = randomDiagram(r, randomInterface(r));
        const k = r.int(0, phi.boxes.length - 1);
        const psi = randomDiagram(rng(b), phi.boxes[k]);
        const outer = fill(r, phi);
        const inner = fill(r, psi);
        // Two insides with the same outer behaviour (law L4): Ψ nested in box k, and Ψ flattened into Φ, its boxes in another order.
        const nested = compose(phi, [...outer.slice(0, k), compose(psi, inner), ...outer.slice(k + 1)]);
        const flatDiagram = substitute(phi, k, psi);
        const flatSystems = [...outer.slice(0, k), ...inner, ...outer.slice(k + 1)];
        const order = flatDiagram.boxes.map((_, j) => j).reverse();
        const rewired = compose(permute(flatDiagram, order), order.map((j) => flatSystems[j]));
        const ports = phi.outer.outputs.filter((p) => p.kind === "material" || p.schema.type === "number" || p.schema.type === "boolean");
        if (!ports.length) return true;
        const units = Array.from({ length: 12 }, () => randomInputs(r, phi.outer, 20));
        for (const p of ports)
          for (const stat of ["sum", "mean", "last", "min", "max"] as const) {
            const def = systemEval(p.name, stat);
            const x = evaluateSystem(def, units.map((u) => unit(nested, u)));
            const y = evaluateSystem(def, units.map((u) => unit(rewired, u)));
            if (JSON.stringify(x) !== JSON.stringify(y)) return false;
          }
        return true;
      })
    );
  });

  it("a system eval may read only outer ports; other combinations that mean nothing are refused", () => {
    const base = { target: { kind: "system", systemId: "sys_1" }, unit: "run", metric: { kind: "port", side: "output", port: "y0", stat: "sum" }, data: { split: "heldout" }, estimator: { kind: "mean" }, uncertainty: { kind: "interval", level: 0.95 }, decision: { kind: "report" } };
    expect(normalizeEvalDefinition(base).problems).toEqual([]);
    const refused = (patch: Record<string, unknown>) => normalizeEvalDefinition({ ...base, ...patch }).problems;
    expect(refused({ metric: { kind: "success" } })).toEqual(["A system eval reads only its system's outer ports."]);
    expect(refused({ estimator: { kind: "proportion" } })).toEqual(["A proportion needs a metric of 0 and 1: success or stop_reason."]);
    expect(refused({ decision: { kind: "superiority", alpha: 0.05, tau2: 0.04 } })).toEqual(["A sequential decision compares two versions: it needs a paired_difference."]);
    expect(refused({ estimator: { kind: "bootstrap", resamples: 2000, seed: 1 }, uncertainty: { kind: "confidence_sequence", level: 0.95 } })).toEqual(["A bootstrap gives no confidence sequence."]);
    expect(refused({ metric: { kind: "port", side: "output", port: "y0", stat: "sum", script: "rm -rf" } })).toEqual([]);
    expect(normalizeEvalDefinition({ ...base, extra: 1 }).value).not.toHaveProperty("extra");
  });

  it("the version hash is stable: key order and unknown fields do not move it, any change to the tuple does", async () => {
    const def = systemEval("y0", "sum");
    const shuffled = JSON.parse(JSON.stringify({ decision: def.decision, uncertainty: def.uncertainty, estimator: def.estimator, data: def.data, metric: def.metric, unit: def.unit, target: def.target, note: "ignored" }));
    const a = await evalVersion(def);
    expect(await evalVersion(normalizeEvalDefinition(shuffled).value!)).toEqual(a);
    expect(a.versionId).toBe("evv_" + a.contentHash.slice(0, 32));
    // Pinned: a change to canonicalisation or to the vocabulary's shape shows here.
    expect(a.contentHash).toBe(PINNED);
    expect(normalizeEvalDefinition(def).value).toEqual(def);
    for (const changed of [{ ...def, unit: "case" }, { ...def, data: { split: "protected" } }, { ...def, uncertainty: { kind: "interval", level: 0.9 } }])
      expect((await evalVersion(normalizeEvalDefinition(changed).value!)).contentHash).not.toBe(a.contentHash);
  });

  it("reads a loop's existing measures as loop evals, without changing them", () => {
    const measures: LoopMeasure[] = [{ id: "m_open", label: "Open tickets", source: { tool: "tickets.count", args: {}, path: "count" }, direction: "down", target: 10, horizon: "P7D" }];
    const before = JSON.stringify(measures);
    const [e] = loopMeasureEvals("lp_1", measures);
    expect(e).toEqual({ target: { kind: "loop", loopId: "lp_1" }, unit: "iteration", metric: { kind: "measure", measureId: "m_open" }, data: { split: "live" }, estimator: { kind: "mean" }, uncertainty: { kind: "interval", level: 0.95 }, decision: { kind: "threshold", direction: "down", target: 10, horizon: "P7D" } });
    expect(normalizeEvalDefinition(e).value).toEqual(e);
    expect(JSON.stringify(measures)).toBe(before);
  });
});

const PINNED = "703baf318755558786cfd1e8228d0d83e2748d6ee0e35f0eba123ee58f8e5b39";
