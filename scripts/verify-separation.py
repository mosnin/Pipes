"""Compare route counts and every wire classification to fresh flow solves.

Run python3 scripts/verify-separation.py from a checkout with npm dependencies
and NetworkX >=3.4. The examples and synthetic cases use no credentials.
"""
from collections import Counter
import json
from pathlib import Path
from itertools import combinations
import subprocess

import networkx as nx
from networkx.algorithms.flow import preflow_push

EXTRACT = """
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {EXAMPLES}=j("./src/domain/studio/examples");
const {indexStructure}=j("./src/domain/studio/structure/tree");
const {separate,verifySeparation}=j("./src/domain/studio/separation/flow");
const {analyzeRoutes}=j("./src/domain/studio/separation/study");
const records=[];
function record(id,n,edges,start,end,solution,study){
  const {routes,near,far,always,sometimes,never,choose,pairs}=solution;
  const check=c=>verifySeparation(edges,start,end,routes,c);
  if(!check(near)||!check(far))throw Error("Path packing mismatch");
  for(const e of edges){
    const {including,omitting}=choose(e.rank);
    if((including&&!check(including))||(omitting&&!check(omitting)))throw Error("Wire certificate failed");
  }
  records.push({id,n,edges:edges.map(e=>[e.rank,e.from,e.to]),start,end,routes,
      near,far,always,sometimes,never,study,partners:never.map(k=>[k,pairs.partners(k)]),pivots:pairs.pivots.map(pairs.row)});
}
for(const e of EXAMPLES){
  const a=assemble(e.build());
  for(const direction of ["influence","wiring"]){
    const x=indexStructure(a,direction);
    const pool=x.items.filter(t=>t.id>0&&t.variables>0);
    const pairs=[];
    const top=pool.filter(t=>t.depth===1);
    for(const from of top)for(const to of top)if(from!==to)pairs.push([from.path,to.path]);
    const chosen=pairs.length?pairs.slice(0,20):x.edges.filter(t=>t.from!==t.to).slice(0,1)
      .map(t=>[x.items[t.from].path,x.items[t.to].path]);
    if(!chosen.length){
      const terminals=[...a.variables.keys()];
      if(terminals.length<2)continue;
      chosen.push([terminals[0],terminals.at(-1)]);
    }
    let best;
    for(const [focus,to] of chosen){
      const r=analyzeRoutes(x,"",{focus,to});
      if(!best||r.count>best.count)best=r;
    }
    const r=best;
    record(e.id+"-"+direction,x.items.length,r.edges,r.starts,r.ends,r.analysis,{
      from:r.from.path,to:r.to.path,items:x.items.map(n=>n.path),types:x.items.map(n=>n.kind),
      direction,raw:a.wires.map((w,k)=>[k,w.source,w.target,w.kind])});
  }
}
// Seeded directed multigraphs with cycles, self loops, repeated endpoints,
// zero connectivity, and more than one allowed terminal on each side.
let seed=89932291;
function number(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296);}
for(let k=0;k<384;k++){
  const n=4+number(13),edges=Array.from({length:number(30)+2},(_,rank)=>({rank,from:number(n),to:number(n)}));
  const start=k%2?[0,1]:[0],end=k%3?[n-1,n-2]:[n-1];
  record("random-"+k,n,edges,start,end,separate(n,edges,start,end));
}
process.stdout.write(JSON.stringify(records));
"""


def study(row):
    info = row["study"]
    names, kinds = info["items"], info["types"]
    index = {p: n for n, p in enumerate(names)}

    def terminals(path):
        return [i for i, p in enumerate(names)
                if kinds[i] != "system" and (p == path or p.startswith(path + "."))]

    assert row["start"] == terminals(info["from"])
    assert row["end"] == terminals(info["to"])
    edges = []
    for idx, source, target, kind in info["raw"]:
        a, b = index[source], index[target]
        if info["direction"] == "influence" and kind == "material":
            if "cloud" in [kinds[a], kinds[b]]:
                continue
            if kinds[a] == "stock":
                a, b = b, a
        edges.append([idx, a, b])
    assert row["edges"] == edges


def verify(row):
    if "study" in row:
        study(row)
    edges = {key: (s, t) for key, s, t in row["edges"]}
    starts, ends = set(row["start"]), set(row["end"])
    n = row["n"]
    graph = nx.DiGraph()
    graph.add_nodes_from(range(n+2))
    for (a, b), count in Counter(edges.values()).items():
        graph.add_edge(a, b, capacity=count)
    for a in starts:
        graph.add_edge(n, a, capacity=len(edges)+2)
    for b in ends:
        graph.add_edge(b, n+1, capacity=len(edges)+2)

    def optimum():
        return nx.minimum_cut_value(graph, n, n+1, flow_func=preflow_push)

    k = optimum()
    assert k == len(row["routes"])
    used = set()
    for path in row["routes"]:
        assert edges[path[0]][0] in starts and edges[path[-1]][1] in ends
        assert all(edges[a][1] == edges[b][0] for a, b in zip(path, path[1:]))
        assert len(set(path)) == len(path) and not used.intersection(path)
        used.update(path)
    for key in ("near", "far"):
        cut = row[key]
        left = set(cut["side"])
        assert starts <= left and not ends.intersection(left)
        crossing = [i for i, (s, t) in edges.items() if s in left and t not in left]
        assert crossing == cut["crossing"] and len(crossing) == k
    # Unit decrease helps iff a minimum cut contains that wire.
    # Unit increase hurts iff every minimum cut contains it.
    predicted = {"always": [], "sometimes": [], "never": []}
    for idx, (a, b) in edges.items():
        edge = graph[a][b]
        old = edge["capacity"]
        edge["capacity"] = old - 1
        cheaper = optimum()
        edge["capacity"] = old + 1
        dearer = optimum()
        edge["capacity"] = old
        assert cheaper in (k-1, k) and dearer in (k, k+1)
        status = "always" if dearer > k else "sometimes" if cheaper < k else "never"
        predicted[status].append(idx)
    for key, ids in predicted.items():
        assert row[key] == ids, (row["id"], key, ids, row[key])
    match = {i: set() for i in predicted["never"]}
    checks = 0
    for first, second in combinations(match, 2):
        (a, b), (c, d) = edges[first], edges[second]
        graph[a][b]["capacity"] -= 1
        graph[c][d]["capacity"] -= 1
        if optimum() < k:
            match[first].add(second)
            match[second].add(first)
        graph[a][b]["capacity"] += 1
        graph[c][d]["capacity"] += 1
        checks += 1
    assert {a: set(b) for a, b in row["partners"]} == match, row["id"]
    distinct = sum(map(len, match.values()))//2
    assert sum(h["count"] for h in row["pivots"]) == distinct
    processed = set()
    for x in row["pivots"]:
        remaining = match[x["rank"]] - processed
        assert x["count"] == len(remaining)
        assert (x.get("first") in remaining) == bool(remaining)
        processed.add(x["rank"])
    return Counter(routes=k, wires=len(edges), solves=1+2*len(edges)+checks, pairs=checks, critical_pairs=distinct,
                   **{kind: len(ids) for kind, ids in predicted.items()})


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run without -O to enable verification.")
    extraction = subprocess.run(["node", "--input-type=module", "-"], input=EXTRACT,
                                text=True, cwd=Path(__file__).resolve().parents[1], capture_output=True)
    if extraction.returncode:
        raise RuntimeError(extraction.stderr)
    cases = json.loads(extraction.stdout)
    totals = Counter()
    for case in cases:
        totals.update(verify(case))
    print(json.dumps(dict(cases=len(cases), assemblies=sum("study" in x for x in cases),
                          **totals), sort_keys=True))
