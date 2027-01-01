"""Cross-check directed work traces using explicit simple paths.

Requires Node, npm dependencies and NetworkX. All simple directed graphs
on four vertices plus seeded larger examples. No workspace access.
"""
from collections import Counter
from itertools import permutations
import json
import subprocess
import networkx as nx

CASES = r"""
import {createJiti} from "jiti";
const j = createJiti(process.cwd()+"/index.js",{fsCache:false});
const {trace,dependencies,pathAt}=await j.import("./src/domain/cloud/lineage/trace.ts");
let x=1196009;
function random(n){x=(Math.imul(1664525,x)+1013904223)>>>0;return x%n}
function trial(n,base,flip){
 const nodes=Array.from({length:n},(_,id)=>({key:"r"+id}));
 const links=base.map(([a,b])=>({from:"r"+b,to:"r"+a,relation:"uses"}));
 const graph={nodes,links};
 const direction=flip?"origins":"impact";
 const run=hidden=>trace(graph,"r0",direction,hidden.map(id=>"r"+id));
 const t=run([]);
 const keep=t.rows.map(row=>row.id).filter(()=>random(3)===0).slice(0,3);
 function describe(t){
   return t.rows.map(({id,status,now,shortest,loss,prior})=>{
    const paths=[];
    for(let i=1n;i<=BigInt(shortest);i++){
     paths.push(pathAt(t,id,i).map(p=>[p.id,Number(p.required)]));
    }
    return {id,status,now,loss,prior,paths,drop:dependencies(t,id)};
   });
 }
 console.log(JSON.stringify({n,base,flip,keep,first:describe(t),second:keep.length?describe(run(keep)):null}));
}
for(let mask=0;mask<4096;mask++){
 let bit=1,base=[];
 for(let a=0;a<4;a++)for(let b=0;b<4;b++)if(a!==b){
   if(mask&bit)base.push([a,b]);
   bit<<=1;
 }
 trial(4,base,false);
}
for(let seed=0;seed<384;seed++){
 const base=[],n=5+random(5),p=15+random(28);
 for(let a=0;a<n;a++)for(let b=0;b<n;b++)if(a!==b&&random(100)<p)base.push([a,b]);
 trial(n,base,seed%2===0);
}
"""

def paths(graph):
    return {v: list(nx.all_simple_paths(graph, 0, v)) for v in nx.descendants(graph, 0)}

def shortest(ordered):
    if not ordered:
        return []
    d = min(map(len, ordered))
    return sorted((v for v in ordered if len(v) == d), key=lambda p: p[::-1])

def check(graph, rows, before, hidden, stats):
    local = graph.copy()
    local.remove_nodes_from(hidden)
    after = paths(local)
    assert {r["id"] for r in rows} == set(before)
    for r in rows:
        k = r["id"]
        old = shortest(before[k])
        current = after.get(k, [])
        short = shortest(current)
        if not short:
            status = "hidden" if k in hidden else "lost"
        elif len(short[0]) > len(old[0]):
            status = "longer"
        elif len(short) < len(old):
            status = "fewer"
        else:
            status = "same"
        assert r["status"] == status
        assert r["now"] == (len(short[0])-1 if short else -1)
        must = [v for v in current[0] if all(v in seq for seq in current)] if current else []
        drop = {v for v, routes in after.items() if v != k and all(k in p for p in routes)}
        assert r["prior"] == (must[-2] if current else -1)
        assert r["loss"] == len(drop) and set(r["drop"]) == drop
        assert r["paths"] == [[[v, int(v in must)] for v in seq] for seq in short]
        stats["records"] += 1
        stats["simple_paths"] += len(current)
        stats["ranked"] += len(short)
        stats[status] += 1
    stats["reviews"] += 1

def main():
    rows = subprocess.check_output(["node", "--input-type=module", "-e", CASES]).splitlines()
    all_edges = list(permutations(range(4), 2))
    stats = Counter()
    for mask, raw in enumerate(rows):
        case = json.loads(raw)
        graph = nx.DiGraph()
        graph.add_nodes_from(range(case["n"]))
        if mask < 4096:
            assert case["base"] == [list(edge) for j, edge in enumerate(all_edges) if mask & (1 << j)]
        graph.add_edges_from(case["base"])
        if case["flip"]:
            graph = graph.reverse()
        before = paths(graph)
        check(graph, case["first"], before, [], stats)
        if case["second"] is not None:
            check(graph, case["second"], before, case["keep"], stats)
        stats["graphs"] += 1
    assert stats["graphs"] == 4480
    assert all(stats[s] for s in ["fewer", "lost", "longer", "hidden"])
    print(json.dumps(stats, sort_keys=True))

if __name__ == "__main__":
    main()
