"""Verify response equivalence by propagating observations backwards.

Requires Node 22+, npm dependencies, SymPy, NumPy and SciPy. Builds only
in-memory examples. Forward basis search and the proof checker use no
Python code. The independent oracle expands full per-mode Krylov spaces
from each reading, retaining a canonical row reduction at each depth.
"""

from collections import Counter
from fractions import Fraction
import json
from pathlib import Path
from subprocess import check_output

import numpy as np
from scipy.linalg import expm
from sympy import Matrix, Rational, diag, zeros

GENERATE = r"""
import {createJiti} from "jiti";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {assemble}=j("./src/domain/studio/assemble");
const {example}=j("./src/domain/studio/examples");
const {analyze}=j("./src/domain/studio/equivalence/model");
const {compare,path}=j("./src/domain/studio/equivalence/span");
const {checkLinks}=j("./src/domain/studio/equivalence/proof");
const {observe}=j("./src/domain/studio/equivalence/trace");
const {decimal}=j("./src/domain/studio/invariance/fraction");
let seed=19961031;
const pick=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed*n/4294967296)};
const list=(n,f)=>Array.from({length:n},(_,i)=>f(i));
const matrix=n=>list(n,()=>list(n,()=>decimal(pick(4)?0:(pick(5)-2)/2)));
function trial(p,model){
  const search=compare(p);
  const checked=checkLinks(p,search.sheets.map(s=>s.links));
  function pack(s){
    return s.results.map(r=>({same:r.fixed.map(i=>i===null),
      visits:r.first===null?null:path(s.rows,r.first)}));
  }
  const cells=checked.sheets.map(pack);
  if(JSON.stringify(cells)!==JSON.stringify(search.sheets.map(pack)))throw Error("Inconsistent verdict");
  const times=[];
  if(model)for(const i of p.sources.keys())for(const k of p.readings.keys()){
    const {trace}=observe(model,model.sheets,i,k);
    if(!trace)throw Error("No timed illustration");
    const {samples,visits,denominator,left,right,gap,separated}=trace;
    times.push({i,k,visits,denominator,left,right,gap,separated,samples:samples.filter((v,n)=>!(n%10))});
  }
  console.log(JSON.stringify({p,cells,times}));
}
for(let id=0;id<300;id++){
  const n=1+pick(4),m=id%5===0?1+pick(4):n,c=1+pick(4);
  const pair=i=>({left:i%n,right:i%m});
  const modes=list(c,i=>{
    const left=matrix(n),right=id%5===1?left:matrix(m);
    const next=list(c,k=>k).filter(j=>i!==j&&pick(2)===1);
    return {left,right,next};
  });
  trial({modes,sources:list(Math.min(n,m,2),pair),readings:list(Math.max(n,m),pair)});
}
// A directed chain where the signal crosses one new state in each regime.
// A final observation needs all handoffs, including intermediate holds.
for(let n=3;n<=12;n++){
  const modes=list(n-1,i=>{
    const mat=()=>list(n,()=>list(n,()=>decimal(0)));
    const left=mat(),right=mat();
    left[i+1][i]=decimal(1);
    return {left,right,next:i+2<n?[i+1]:[]};
  });
  trial({modes:modes.slice(0,8).map(m=>({...m,next:m.next.filter(k=>k<8)})),
    sources:[{left:0,right:0}],readings:[{left:n-1,right:n-1}]});
}
const a=assemble(example("handoff"));
const stock=["east.backlog.offset","west.backlog.offset","east.pool.offset","west.pool.offset"];
for(const gain of [1.5,4,-4,3.999,0])for(const variant of ["metered","slower",null]){
  const r=analyze(a,{sources:stock,readings:stock,settings:{"east.gain":gain},install:variant?{"east.pool":variant}:{}});
  trial(r.problem,r);
}
"""


def rates(m):
    return diag(*(Matrix([[Rational(x) for x in row] for row in m[side]])
                  for side in ["left", "right"]))


def rowspace(rows):
    reduced, pivots = Matrix.vstack(*rows).rref()
    return reduced[:len(pivots), :]


def closure(rows, a):
    powers = [rows]
    for _ in range(1, a.rows):
        powers.append(powers[-1] * a)
    return rowspace(powers)


def backward(read, rates, exits, inputs):
    # By Cayley-Hamilton, each visit needs powers 0 through dimension - 1.
    spaces = [closure(read, a) for a in rates]
    same = [[(s * x).is_zero_matrix for s in spaces] for x in inputs]
    hits = [None] * len(inputs)
    for d in range(read.cols * len(spaces) + 1):
        for i, pulse in enumerate(inputs):
            if hits[i] is None and any(not (s * pulse).is_zero_matrix for s in spaces):
                hits[i] = d
        enlarged = [closure(rowspace([s, *(spaces[j] for j in out)]), a)
                    for s, out, a in zip(spaces, exits, rates)]
        if spaces == enlarged:
            return hits, same
        spaces = enlarged
    raise AssertionError("The dual spaces must stabilize.")


def timed(trace, mats, x, y, split, pair, stats):
    z = np.asarray(x, dtype=float).ravel()
    v = np.asarray(y, dtype=float).ravel()
    visits = trace["visits"]
    raw = [np.asarray(q, dtype=float) for q in mats]
    for sample in trace["samples"]:
        state, t = z.copy(), sample["elapsed"]
        for seg in visits:
            length = max(0, min(seg["end"], t) - seg["start"])
            if length:
                state = expm(length * raw[seg["mode"]]) @ state
        l, r = state[pair["left"]], state[split + pair["right"]]
        np.testing.assert_allclose([l, r, -v @ state],
                                   [sample[key] for key in ("left", "right", "gap")],
                                   rtol=2e-10, atol=2e-11)
        stats["illustrative_samples"] += 1
    assert t == visits[-1]["end"]
    lo, hi = (int(trace["gap"][k]) for k in ("lo", "hi"))
    assert (lo > 0 or hi < 0) == trace["separated"]
    assert Fraction(lo, int(trace["denominator"])) <= Fraction(hi, int(trace["denominator"]))
    stats["illustrations"] += 1
    stats["separated"] += trace["separated"]


def verify(item, stats):
    p = item["p"]
    k = len(p["modes"][0]["left"])
    mats = list(map(rates, p["modes"]))
    exits = [m["next"] for m in p["modes"]]
    n = mats[0].rows
    xs, ys = [], []
    for pair in p["sources"]:
        x = zeros(n, 1)
        x[pair["left"]] = x[k + pair["right"]] = 1
        xs.append(x)
    for j, pair in enumerate(p["readings"]):
        y = zeros(1, n)
        y[pair["left"]], y[k + pair["right"]] = 1, -1
        ys.append(y)
        first, fixed = backward(y, mats, exits, xs)
        for i, x in enumerate(xs):
            cell = item["cells"][i][j]
            assert fixed[i] == cell["same"]
            stats["fixed"] += len(mats)
            stats["pairs"] += 1
            if first[i] is None:
                assert cell["visits"] is None
                stats["match"] += 1
                continue
            visits = cell["visits"]
            assert first[i] == len(visits) - 1
            stats["max_switches"] = max(stats["max_switches"], first[i])
            stats["switched" if first[i] else "immediate"] += 1
            trial = x
            for t, visit in enumerate(visits):
                if t:
                    assert visit["mode"] in exits[visits[t - 1]["mode"]]
                trial = mats[visit["mode"]] ** visit["power"] * trial
            assert (y * trial)[0] != 0
    for rec in item["times"]:
        i, j = rec["i"], rec["k"]
        timed(rec, mats, xs[i], ys[j], k, p["readings"][j], stats)
    stats["pairs_of_designs"] += 1


if __name__ == "__main__":
    data = check_output(["node", "--input-type=module", "-e", GENERATE],
                        cwd=Path(__file__).resolve().parents[1])
    stats = Counter()
    for line in data.splitlines():
        verify(json.loads(line), stats)
    assert stats["pairs_of_designs"] == 325 and stats["max_switches"] == 7
    assert stats["illustrations"] == 240 and stats["match"] and stats["switched"]
    print(json.dumps(stats, sort_keys=True))
