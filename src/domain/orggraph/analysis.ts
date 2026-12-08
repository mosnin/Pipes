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
  feedbackArcSet,
  feedbackLoops,
  feedbackVertexSet,
  harmonicCloseness,
  louvain,
  maxFlow,
  motifs,
  pageRank,
  reach,
  stronglyConnected,
  weaklyConnected,
  type Digraph
} from "@/domain/graph";
import { owner, planLevel, type LevelView, type OrgGraph, type OrgNode, type PlanLevel, type ViewEdge } from "./model";

export const ANALYSIS_SEED = 20261208;

export type NodeMetrics = {
  id: string;
  degree: { in: number; out: number; total: number; strength: number };
  betweenness: number;
  pageRank: number;
  eigenvector: number;
  closeness: number;
  core: number;
  community: number;
  articulation: boolean;
  /** Nodes reached downstream (blast radius), itself excluded. */
  downstream: number;
  /** Nodes it depends on upstream, itself excluded. */
  upstream: number;
  feedForward: number;
  planLevel: PlanLevel;
  /** The top-level product or team that holds it. */
  owner: string;
};

export type NamedLoop = {
  /** R1, B2, U3 (unsigned): numbered by strength within each polarity. */
  name: string;
  polarity: "R" | "B" | "?";
  nodes: string[];
  edges: string[];
  /** Sum of hop delays, days. */
  delay: number;
  /** The smallest hop volume per week. */
  strength: number;
  /** Hops with a delay, by edge id. */
  delayed: string[];
  /** The edge the feedback arc set heuristic would cut on this loop, if any. */
  breakAt?: string;
};

export type OrgAnalysis = {
  graph: Digraph;
  nodes: OrgNode[];
  edges: ViewEdge[];
  byId: Map<string, OrgNode>;
  metrics: NodeMetrics[];
  loops: NamedLoop[];
  loopsTruncated: boolean;
  feedbackArcs: string[];
  feedbackNodes: string[];
  order: string[];
  bridges: Array<[string, string]>;
  communities: { count: number; modularity: number; of: number[] };
  critical: { length: number; nodes: string[] };
  motifs: { feedForward: number; biFan: number; threeCycle: number; mutual: number };
  components: number;
};

/** The arc weight every analysis uses: the edge's weekly volume, at least a small floor so declared but quiet wires still count. */
export function edgeWeight(e: ViewEdge): number {
  return Math.max(0.5, e.volume);
}

export function toDigraph(nodes: readonly OrgNode[], edges: readonly ViewEdge[]): Digraph {
  return digraph(
    nodes.map((n) => n.id),
    edges.map((e) => ({ id: e.id, from: e.from, to: e.to, weight: edgeWeight(e), sign: e.polarity === "+" ? 1 : e.polarity === "-" ? -1 : 0, delay: e.delay ?? 0, capacity: e.capacity ?? edgeWeight(e) }))
  );
}

/**
 * Every analysis the map draws, computed once per level view. Pure and
 * deterministic: the same view gives the same numbers, names and order.
 */
export function analyze(full: OrgGraph, view: LevelView): OrgAnalysis {
  const g = toDigraph(view.nodes, view.edges);
  const fullById = new Map(full.nodes.map((n) => [n.id, n]));
  const n = g.ids.length;
  const deg = degrees(g);
  const bc = betweenness(g);
  const pr = pageRank(g);
  const ev = eigenvector(g);
  const hc = harmonicCloseness(g);
  const core = coreNumbers(g);
  const comm = louvain(g, ANALYSIS_SEED);
  const cuts = cutPoints(g);
  const mot = motifs(g);
  const fas = feedbackArcSet(g);
  const fvs = feedbackVertexSet(g);
  const scc = stronglyConnected(g);
  const cond = condensation(g, scc);
  const cp = criticalPath(cond.size, cond.arcs.map((a) => ({ from: a.from, to: a.to, length: a.delay })));
  const fasSet = new Set(fas.arcs);

  const { loops: raw, truncated } = feedbackLoops(g, { cap: 400, maxLength: 12 });
  const counters = { R: 0, B: 0, "?": 0 };
  const loops: NamedLoop[] = [...raw]
    .sort((a, b) => (a.polarity === "?" ? 1 : 0) - (b.polarity === "?" ? 1 : 0) || b.strength - a.strength || a.nodes.length - b.nodes.length || a.nodes.join(",").localeCompare(b.nodes.join(",")))
    .map((loop) => {
      const name = `${loop.polarity === "?" ? "U" : loop.polarity}${++counters[loop.polarity]}`;
      const breakArc = loop.arcs.find((a) => fasSet.has(a));
      return {
        name,
        polarity: loop.polarity,
        nodes: loop.nodes.map((v) => g.ids[v]),
        edges: loop.arcs.map((a) => g.arcs[a].id),
        delay: loop.delay,
        strength: loop.strength,
        delayed: loop.arcs.filter((a) => g.arcs[a].delay > 0).map((a) => g.arcs[a].id),
        breakAt: breakArc === undefined ? undefined : g.arcs[breakArc].id
      };
    });

  const metrics: NodeMetrics[] = view.nodes.map((node, v) => ({
    id: node.id,
    degree: deg[v],
    betweenness: bc[v],
    pageRank: pr[v],
    eigenvector: ev[v],
    closeness: hc[v],
    core: core[v],
    community: comm.of[v],
    articulation: cuts.points.includes(v),
    downstream: reach(g, [v]).size - 1,
    upstream: reach(g, [v], "up").size - 1,
    feedForward: mot.perNode[v],
    planLevel: planLevel(node.vsm),
    owner: owner(fullById, node.id)
  }));

  return {
    graph: g,
    nodes: view.nodes,
    edges: view.edges,
    byId: new Map(view.nodes.map((x) => [x.id, x])),
    metrics,
    loops,
    loopsTruncated: truncated,
    feedbackArcs: fas.arcs.map((a) => g.arcs[a].id),
    feedbackNodes: fvs.nodes.map((v) => g.ids[v]),
    order: fas.order.map((v) => g.ids[v]),
    bridges: cuts.bridges.map(([a, b]) => [g.ids[a], g.ids[b]]),
    communities: { count: comm.count, modularity: comm.modularity, of: comm.of },
    critical: { length: cp.length, nodes: cp.path.flatMap((c) => scc.components[c].map((v) => g.ids[v])) },
    motifs: { feedForward: mot.feedForward, biFan: mot.biFan, threeCycle: mot.threeCycle, mutual: mot.mutual },
    components: weaklyConnected(g).length
  };
}

/** Dominator tree from `root` with how much each node gates. */
export function gates(a: OrgAnalysis, root: string): { idom: number[]; dominated: number[] } {
  const r = a.graph.index.get(root);
  if (r === undefined) return { idom: a.graph.ids.map(() => -1), dominated: a.graph.ids.map(() => 0) };
  const idom = dominators(a.graph, r);
  return { idom, dominated: dominatedCount(idom) };
}

/** Max-flow between two sets of node ids. */
export function bottleneck(a: OrgAnalysis, sources: readonly string[], sinks: readonly string[]) {
  const idx = (ids: readonly string[]) => ids.map((id) => a.graph.index.get(id)).filter((v): v is number => v !== undefined);
  const f = maxFlow(a.graph, idx(sources), idx(sinks));
  return { value: f.value, cut: f.cut.map((i) => a.graph.arcs[i].id), flow: new Map(f.flow.map((x, i) => [a.graph.arcs[i].id, x])) };
}

/** Nodes reached from `id` downstream, by hop count. */
export function blastRadius(a: OrgAnalysis, id: string): Array<{ id: string; hops: number }> {
  const v = a.graph.index.get(id);
  if (v === undefined) return [];
  return [...reach(a.graph, [v])].filter(([w]) => w !== v).map(([w, hops]) => ({ id: a.graph.ids[w], hops })).sort((x, y) => x.hops - y.hops || x.id.localeCompare(y.id));
}
