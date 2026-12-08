import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  betweenness,
  condensation,
  coreNumbers,
  criticalPath,
  cutPoints,
  degrees,
  digraph,
  dominatedCount,
  dominators,
  eigenvector,
  elementaryCycles,
  feedbackArcSet,
  feedbackLoops,
  feedbackVertexSet,
  harmonicCloseness,
  hops,
  isCyclic,
  loopPolarity,
  louvain,
  maxFlow,
  modularity,
  motifs,
  pageRank,
  permutation,
  reach,
  simpleAdjacency,
  stronglyConnected,
  topologicalOrder,
  undirected,
  type Digraph
} from "@/domain/graph";
import { RUNS, arbGraph, bruteCycles, closure, components, isAcyclicArcs } from "./brute";

const line = (ids: string[], pairs: Array<[string, string]>, extra: Partial<{ sign: 1 | -1 | 0; delay: number; weight: number }>[] = []): Digraph =>
  digraph(ids, pairs.map(([from, to], i) => ({ id: `e${i}`, from, to, ...(extra[i] ?? {}) })));

describe("strongly connected components (Tarjan)", () => {
  it("partitions the nodes, and two nodes share a component exactly when they reach each other", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const scc = stronglyConnected(g);
      const r = closure(g);
      expect(scc.components.flat().sort((a, b) => a - b)).toEqual(g.ids.map((_, i) => i));
      g.ids.forEach((_, u) => g.ids.forEach((__, v) => {
        const mutual = u === v || (r[u][v] && r[v][u]);
        expect(scc.of[u] === scc.of[v]).toBe(mutual);
      }));
    }), RUNS);
  });

  it("the condensation is a DAG and its components come in topological order", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const c = condensation(g);
      expect(c.arcs.every((a) => a.from < a.to)).toBe(true);
      expect(isAcyclicArcs(c.size, c.arcs.map((a) => [a.from, a.to]))).toBe(true);
      expect(topologicalOrder(c.size, c.arcs)).not.toBeNull();
    }), RUNS);
  });

  it("does not overflow on a 20,000 node chain", () => {
    const ids = Array.from({ length: 20000 }, (_, i) => `n${i}`);
    const g = digraph(ids, ids.slice(1).map((id, i) => ({ id: `e${i}`, from: ids[i], to: id })));
    expect(stronglyConnected(g).components).toHaveLength(20000);
  });
});

describe("elementary cycles (Johnson)", () => {
  it("finds exactly the cycles a brute-force search finds", () => {
    fc.assert(fc.property(arbGraph(6, 14), (g) => {
      const { cycles, truncated } = elementaryCycles(g, { cap: 10000, maxLength: 99 });
      expect(truncated).toBe(false);
      expect(cycles.map((c) => c.join(",")).sort()).toEqual(bruteCycles(g));
    }), RUNS);
  });

  it("every cycle lies inside one cyclic strongly connected component", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const scc = stronglyConnected(g);
      for (const c of elementaryCycles(g).cycles) {
        expect(new Set(c.map((v) => scc.of[v])).size).toBe(1);
        expect(isCyclic(g, scc.components[scc.of[c[0]]])).toBe(true);
      }
    }), RUNS);
  });

  it("with a length bound, returns every cycle within it and flags the cut", () => {
    fc.assert(fc.property(arbGraph(6, 14), (g) => {
      const all = bruteCycles(g);
      const short = all.filter((c) => c.split(",").length <= 3);
      const { cycles, truncated } = elementaryCycles(g, { cap: 10000, maxLength: 3 });
      expect(cycles.map((c) => c.join(",")).sort()).toEqual(short);
      if (all.length > short.length) expect(truncated).toBe(true);
    }), RUNS);
  });

  it("stops at the cap and says so", () => {
    const ids = ["a", "b", "c", "d"];
    const pairs: Array<[string, string]> = [];
    for (const x of ids) for (const y of ids) if (x !== y) pairs.push([x, y]);
    const g = line(ids, pairs);
    const { cycles, truncated } = elementaryCycles(g, { cap: 5 });
    expect(cycles).toHaveLength(5);
    expect(truncated).toBe(true);
    expect(elementaryCycles(g, { cap: 20 })).toEqual({ cycles: expect.any(Array), truncated: false });
    expect(elementaryCycles(g, { cap: 20 }).cycles).toHaveLength(20);
  });

  it("labels polarity by the sign product and leaves unknown signs unknown", () => {
    expect(loopPolarity([1, 1])).toBe("R");
    expect(loopPolarity([1, -1])).toBe("B");
    expect(loopPolarity([-1, -1])).toBe("R");
    expect(loopPolarity([1, 0])).toBe("?");
    const g = line(["s", "a"], [["s", "a"], ["a", "s"]], [{ sign: 1, delay: 2 }, { sign: -1, delay: 3 }]);
    const [loop] = feedbackLoops(g).loops;
    expect(loop).toMatchObject({ polarity: "B", delay: 5 });
  });
});

describe("feedback arc and vertex sets (heuristics)", () => {
  it("removing the arc set leaves a DAG, never weighing more than half the non-loop arcs", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const fas = feedbackArcSet(g);
      const removed = new Set(fas.arcs);
      const rest = g.arcs.filter((_, i) => !removed.has(i)).map((a) => [a.from, a.to] as [number, number]);
      expect(isAcyclicArcs(g.ids.length, rest)).toBe(true);
      const selfW = g.arcs.filter((a) => a.from === a.to).reduce((t, a) => t + a.weight, 0);
      const otherW = g.arcs.filter((a) => a.from !== a.to).reduce((t, a) => t + a.weight, 0);
      expect(fas.weight).toBeLessThanOrEqual(otherW / 2 + selfW + 1e-9);
      expect([...fas.order].sort((a, b) => a - b)).toEqual(g.ids.map((_, i) => i));
    }), RUNS);
  });

  it("is empty on a DAG", () => {
    fc.assert(fc.property(arbGraph(7, 16, false), (g) => {
      const dag = digraph(g.ids, g.arcs.filter((a) => a.from < a.to).map((a) => ({ id: a.id, from: g.ids[a.from], to: g.ids[a.to] })));
      expect(feedbackArcSet(dag).arcs).toEqual([]);
      expect(feedbackVertexSet(dag).nodes).toEqual([]);
    }), RUNS);
  });

  it("removing the vertex set breaks every cycle", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const removed = new Set(feedbackVertexSet(g).nodes);
      const r = closure(g, removed);
      g.ids.forEach((_, v) => { if (!removed.has(v)) expect(r[v][v]).toBe(false); });
    }), RUNS);
  });
});

describe("dominators (Cooper, Harvey and Kennedy)", () => {
  it("d dominates v exactly when removing d cuts v off from the root", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const root = 0;
      const idom = dominators(g, root);
      const reachable = reach(g, [root]);
      const dominates = (d: number, v: number): boolean => {
        for (let x = v; ; x = idom[x]) { if (x === d) return true; if (x === root) return false; }
      };
      g.ids.forEach((_, v) => {
        if (!reachable.has(v)) { expect(idom[v]).toBe(-1); return; }
        g.ids.forEach((__, d) => {
          if (d === v || !reachable.has(d)) return;
          const without = d === root ? false : (() => {
            const r = closure(g, new Set([d]));
            return v === root || r[root][v];
          })();
          expect(dominates(d, v)).toBe(d === root ? true : !without);
        });
      });
    }), RUNS);
  });

  it("counts what each node dominates", () => {
    const g = line(["r", "a", "b", "c"], [["r", "a"], ["a", "b"], ["a", "c"], ["r", "c"]]);
    expect(dominatedCount(dominators(g, 0))).toEqual([3, 1, 0, 0]);
  });
});

describe("articulation points and bridges", () => {
  it("match removal tests on the undirected graph", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const n = g.ids.length;
      const edges = g.arcs.filter((a) => a.from !== a.to).map((a) => [a.from, a.to] as [number, number]);
      const base = components(n, edges);
      const { points, bridges } = cutPoints(g);
      for (let v = 0; v < n; v++) {
        const after = components(n, edges, new Set([v]));
        const isolated = !edges.some(([a, b]) => a === v || b === v);
        expect(points.includes(v)).toBe(!isolated && after > base);
      }
      const keys = new Set(bridges.map(([a, b]) => `${a}-${b}`));
      edges.forEach(([a, b], i) => {
        const rest = edges.filter((_, j) => j !== i);
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        expect(keys.has(key)).toBe(components(n, rest) > base);
      });
    }), RUNS);
  });
});

describe("centralities", () => {
  it("Brandes betweenness matches pair-by-pair shortest path counting", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const adj = simpleAdjacency(g).map((ws, v) => ws.filter((w) => w !== v));
      const n = adj.length;
      const dist = adj.map((_, s) => hops(adj, s));
      const sigma = adj.map((_, s) => {
        const c = new Array<number>(n).fill(0);
        c[s] = 1;
        const order = adj.map((__, v) => v).filter((v) => dist[s][v] >= 0).sort((a, b) => dist[s][a] - dist[s][b]);
        for (const v of order) for (const w of adj[v]) if (dist[s][w] === dist[s][v] + 1) c[w] += c[v];
        return c;
      });
      const expected = adj.map((_, v) => {
        let total = 0;
        for (let s = 0; s < n; s++) for (let t = 0; t < n; t++) {
          if (s === t || s === v || t === v || dist[s][t] < 0 || dist[s][v] < 0 || dist[v][t] < 0) continue;
          if (dist[s][v] + dist[v][t] === dist[s][t]) total += (sigma[s][v] * sigma[v][t]) / sigma[s][t];
        }
        return total;
      });
      betweenness(g, false).forEach((x, v) => expect(x).toBeCloseTo(expected[v], 9));
    }), RUNS);
  });

  it("PageRank is a probability distribution and uniform on a cycle", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const pr = pageRank(g);
      expect(pr.reduce((t, x) => t + x, 0)).toBeCloseTo(1, 9);
      expect(pr.every((x) => x > 0)).toBe(true);
    }), RUNS);
    const ring = line(["a", "b", "c", "d"], [["a", "b"], ["b", "c"], ["c", "d"], ["d", "a"]]);
    pageRank(ring).forEach((x) => expect(x).toBeCloseTo(0.25, 9));
  });

  it("eigenvector centrality puts a star's hub first and is equal on a regular graph", () => {
    const star = line(["h", "a", "b", "c", "d"], [["h", "a"], ["h", "b"], ["c", "h"], ["d", "h"]]);
    const x = eigenvector(star);
    expect(x[0]).toBeGreaterThan(Math.max(...x.slice(1)));
    const ring = line(["a", "b", "c", "d"], [["a", "b"], ["b", "c"], ["c", "d"], ["d", "a"]]);
    eigenvector(ring).forEach((v) => expect(v).toBeCloseTo(0.5, 6));
  });

  it("harmonic closeness is 1 for a node that reaches everything in one hop and 0 for a sink", () => {
    const star = line(["h", "a", "b"], [["h", "a"], ["h", "b"]]);
    expect(harmonicCloseness(star)).toEqual([1, 0, 0]);
  });

  it("degree counts distinct neighbours, strength sums weights", () => {
    const g = line(["a", "b"], [["a", "b"], ["a", "b"], ["b", "a"]], [{ weight: 2 }, { weight: 3 }, { weight: 1 }]);
    expect(degrees(g)[0]).toEqual({ in: 1, out: 1, total: 1, strength: 6 });
  });

  it("core numbers match repeated peeling", () => {
    fc.assert(fc.property(arbGraph(8, 20), (g) => {
      const { adj } = undirected(g);
      const core = coreNumbers(g);
      for (let k = 0; k <= g.ids.length; k++) {
        const alive = new Set(adj.map((_, v) => v));
        let changed = true;
        while (changed) {
          changed = false;
          for (const v of [...alive]) if (adj[v].filter((w) => alive.has(w)).length < k) { alive.delete(v); changed = true; }
        }
        adj.forEach((_, v) => expect(core[v] >= k).toBe(alive.has(v)));
      }
    }), RUNS);
  });
});

describe("communities (Louvain)", () => {
  it("finds two cliques joined by one bridge", () => {
    const ids = ["a1", "a2", "a3", "a4", "b1", "b2", "b3", "b4"];
    const pairs: Array<[string, string]> = [];
    for (const group of [ids.slice(0, 4), ids.slice(4)]) for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push([group[i], group[j]]);
    pairs.push(["a4", "b1"]);
    const result = louvain(line(ids, pairs), 7);
    expect(result.count).toBe(2);
    expect(new Set(result.of.slice(0, 4)).size).toBe(1);
    expect(result.of[0]).not.toBe(result.of[4]);
    expect(result.modularity).toBeGreaterThan(0.35);
  });

  it("is deterministic for a seed, never worse than singletons or one block, and reports its own modularity", () => {
    fc.assert(fc.property(arbGraph(9, 22), fc.integer({ min: 1, max: 1000 }), (g, seed) => {
      const a = louvain(g, seed);
      expect(louvain(g, seed)).toEqual(a);
      expect(a.modularity).toBeCloseTo(modularity(g, a.of), 12);
      expect(a.modularity).toBeGreaterThanOrEqual(modularity(g, g.ids.map((_, i) => i)) - 1e-12);
      expect(a.modularity).toBeGreaterThanOrEqual(modularity(g, g.ids.map(() => 0)) - 1e-12);
      expect(a.modularity).toBeLessThanOrEqual(1);
      expect(Math.max(...a.of) + 1).toBe(a.count);
    }), RUNS);
  });
});

describe("max-flow and min-cut (Edmonds-Karp)", () => {
  it("the flow equals the cut, respects capacity and conservation, and equals the brute-force minimum cut", () => {
    fc.assert(fc.property(arbGraph(6, 14), (g) => {
      const n = g.ids.length;
      if (n < 2) return;
      const s = 0;
      const t = n - 1;
      const f = maxFlow(g, [s], [t]);
      const cutCap = f.cut.reduce((x, i) => x + g.arcs[i].capacity, 0);
      expect(f.value).toBeCloseTo(cutCap, 9);
      f.flow.forEach((x, i) => { expect(x).toBeGreaterThanOrEqual(-1e-9); expect(x).toBeLessThanOrEqual(g.arcs[i].capacity + 1e-9); });
      for (let v = 0; v < n; v++) {
        if (v === s || v === t) continue;
        const inflow = g.inn[v].reduce((x, a) => x + f.flow[a], 0);
        const outflow = g.out[v].reduce((x, a) => x + f.flow[a], 0);
        expect(inflow).toBeCloseTo(outflow, 9);
      }
      let best = Number.POSITIVE_INFINITY;
      for (let mask = 0; mask < 1 << n; mask++) {
        if (!(mask & (1 << s)) || mask & (1 << t)) continue;
        const cap = g.arcs.filter((a) => a.from !== a.to && mask & (1 << a.from) && !(mask & (1 << a.to))).reduce((x, a) => x + a.capacity, 0);
        best = Math.min(best, cap);
      }
      expect(f.value).toBeCloseTo(best, 9);
    }), RUNS);
  });
});

describe("critical path", () => {
  it("equals the longest path found by enumerating every path in a DAG", () => {
    fc.assert(fc.property(arbGraph(7, 16, false), (g) => {
      const n = g.ids.length;
      const arcs = g.arcs.filter((a) => a.from < a.to).map((a) => ({ from: a.from, to: a.to, length: a.delay }));
      const duration = g.ids.map((_, i) => (i * 7) % 3);
      const result = criticalPath(n, arcs, duration);
      let best = 0;
      const walk = (v: number, total: number): void => {
        best = Math.max(best, total);
        for (const a of arcs) if (a.from === v) walk(a.to, total + a.length + duration[a.to]);
      };
      for (let v = 0; v < n; v++) walk(v, duration[v]);
      expect(result.length).toBeCloseTo(best, 9);
      const along = result.path.reduce((t, v, i) => t + duration[v] + (i ? Math.max(...arcs.filter((a) => a.from === result.path[i - 1] && a.to === v).map((a) => a.length)) : 0), 0);
      expect(along).toBeCloseTo(result.length, 9);
    }), RUNS);
  });

  it("refuses a cycle", () => {
    expect(() => criticalPath(2, [{ from: 0, to: 1, length: 1 }, { from: 1, to: 0, length: 1 }])).toThrow(/DAG/);
  });
});

describe("motifs", () => {
  it("match enumeration over every node tuple", () => {
    fc.assert(fc.property(arbGraph(6, 18), (g) => {
      const n = g.ids.length;
      const e = g.ids.map(() => new Array<boolean>(n).fill(false));
      g.arcs.forEach((a) => { if (a.from !== a.to) e[a.from][a.to] = true; });
      let ffl = 0, cyc = 0, mutual = 0, bifan = 0;
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        if (a < b && e[a][b] && e[b][a]) mutual++;
        for (let c = 0; c < n; c++) {
          if (a === b || b === c || a === c) continue;
          if (e[a][b] && e[b][c] && e[a][c]) ffl++;
          if (e[a][b] && e[b][c] && e[c][a]) cyc++;
        }
      }
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = 0; c < n; c++) for (let d = c + 1; d < n; d++) {
        if (new Set([a, b, c, d]).size < 4) continue;
        if (e[a][c] && e[a][d] && e[b][c] && e[b][d]) bifan++;
      }
      const m = motifs(g);
      expect(m).toMatchObject({ feedForward: ffl, threeCycle: cyc / 3, mutual, biFan: bifan });
    }), RUNS);
  });
});

describe("reachability and blast radius", () => {
  it("matches the transitive closure, with BFS hop counts", () => {
    fc.assert(fc.property(arbGraph(), (g) => {
      const r = closure(g);
      g.ids.forEach((_, v) => {
        const down = reach(g, [v]);
        g.ids.forEach((__, w) => expect(down.has(w)).toBe(v === w || r[v][w]));
        const up = reach(g, [v], "up");
        g.ids.forEach((__, w) => expect(up.has(w)).toBe(v === w || r[w][v]));
      });
    }), RUNS);
  });

  it("stops at the hop limit", () => {
    const g = line(["a", "b", "c"], [["a", "b"], ["b", "c"]]);
    expect([...reach(g, [0], "down", 1).keys()]).toEqual([0, 1]);
  });
});

describe("seeded permutation", () => {
  it("is a permutation and repeats for a seed", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 60 }), fc.integer(), (n, seed) => {
      const p = permutation(n, seed);
      expect([...p].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
      expect(permutation(n, seed)).toEqual(p);
    }), RUNS);
  });
});
