"""Rebuild installed port relations in NetworkX.

Requires npm dependencies, Node 22+ and NetworkX 3. No data from workspaces.
The oracle factors walks at a marked wire using ordinary distances on
successive induced subgraphs. It does not build a two-layer graph or use
the UI's minimum-maximum path algorithm.
"""
from collections import Counter
from itertools import product
from pathlib import Path
import json
import subprocess

import networkx as nx

SAMPLE = """
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {EXAMPLES}=j("./src/domain/studio/examples");
const {indexStructure}=j("./src/domain/studio/structure/tree");
const {studyPorts}=j("./src/domain/studio/ports/study");
const cases=[];
for(const e of EXAMPLES){
  const a=assemble(e.build());
  const raw={id:e.id,nodes:Object.fromEntries([...a.variables].map(([p,n])=>[p,n.part.kind])),
    edges:a.wires.map(w=>[w.source,w.target,w.kind]),
    owners:Object.fromEntries([...(a.sharing?.members??[])].map(([key,b])=>[key,b.owner])),
    cases:[]};
  for(const dir of ["wiring","influence"]){
    const x=indexStructure(a,dir);
    for(const [focus,s] of a.scopes){
      if(!s.ports.length)continue;
      const claims=[];
      let scope=focus;
      while(true){
        const v=studyPorts(x,scope,{focus});
        const proof=[];
        for(const row of v.table)for(const q of row){
          const r=studyPorts(x,scope,{focus,fromPort:q.from,toPort:q.to});
          proof.push(r.trace?[r.trace.inner,r.trace.outer].map(t=>t.steps.map(h=>h.rank)):null);
        }
        claims.push({scope,proof,bindings:v.ports.map(p=>p.effective),matrix:v.table.flat().map(
          p=>[p.resolved,p.same,p.inside,p.level])});
        if(!scope)break;
        scope=scope.split(".").slice(0,-1).join(".");
      }
      raw.cases.push({dir,focus,ports:s.ports,claims});
    }
  }
  cases.push(raw);
}
process.stdout.write(JSON.stringify(cases));
"""


def collect():
    p = subprocess.run(["node", "--input-type=module", "-"], input=SAMPLE, text=True,
                       cwd=Path(__file__).resolve().parents[1], capture_output=True, check=False)
    if p.returncode:
        raise RuntimeError(p.stderr)
    return json.loads(p.stdout)


def within(child, root):
    return not root or root == child or child.startswith(root + ".")


def graph(raw, direction):
    g = nx.MultiDiGraph()
    g.add_nodes_from(raw["nodes"])
    for rank, (a, b, kind) in enumerate(raw["edges"]):
        if kind == "material" and direction == "influence":
            kinds = raw["nodes"][a], raw["nodes"][b]
            if "cloud" in kinds:
                continue
            if kinds[0] == "stock":
                a, b = b, a
        g.add_edge(a, b, key=rank)
    return g


def pins(raw, case):
    for p in case["ports"]:
        ref = ".".join(filter(None, [case["focus"], p["binds"]]))
        yield raw["owners"].get(ref, ref) if p["kind"] in ("inflow", "outflow") else ref


def check_case(raw, g, case, stats):
    focus = case["focus"]
    nodes = list(pins(raw, case))
    local, indirect = {}, {}
    for level, doc in enumerate(case["claims"]):
        scope = doc["scope"]
        assert scope == (focus if not level else ".".join(focus.split(".")[:-level]))
        assert doc["bindings"] == nodes
        h = g.subgraph(n for n in g if within(n, scope)).copy()
        edges = {r: (a, b) for a, b, r in h.edges(keys=True)}
        host = {r for r, (a, b) in edges.items() if not (within(a, focus) and within(b, focus))}
        marked = host if level else set(edges)
        sources = set(nodes) & set(h)
        forward = {n: nx.single_source_shortest_path_length(h, n) for n in sources}
        rev = h.reverse(copy=False)
        reverse = {n: nx.single_source_shortest_path_length(rev, n) for n in sources}
        for a, b in product(sources, repeat=2):
            cost = min((forward[a][u] + 1 + reverse[b][v] for r in marked
                        for u, v in [edges[r]] if u in forward[a] and v in reverse[b]), default=0)
            if not level:
                local[a, b] = cost
            elif cost:
                indirect.setdefault((a, b), (level, cost))
        assert len(doc["matrix"]) == len(nodes)**2 == len(doc["proof"])
        for j, (a, b) in enumerate(product(nodes, repeat=2)):
            resolved = a in sources and b in sources
            k, outer = indirect.get((a, b), (None, 0))
            inner = local.get((a, b), 0)
            expected = [resolved, a == b, bool(inner), k]
            assert doc["matrix"][j] == expected, (raw["id"], scope, focus, a, b, expected, doc["matrix"][j])
            stats["pairs"] += 1
            proof = doc["proof"][j]
            if not resolved:
                assert proof is None
                stats["unresolved"] += 1
                continue
            if a == b:
                stats["same_binding"] += 1
            for i, length in enumerate([inner, outer]):
                path = proof[i]
                assert len(path) == length
                if length:
                    assert edges[path[0]][0] == a and edges[path[-1]][1] == b
                    assert all(edges[u][1] == edges[v][0] for u, v in zip(path, path[1:]))
                    assert bool(host.intersection(path)) == bool(i)
                    width = case["claims"][k if i else 0]["scope"]
                    assert all(within(p, width) for r in path for p in edges[r])
                    stats["host_paths" if i else "local_paths"] += 1
                    stats["wires"] += length
                    if i:
                        stats["furthest"] = max(stats["furthest"], k)
        stats["matrices"] += 1
    assert case["claims"][-1]["scope"] == ""


def verify(records):
    stats = Counter(examples=len(records))
    for raw in records:
        graphs = {d: graph(raw, d) for d in ("wiring", "influence")}
        for case in raw["cases"]:
            check_case(raw, graphs[case["dir"]], case, stats)
    return dict(stats)


if __name__ == "__main__":
    print(json.dumps(verify(collect())))
