// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assemble } from "@/domain/studio/assemble";
import { example } from "@/domain/studio/examples";
import { structure, coverage, cheapest, allocation, type Offer } from "@/domain/studio/placement/structure";
import { minimum, proves } from "@/domain/studio/placement/assignment";
import { placementProof } from "@/domain/studio/placement/proof";
import { model } from "@/domain/studio/placement/model";
import { receipt, solve, reproduce, loadPlan, maxFile } from "@/domain/studio/placement/record";
import { operator, span } from "@/domain/studio/placement/rank";
import { replay } from "@/domain/studio/placement/replay";

const tanks = assemble(example("tanks"));
const site = (price: number, status: Offer["status"] = "available") => ({ price, status });
const pair = (a: number) => [[-1,0,1],[0,-a,a],[1,a,-1.5-a]];

describe("deliberate channel placement", () => {
  it("requires both access and an independent matching, including blocked sites", () => {
    const fork = structure(3, [[0,1],[0,2]]);
    const grade = coverage(fork, [0]);
    expect(grade).toMatchObject({ full:false, unseen:[], matched:2, shortage:{ targets:[1,2], choices:[0] } });
    expect(cheapest(fork, [site(0),site(0,"blocked"),site(1,"blocked")])).toBeUndefined();
    expect(cheapest(fork, [site(2),site(5),site(3)])?.plan).toEqual({ selected:[0,2], additions:[0,2], price:5 });
    expect(cheapest(fork, [site(2),site(5,"installed"),site(3)])?.plan).toEqual({ selected:[0,1], additions:[0], price:2 });
    const ring = structure(3, [[0,1],[1,2],[2,0]]);
    expect(coverage(ring, [])).toMatchObject({ full:false, matched:3, missing:[[0,1,2]] });
    expect(cheapest(ring, [site(8),site(1),site(2)])?.plan.selected).toEqual([1]);
    expect(allocation(ring, [site(0,"blocked"),site(0,"blocked"),site(0,"blocked")])).toBeUndefined();
  });

  it("checks integer cost, uniqueness, dual bounds and forbidden pairs independently", () => {
    const costs = [[3, null, 0], [2, 6, 0]];
    const proof = minimum(costs)!;
    expect(proof.value).toBe(2);
    expect(proves(costs, proof)).toBe(true);
    expect(proves(costs, { ...proof, value: 1 })).toBe(false);
    expect(proves(costs, { ...proof, column: [1,0] })).toBe(false);
    expect(proves(costs, { ...proof, column: [2,2] })).toBe(false);
    expect(proves(costs, { ...proof, rows: [17, 9] })).toBe(false);
    expect(minimum([[0,null],[0,null]])).toBeUndefined();
  });

  it("agrees with the independent three-state reachability matrix on the symmetric pair", () => {
    // det [c,Ac,A²c] for the common gauge vanishes when the rates agree.
    for (const a of [.25,.5,1,2,4]) for (const dual of [true,false]) {
      const A = operator(pair(a), dual);
      expect(span(A,[2],1e-8).rank).toBe(a === 1 ? 2 : 3);
      expect(span(A,[0],1e-8).rank).toBe(3);
      const result = solve(tanks, { kind: dual ? "sensor" : "actuator", settings: { west_rate:a } });
      expect(result.selected?.selected).toEqual(a === 1 ? [0] : [2]);
      expect(result.system.fine.flat()).toEqual(pair(a).flat().map((x) => expect.closeTo(x,7)));
      expect(result.system.uncertain).toEqual([]);
    }
  });

  it("avoids treating a low-cost structural placement as a measured result", () => {
    const a = solve(tanks);
    expect(a.structural).toMatchObject({ selected:[2], price:1, local:{rank:2} });
    expect(a.selected).toMatchObject({ selected:[0], price:3, local:{rank:3}, protected:false });
    expect(a.structural?.local.witness?.[0]).toBeCloseTo(Math.SQRT1_2,8);
    expect(a.structural?.local.witness?.[1]).toBeCloseTo(-Math.SQRT1_2,8);
    expect(solve(tanks, { prices:{} }).selected?.price).toBe(1);
    expect(solve(tanks, { check:"structural" }).selected).toMatchObject({ price:1, local:{rank:2} });
    expect(solve(tanks, { tolerate:1, check:"structural" }).selected?.price).toBe(4);
    expect(solve(tanks, { tolerate:1, budget:6 })).toMatchObject({
      selected: { price:7, protected:true, additions:[0,1], shortfall:1 }, status:"budget" });
    const installed = solve(tanks, { installed:["header"], blocked:["east.volume"] });
    expect(installed.selected).toMatchObject({ price:4, selected:[1,2], additions:[1] });
    expect(solve(tanks, { blocked:["east.volume","west.volume"] }).status).toBe("unresolved");
    expect(solve(tanks, { blocked:["east.volume","west.volume","header"] }).status).toBe("infeasible");
  });

  it("replays an invisible imbalance without altering the source or baseline", () => {
    const before = JSON.stringify(tanks.book);
    const study = solve(tanks);
    const evidence = replay(tanks, study, "structural", .1);
    expect(evidence).toMatchObject({ observed:0, converged:true, invalid:false });
    expect(evidence.breaches.map((r) => r.name)).toEqual(["East ceiling","West floor"]);
    expect(evidence.changes["east.volume"]).toBeCloseTo(10*Math.SQRT1_2,9);
    expect(evidence.curves[0].delta[80]).toBeCloseTo(.1*Math.SQRT1_2/Math.E,7);
    expect(evidence.difference).toBeLessThan(1e-8);
    expect(replay(tanks, study, "structural", -.1).breaches).toEqual([]);
    expect(() => replay(tanks, study, "selected", .1)).toThrow(/no unresolved/);
    expect(() => replay(tanks, study, "structural", .1, "west.volume")).toThrow(/installed/);
    expect(() => replay(tanks, solve(tanks,{kind:"actuator"}), "structural", .1)).toThrow(/sensor/);
    expect(JSON.stringify(tanks.book)).toBe(before);
  });

  it("reverses a directed supply chain, includes lag states and separates pipeline history", () => {
    const supply = assemble(example("supply"));
    expect(solve(supply).selected?.selected).toEqual([3]);
    expect(solve(supply,{ kind:"actuator" }).selected?.selected).toEqual([0]);
    expect(solve(supply,{ tolerate:1 }).status).toBe("unresolved");
    const water = solve(assemble(example("water")));
    expect(water.system.states.filter((s) => s.hidden)).toHaveLength(1);
    expect(water.offers.at(-1)?.status).toBe("blocked");
    expect(solve(assemble(example("drive"))).status).toBe("inspect");
    expect(() => solve(assemble(example("company")))).toThrow(/full history/);
    expect(() => solve(assemble(example("inference")))).toThrow(/stock/);
    expect(() => model(tanks,-1,{},{})).toThrow(/sample/);
    expect(() => solve(tanks,{ installed:["unknown"] })).toThrow(/visible/);
    expect(() => solve(tanks,{ installed:["header"], blocked:["header"] })).toThrow(/both/);
    expect(() => solve(tanks,{ scales:{"east_rate":2} })).toThrow(/scale/);
    expect(() => solve(tanks,{ prices:{"east.volume":-1} })).toThrow();
  });

  it("pins the discrete decision and refuses changes or injected result data", async () => {
    const row = solve(tanks);
    const proof = placementProof(row);
    expect(proof).toContain("theorem placement_optimal");
    expect(proof).not.toMatch(/sorry|axiom|east|west|header|native_decide/);
    const file = await receipt(tanks, row);
    expect((await loadPlan(tanks, JSON.stringify(file))).result.selected).toEqual(row.selected);
    await expect(reproduce(tanks,{ source:file.source, expected:file.expected, spec:{budget:1} })).rejects.toThrow(/changed/);
    await expect(loadPlan(tanks, JSON.stringify({...file, rank:3}))).rejects.toThrow(/placement file/);
    await expect(loadPlan(assemble(example("drive")), JSON.stringify(file))).rejects.toThrow(/original/);
    await expect(loadPlan(tanks, " ".repeat(maxFile+1))).rejects.toThrow(/240/);
  });
});
