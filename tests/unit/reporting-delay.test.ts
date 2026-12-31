// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { evaluate } from "@/domain/studio/evaluate";
import { example } from "@/domain/studio/examples";
import { explore } from "@/domain/studio/states";
import { assignment, dispatch, type Dispatch } from "@/domain/studio/schedules/dispatch";
import { decide, type Game } from "@/domain/studio/schedules/authority";
import { startingOrders } from "@/domain/studio/schedules/seed";
import { study } from "@/domain/studio/study";
import { boundsPacket, tableFor } from "@/domain/studio/schedules/reporting/model";
import { solve, boundsWitness } from "@/domain/studio/schedules/reporting/solve";
import { reportingBundle, reportingStudy } from "@/domain/studio/schedules/reporting/study";
import { checkReporting } from "@/domain/studio/schedules/reporting/check";
import { reportingMetrics } from "@/domain/studio/schedules/reporting/metrics";
import { reportingBook } from "@/domain/studio/schedules/reporting/component";
import { reportingProof } from "@/domain/studio/schedules/reporting/proof";

function game(results: string, fixed: number[] = [], width = 2): Game {
  return { fixed, width, slots: fixed.length + Math.round(Math.log(results.length) / Math.log(width)),
    outcomes: [...results].map(x => x === "1" ? "pass" : x === "?" ? "unknown" : "fail") };
}
function prepared(g: Game, control: number[], outside: number[] = []): Dispatch {
  return {
    game: g, ids: [0], exposure: 0, verified: true, cadence: 1, paired: true,
    streams: Array.from({ length: g.width }, (_, i) => "test_" + i), ...assignment(g, { control, outside })
  };
}

describe("finite dispatch with late reports", () => {
  it("uses one common past, even if a different answer for each hidden input would be cheaper", () => {
    const d = prepared(game("1111"), [2]);
    const r = reportingStudy(d, { change: 8, delay: 1 });
    expect(r.summary).toMatchObject({ cost: 10, perfect: 2, gap: 8, histories: 2, latest: 1 });
    expect(r.delays.map(t => t.cost)).toEqual([2, 10]);
    expect(r.result.rules).toEqual([{ seen: "-", action: "-" }, { seen: "--", action: "A" }]);
    expect(r.rows.map(t => t.order)).toEqual(["AA", "BA"]);
    expect(boundsWitness(r.result)).toMatchObject({ status: "hold", externalActionAuthorized: false, worstCost: 10 });
    const held = reportingStudy(d, { change: 8, delay: 1, budget: 9 });
    expect(held.summary).toMatchObject({ cost: null, reason: "observation_conflict", perfect: 2, latest: 0,
      obstruction: { turn: 2, seen: "--", histories: ["A-", "B-"] } });
    expect(held.result.rules).toEqual([]);
    expect(() => boundsWitness(held.result)).toThrow();
    expect(() => reportingBook(held)).toThrow();
    expect(reportingProof(d.game, held)).toContain("theorem impossible");
  });

  it("distinguishes a missing order, a capacity limit and an information conflict", () => {
    const g = game("1001");
    expect(solve(tableFor(g, [], {})).reason).toBe("empty_domain");
    expect(solve(tableFor(g, [1], {})).reason).toBe("observation_conflict");
    expect(solve(tableFor(g, [2], {})).cost).toBe(2);
    expect(solve(tableFor(g, [2], { delay: 1 })).reason).toBe("observation_conflict");
    const t = tableFor(g, [2], { capacity: { loads: [1, 2], limit: 3 } });
    expect(solve(t)).toMatchObject({ reason: "resource_limit", perfect: null });
    expect(boundsPacket(t)).toMatchObject({ limits: [23000000, 11, 12, 12],
      coupled: [{ weights: [0, 0, 1, 2], limit: 3 }] });
    expect(boundsPacket(t).worlds[1].paths).toEqual([{ actions: ["-", "B"], usage: [2, 0, 0, 2] }]);
    expect(boundsPacket(tableFor(g, [2], { capacity: { loads: [0, 0], limit: 0 } })).coupled).toEqual([]);
  });

  it("leaves unmeasured orders out of every artifact and respects reserved turns", () => {
    const d = prepared(game("100?"), [2], [1]);
    const r = reportingStudy(d, { prices: [4, 5] });
    expect(r.summary).toMatchObject({ status: "unresolved", cost: null, optimistic: 10, recommendation: null });
    expect(r.options.map(o => o.control)).toEqual([[], [2]]);
    const file = reportingBundle(d, r, "study");
    expect(file.witness).toBeNull();
    expect(file.packet.worlds[1].paths).toEqual([]);
    expect(file.summary.unknown).toBe(1);
    const uncertain = reportingStudy(prepared(game("1??1"), [1, 2]), { prices: [5, 3] });
    expect(uncertain.summary.cost).toBe(6);
    expect(uncertain.table.worlds[0].paths).toHaveLength(2);
  });

  it("counts fixed turns, changeover loads and the first boundary after a fixed prefix", () => {
    const g = game("1111", [1]);
    const t = tableFor(g, [2], { prices: [4, 2], change: 5, capacity: { loads: [1, 2], change: 3, limit: 8 } });
    const a = t.worlds[0].paths.find(p => p.index === 0)!;
    expect(a).toMatchObject({ order: "BAA", outside: "-A", actions: "A-", cost: 15, changes: 1,
      counts: [2, 1], load: 7, allowed: true });
    expect(t.worlds[1].paths.find(p => p.index === 2)).toMatchObject({ order: "BAB", cost: 18, load: 11, allowed: false });
    expect(solve(t)).toMatchObject({ cost: 13, perfect: 13,
      selected: [{ order: "BBA", cost: 13, load: 8 }, { order: "BBB", cost: 6, load: 6 }] });
    const tight = tableFor(g, [2], { prices: [4, 2], change: 5, capacity: { loads: [1, 2], change: 3, limit: 7 } });
    expect(solve(tight)).toMatchObject({ cost: null, perfect: 15, reason: "observation_conflict" });
    const blocked = solve(tableFor(g, [2], { changes: 0 }));
    expect(blocked.reason).toBe("resource_limit");
    const large = tableFor(game("11", Array.from({ length: 11 }, (_, i) => i % 2)), [12],
      { prices: [1000000, 1000000], change: 1000000 });
    expect(large.worlds[0].paths[1].cost).toBe(23000000);
    expect(solve(large).cost).toBe(22000000);
  });

  it("keeps every possible word in a four-stream test and checks complete delays", () => {
    const g = game("1".repeat(64), [], 4);
    const d = prepared(g, [2]);
    const costs = { prices: [1, 2, 3, 4], change: 7 };
    const r = reportingStudy(d, { ...costs, delay: 1 });
    expect(r.summary).toMatchObject({ cost: 23, perfect: 17, histories: 16, gap: 6 });
    const book = reportingBook(r);
    const p = book.definitions[0].protocol!;
    expect(p.transitions.filter(t => t.on.startsWith("report_"))).toHaveLength(4);
    expect(p.transitions.some(t => t.on.startsWith("report_3_"))).toBe(false);
    const unobserved = reportingStudy(d, { ...costs, delay: 12 });
    expect(unobserved.summary.cost).toBe(r.delays.at(-1)!.cost);
    expect(reportingBook(unobserved).definitions[0].protocol!.transitions.some(t => t.on.startsWith("report_"))).toBe(false);
    expect(reportingBook(reportingStudy(prepared(g, []), {})).scenarios?.length).toBeGreaterThan(0);
  });

  it("reproduces the ordinary causal verdict when the next turn receives all earlier reports", () => {
    for (let code = 0; code < 16; code++) {
      const g = game(code.toString(2).padStart(4, "0"));
      for (const rights of [[], [1], [2], [1, 2]]) {
        const result = solve(tableFor(g, rights, { prices: [0, 0] }));
        expect(result.cost === 0).toBe(decide(g, rights).kept > 0);
      }
    }
  });

  it("rejects ambiguous inputs before building a packet", () => {
    const g = game("1111");
    for (const bad of [{ delay: -1 }, { prices: [1.5, 1] }, { prices: [1, 2, 3] }, { change: 1_000_001 },
      { changes: 12 }, { budget: Infinity }, { capacity: { loads: [1, 2, 3], limit: 1 } }])
      expect(() => tableFor(g, [2], bad)).toThrow();
    for (const turns of [[2, 2], [0], [3]]) expect(() => tableFor(g, turns, {})).toThrow();
    expect(() => tableFor(game("1", [1]), [], {})).toThrow();
    expect(() => tableFor(game("111111"), [], {})).toThrow();
  });

  it("rebuilds a reusable observer from both real schedules without exposing unreported commands", () => {
    const a = assemble(example("bursts"));
    const data = study(a, startingOrders(a));
    const d = dispatch(data, "both");
    const terms = { prices: [3, 5], change: 2, capacity: { loads: [1, 2], change: 1, limit: 18 } };
    const r = reportingStudy(d, terms);
    expect(r.summary).toMatchObject({ control: [3, 4, 5, 6], cost: 34, latest: 3,
      recommendation: { control: [1, 4, 5, 6], cost: 28, through: 2, latest: 5 } });
    expect(r.frontier).toEqual([
      { control: [1, 4, 5, 6], through: 2, cost: 28 },
      { control: [1, 4, 5, 6], through: 5, cost: 30 },
      { control: [1, 2, 3, 4, 5], through: 5, cost: 22 },
      { control: [1, 2, 3, 4, 5, 6], through: 5, cost: 18 }
    ]);
    const metrics = reportingMetrics(d, r);
    expect(metrics.ledger).toMatchObject({ control: 60, recommendation: [57, 28, 2], selected: [0, 21, 34, 59],
      delays: [34, 34, 34, 34, -1, -1], reason: 0, perfect: 34, capacity: 18, optimistic: 34 });
    expect(JSON.stringify(metrics)).not.toMatch(/mirror|twelve|Study |agent|grant_language/i);
    expect(JSON.stringify(metrics).length).toBeLessThan(1100);
    const quick = r.options.find(o => o.control.join() === "1,3,5,6");
    expect(quick).toMatchObject({ cost: 28, through: 0, latest: 0 });
    expect(r.options.every(o => !("table" in o))).toBe(true);
    const reserved = dispatch(data, "both", { outside: [1, 2] });
    const frontier = reportingStudy(reserved, terms).frontier;
    expect(frontier).toEqual([{ control: [3, 4, 5, 6], through: 3, cost: 34 }]);
    expect(r.delays.map(v => v.cost)).toEqual([34, 34, 34, 34, null, null]);
    const model = reportingBook(r), built = assemble(model), states = explore(built);
    expect(model.root).toBe("reporting");
    expect(states.ok && states.complete).toBe(true);
    expect(states.nodes).toHaveLength(21);
    expect(states.edges).toHaveLength(23);
    const first = states.nodes[0].out.map(e => states.network.actions[e.action].id);
    expect(first).toEqual(["tick_1"]);
    for (const scenario of model.scenarios!) {
      const run = evaluate(built, {}, false, false, scenario.id);
      expect(run.events?.ok).toBe(true);
      expect(run.readings[1].value).toBe(1);
    }
    const proof = reportingProof(d.game, r);
    expect(proof).toContain("def optimum := 34");
    expect(proof).not.toMatch(/sorry|native_decide|axiom |mirror|twelve/);
    const held = reportingStudy(d, { ...terms, delay: 4 });
    expect(held.summary.reason).toBe("observation_conflict");
    expect(reportingBundle(d, held).histories.every(x => x.index === undefined)).toBe(true);
    const saved = reportingBundle(d, r, "study");
    const restore = (v: unknown) => checkReporting(d, JSON.stringify(v), "study");
    expect(restore(saved)).toEqual(r.summary);
    expect(restore(reportingBundle(d, held, "study")).reason).toBe("observation_conflict");
    const wire = JSON.stringify(saved);
    expect(() => checkReporting(d, wire)).toThrow("differs");
    expect(() => checkReporting(d, wire.replace('"cost":34', '"cost":33,"cost":34'), "study")).toThrow();
    expect(() => checkReporting(d, " ".repeat(524289), "study")).toThrow("512 KiB");
    for (const change of [
      { externalActionAuthorized: true }, { status: "go" }, { witness: null },
      { frontier: saved.frontier.slice(1) }, { study: "new-study" }, { histories: [] },
      { summary: { ...saved.summary, terms: { ...saved.summary.terms, delay: 4 } } }
    ]) expect(() => restore({ ...saved, ...change })).toThrow("differs");
    expect(() => checkReporting(reserved, wire, "study")).toThrow("differs");
    const cheaper = dispatch(data, "both", { control: r.summary.recommendation!.control });
    expect(reportingStudy(cheaper, terms).summary.cost).toBe(28);
  }, 45000);
});
