import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { renderGlossary } from "@/domain/dynamics/glossary";
import { REFERENCE_VOCABULARY, TERM_CATEGORIES, TERMS, findTerm, getTerm } from "@/domain/dynamics/vocabulary";

const REQUIRED = [
  "stock", "flow", "inflow", "outflow", "cloud", "auxiliary", "constant", "information-link", "material-link",
  "causal-link", "link-polarity", "causal-loop-diagram", "stock-and-flow-diagram",
  "feedback-loop", "reinforcing-loop", "balancing-loop", "loop-polarity", "loop-dominance", "shift-in-dominance",
  "delay", "material-delay", "information-delay", "first-order-delay", "third-order-delay", "higher-order-delay", "pipeline-delay", "smoothing", "time-constant", "adjustment-time", "delay-mark",
  "accumulation", "conservation", "net-flow", "equilibrium", "static-equilibrium", "dynamic-equilibrium", "steady-state",
  "exponential-growth", "goal-seeking", "oscillation", "s-shaped-growth", "overshoot-and-collapse", "overshoot-and-oscillation",
  "reference-mode", "behaviour-over-time-graph", "endogenous", "exogenous", "model-boundary", "boundary-chart", "sector", "subsystem-diagram",
  "nonlinearity", "table-function", "policy", "decision-rule", "bounded-rationality", "mental-model", "aggregation",
  "simulation", "time-step", "euler", "runge-kutta", "unit-consistency",
  "validation", "structure-tests", "behaviour-tests", "extreme-condition-test", "sensitivity-analysis",
  "fixes-that-fail", "shifting-the-burden", "limits-to-growth", "success-to-the-successful", "tragedy-of-the-commons", "escalation", "eroding-goals", "growth-and-underinvestment", "accidental-adversaries",
  "leverage-point", "unintended-consequences", "policy-resistance"
];

describe("system dynamics vocabulary", () => {
  it("cites the reference vocabulary", () => {
    expect(REFERENCE_VOCABULARY.doi).toBe("10.1002/sdr.1641");
    expect(REFERENCE_VOCABULARY.citation).toContain("Ford");
  });

  it("carries every term the brief names", () => {
    for (const id of REQUIRED) expect(getTerm(id), id).not.toBeNull();
  });

  it("has unique ids, known categories and related terms that exist", () => {
    const ids = TERMS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const categories = new Set<string>(TERM_CATEGORIES.map((c) => c.id));
    for (const t of TERMS) {
      expect(categories.has(t.category), `${t.id} category`).toBe(true);
      for (const r of t.related) expect(getTerm(r), `${t.id} -> ${r}`).not.toBeNull();
      expect(t.definition.length, t.id).toBeGreaterThan(20);
    }
  });

  it("writes copy Pipes would ship: no dashes as punctuation, no exclamation marks", () => {
    for (const t of TERMS) {
      for (const text of [t.name, t.definition, t.notation ?? "", ...t.aliases]) {
        expect(text, t.id).not.toMatch(/[–—!]/);
      }
    }
  });

  it("finds a term by id, name or alias", () => {
    expect(findTerm("Level")?.id).toBe("stock");
    expect(findTerm("rate")?.id).toBe("flow");
    expect(findTerm("converter")?.id).toBe("auxiliary");
    expect(findTerm("RK4")?.id).toBe("runge-kutta");
    expect(findTerm("nope")).toBeNull();
  });

  it("matches docs/systems_glossary.md (run npx tsx scripts/systems-glossary.mts)", () => {
    const file = fs.readFileSync(path.join(process.cwd(), "docs", "systems_glossary.md"), "utf8");
    expect(file).toBe(renderGlossary());
  });
});
