import { compile, type Compiled } from "./compile";
import { evaluate } from "./expr";
import { findLoops, type Loop } from "./loops";
import { hashDraw, tableLookup, type SimulationResult } from "./simulate";
import type { Polarity, SystemGraph } from "./types";

/**
 * Loop dominance, after the "loops that matter" method: at each step, a link's
 * score is how much of the change in its target came through it, signed by its
 * polarity; a loop's score is the product of its links' scores; and its share
 * is its score over the sum of every loop's absolute score. Averaged over
 * windows, the loop with the largest share is the dominant one, and a change
 * in that loop between windows is a shift in dominance.
 */

export type DominanceWindow = { start: number; end: number; shares: Record<string, number>; dominant: string | null };
export type DominancePhase = { start: number; end: number; loop: string; label: string; polarity: Loop["polarity"] };
export type Dominance = { windows: DominanceWindow[]; phases: DominancePhase[] };

/** The value a node's equation gives when one input is read at step k+1 and the rest at step k. */
function partial(c: Compiled, run: SimulationResult, target: string, moved: string, k: number, seed: number, nodeIndex: Map<string, number>): number {
  const reads = c.reads.get(target)!;
  const value = (name: string, step: number) => {
    const edge = reads.get(name);
    if (edge && run.delayed[edge] && c.delays.find((d) => d.edgeId === edge)?.kind === "information") return run.delayed[edge][step];
    return run.series[name]?.[step] ?? Number.NaN;
  };
  let v = evaluate(c.equations.get(target)!, {
    time: run.times[k],
    dt: run.dt,
    get: (name) => value(name, name === moved ? k + 1 : k),
    draw: (j) => hashDraw(seed, nodeIndex.get(target) ?? 0, k, j)
  });
  const table = c.tables.get(target);
  if (table) v = tableLookup(table, v);
  if (c.uniflows.has(target)) v = Math.max(0, v);
  return v;
}

/** Signs links drawn without a polarity, from how their target's equation responds during the run. */
export function inferPolarities(graph: SystemGraph, run: SimulationResult): Record<string, Polarity> {
  const { compiled: c } = compile(graph);
  if (!c || !run.times.length) return {};
  const nodeIndex = new Map(c.graph.nodes.map((n, i) => [n.id, i]));
  const out: Record<string, Polarity> = {};
  const samples = [0, Math.floor(run.times.length / 4), Math.floor(run.times.length / 2), run.times.length - 1].filter((k, i, all) => all.indexOf(k) === i);
  for (const e of c.graph.edges) {
    if (e.kind !== "information" || (e.polarity && e.polarity !== "?") || !c.equations.has(e.to)) continue;
    let sign = 0;
    for (const k of samples) {
      const base = run.series[e.from]?.[k];
      if (base === undefined || !Number.isFinite(base)) continue;
      const h = Math.max(Math.abs(base) * 1e-4, 1e-6);
      const reads = c.reads.get(e.to)!;
      const at = (bump: number) => {
        let v = evaluate(c.equations.get(e.to)!, {
          time: run.times[k],
          dt: run.dt,
          get: (name) => (name === e.from ? base + bump : reads.get(name) && run.delayed[reads.get(name)!] ? run.delayed[reads.get(name)!][k] : (run.series[name]?.[k] ?? Number.NaN)),
          draw: (j) => hashDraw(graph.seed, nodeIndex.get(e.to) ?? 0, k, j)
        });
        const table = c.tables.get(e.to);
        if (table) v = tableLookup(table, v);
        return v;
      };
      const d = at(h) - at(-h);
      if (Number.isFinite(d) && Math.abs(d) > 1e-12) {
        sign = Math.sign(d);
        break;
      }
    }
    if (sign) out[e.id] = sign > 0 ? "+" : "-";
  }
  return out;
}

export function loopDominance(graph: SystemGraph, run: SimulationResult, loops: Loop[], windows = 12): Dominance {
  const { compiled: c } = compile(graph);
  const n = run.times.length;
  if (!c || n < 3 || !loops.length) return { windows: [], phases: [] };
  const nodeIndex = new Map(c.graph.nodes.map((x, i) => [x.id, i]));
  const edges = new Map(c.graph.edges.map((e) => [e.id, e]));
  const materialDelay = new Set(c.delays.filter((d) => d.kind === "material").map((d) => d.edgeId));

  const delivered = (stock: string, k: number) => {
    let net = 0;
    for (const f of c.inflows.get(stock) ?? []) net += materialDelay.has(f.edgeId) ? run.delayed[f.edgeId][k] : run.series[f.flow][k];
    for (const f of c.outflows.get(stock) ?? []) net -= run.series[f][k];
    return net;
  };

  // Score of one link at step k (from k to k+1).
  const linkScore = (linkId: string, k: number): number => {
    const e = edges.get(linkId);
    if (!e) return 0;
    if (e.kind === "material") {
      const outflow = c.stocks.includes(e.from);
      const stock = outflow ? e.from : e.to;
      const flow = outflow ? e.to : e.from;
      const sign = outflow ? -1 : 1;
      const fk = !outflow && materialDelay.has(e.id) ? run.delayed[e.id] : run.series[flow];
      const dNet = delivered(stock, k + 1) - delivered(stock, k);
      const dF = fk[k + 1] - fk[k];
      if (!dNet || !Number.isFinite(dNet)) return 0;
      return sign * Math.abs(dF / dNet);
    }
    const z = run.series[e.to];
    const x = e.delay && run.delayed[e.id] ? run.delayed[e.id] : run.series[e.from];
    if (!z || !x || !c.equations.has(e.to)) return 0;
    const dz = z[k + 1] - z[k];
    const dx = x[k + 1] - x[k];
    if (!dz || !dx || !Number.isFinite(dz)) return 0;
    const dxz = partial(c, run, e.to, e.from, k, graph.seed, nodeIndex) - z[k];
    return Math.abs(dxz / dz) * Math.sign(dxz / dx);
  };

  const perStep: Array<Record<string, number>> = [];
  for (let k = 0; k < n - 1; k++) {
    const scores: Record<string, number> = {};
    let total = 0;
    for (const loop of loops) {
      let s = 1;
      for (const l of loop.links) s *= linkScore(l, k);
      scores[loop.id] = Number.isFinite(s) ? s : 0;
      total += Math.abs(scores[loop.id]);
    }
    if (total > 0) {
      for (const id in scores) scores[id] /= total;
      perStep.push(scores);
    } else perStep.push({});
  }

  const size = Math.max(1, Math.ceil((n - 1) / windows));
  const out: DominanceWindow[] = [];
  for (let w = 0; w * size < n - 1; w++) {
    const from = w * size;
    const to = Math.min(n - 1, from + size);
    const sum: Record<string, number> = {};
    let counted = 0;
    for (let k = from; k < to; k++) {
      if (!Object.keys(perStep[k]).length) continue;
      counted++;
      for (const [id, v] of Object.entries(perStep[k])) sum[id] = (sum[id] ?? 0) + v;
    }
    const shares: Record<string, number> = {};
    for (const loop of loops) shares[loop.id] = counted ? +((sum[loop.id] ?? 0) / counted).toFixed(4) : 0;
    const best = loops.reduce<Loop | null>((acc, l) => (Math.abs(shares[l.id]) > (acc ? Math.abs(shares[acc.id]) : 0) ? l : acc), null);
    out.push({ start: run.times[from], end: run.times[to], shares, dominant: best && Math.abs(shares[best.id]) > 0 ? best.id : null });
  }

  const phases: DominancePhase[] = [];
  for (const w of out) {
    if (!w.dominant) continue;
    const loop = loops.find((l) => l.id === w.dominant)!;
    const last = phases[phases.length - 1];
    if (last && last.loop === w.dominant && last.end === w.start) last.end = w.end;
    else phases.push({ start: w.start, end: w.end, loop: loop.id, label: loop.label, polarity: loop.polarity });
  }
  return { windows: out, phases };
}

export function loopsWithInference(graph: SystemGraph, run: SimulationResult) {
  return findLoops(graph, inferPolarities(graph, run));
}
