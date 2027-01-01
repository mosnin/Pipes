import { describe, expect, it } from "vitest";
import { decimal, one, zero, type Q } from "@/domain/studio/invariance/fraction";
import { basis, Budget, certified, dot, oracle, slack, zeros, type Halfspace } from "@/domain/studio/joint/simplex";
import { project } from "@/domain/studio/joint/project";

const vec = (a: number[]) => a.map(decimal);
const row = (a: number[], b: number) => ({ a: vec(a), b: decimal(b) });
const bounds = (n: number, lo = 0, hi = 1): Halfspace[] => [
  ...zeros(n).map((_, i) => ({ a: basis(n, i, one.neg()), b: decimal(-lo) })),
  ...zeros(n).map((_, i) => ({ a: basis(n, i), b: decimal(hi) }))
];

describe("joint cost and conflict certificates", () => {
  it("requires a feasible allocation and matching dual, including a negative lower bound", () => {
    const rows = [...bounds(2, -3, 4), row([-1, -3], -1)];
    const c = vec([2, 3]);
    const result = oracle(rows, 2)(c);
    if (result.status !== "optimal") throw Error("expected optimum");
    expect(result.x.map(String)).toEqual(["-3", "4/3"]);
    expect(String(result.cost)).toBe("-2");
    expect(certified(rows, c, result)).toBe(true);
    expect(certified(rows, c, { ...result, x: vec([-2, 0]) })).toBe(false);
    expect(certified(rows, c, { ...result, dual: result.dual.slice(1) })).toBe(false);
    expect(certified(rows, c, { ...result, dual: [...result.dual, result.dual[0]] })).toBe(false);
    expect(certified(rows, c, { ...result, cost: decimal(0) })).toBe(false);
  });
  it("cancels all coefficients to prove a strict contradiction", () => {
    const rows = [...bounds(3), row([-1,-1,-1], -2), row([1,2,1], 1.9999999999999998)];
    const c = vec([0,-1,0]);
    const result = oracle(rows, 3)(c);
    if (result.status !== "infeasible") throw Error("expected a contradiction");
    expect(result.gap.n).toBeGreaterThan(0n);
    expect(certified(rows, c, result)).toBe(true);
    expect(certified(rows, c, { ...result, gap: zero })).toBe(false);
    expect(certified(rows.slice(0, -1), c, result)).toBe(false);
    expect(certified(rows, c, { ...result, dual: [{ row: 0, multiplier: one.neg() }] })).toBe(false);
    expect(certified([...rows.slice(0, -1), row([1,2,1],2)], c, result)).toBe(false);
  });
  it("terminates on Beale's cycling example and reuses the basis for a different cost", () => {
    const rows = [...bounds(4,0,100), row([.5,-5.5,-2.5,9],0),row([.5,-1.5,-.5,1],0),row([1,0,0,0],1)];
    const work = new Budget();
    const solve = oracle(rows, 4, work);
    const answer = solve(vec([-10,57,9,24]));
    expect(answer.status === "optimal" && String(answer.cost)).toBe("-1");
    const second = solve(vec([0,-1,0,0]));
    expect(second.status === "optimal" && String(second.cost)).toBe("-100");
    expect(work.pivots).toBeLessThan(24);
  });
  it("fails closed on budget exhaustion and an unbounded objective", () => {
    const work = new Budget();
    work.pivots = 4096;
    const solve = oracle(bounds(1), 1, work);
    expect(() => solve(vec([-1]))).toThrow("incomplete");
    expect(() => oracle([row([-1],0),row([-1],1)],1)(vec([-1]))).toThrow("bound");
  });
  it("returns a lift for every vertex plus a dual proof for every supporting line", () => {
    const rows = [...bounds(3,0,4),row([1,1,1],7),row([-1,0,-1],-3),row([0,-1,1],1),row([-1,1,0],3)];
    const solve = oracle(rows, 3);
    const p = project(solve,3,0,1);
    expect(p.ring.length).toBeGreaterThan(4);
    expect(p.ring.length).toBe(p.faces.length);
    for (const [k, vertex] of p.ring.entries()) {
      expect(rows.every(r => slack(r, vertex.allocation).n >= 0n)).toBe(true);
      const {u,v,bound,dual}=p.faces[k];
      const c = [u,v,zero];
      expect(certified(rows,c,{status:"optimal", x:vertex.allocation,cost:bound,dual})).toBe(true);
      expect(dot(c,p.ring[(k+1)%p.ring.length].allocation).cmp(bound)).toBe(0);
    }
    expect(new Set(p.ring.map(r=>String(r.allocation[2]))).size).toBeGreaterThan(1);
    expect(() => project(solve,3,1,1)).toThrow("different");
  });
  it("represents a single point and a segment exactly", () => {
    for (const n of [0,1]) {
      const rows = [...bounds(2),row([1,1],n),row([-1,-1],-n)];
      const p = project(oracle(rows,2),2,0,1);
      expect(p.ring.length).toBe(n+1);
      expect(p.axial).toHaveLength(4);
      expect(p.faces).toHaveLength(n*2);
    }
  });
  it("matches exhaustive pairwise intersections under repeated random objectives", () => {
    let seed = 470385;
    const int = (m: number) => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) % m;
    let empty = 0, valid = 0;
    for(let i=0;i<160;i++){
      const rows = bounds(2,-2,4);
      for(let j=0;j<5;j++)rows.push(row([int(11)-5,int(11)-5],int(19)-6));
      const vertices: Q[][] = [];
      for(let a=0;a<rows.length;a++)for(let b=0;b<a;b++){
        const {a:[x,y],b:v} = rows[a], {a:[u,w],b:r} = rows[b];
        const det = x.times(w).minus(y.times(u));
        if(!det.n)continue;
        const point = [v.times(w).minus(r.times(y)).over(det),r.times(x).minus(v.times(u)).over(det)];
        if(rows.every(row => slack(row,point).n>=0n))vertices.push(point);
      }
      const solve = oracle(rows,2);
      for(let j=0;j<4;j++){
        const c = vec([int(17)-8,int(17)-8]);
        const answer = solve(c);
        if(answer.status==="optimal"){
          valid++;
          expect(vertices.length).toBeGreaterThan(0);
          expect(vertices.every(v=>dot(c,v).cmp(answer.cost)>=0)).toBe(true);
          expect(vertices.some(v=>!dot(c,v).cmp(answer.cost))).toBe(true);
        }else{
          empty++;
          expect(vertices.length).toBe(0);
        }
      }
    }
    expect(Math.min(valid,empty)).toBeGreaterThan(80);
  });
});
