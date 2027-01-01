"""Independent checker for Fabric1's bounded alternative search.

Use python3 scripts/verify-alternatives.py from the repository with the
locked Node packages. The reference enumerates sets, possible outcomes
and prices without relying on bit inclusion or sort order. The hand-built
research plans check projected branches against the original model,
including both protocol edits and the shared capacity.
"""
from itertools import product
from random import Random
from subprocess import check_output
import json

RUN = r"""
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {summarize,masks}=j("./src/domain/studio/merge/alternatives");
const {explore,projected}=j("./src/domain/studio/merge/search");
const {scan}=j("./src/domain/studio/merge/review");
const {reviewDrafts}=j("./src/domain/studio/merge/sample");
const {assemble}=j("./src/domain/studio/assemble");
const {example}=j("./src/domain/studio/examples");
const input=JSON.parse(readFileSync(0,"utf8"));
const results=input.map(([prices,values])=>{
  const groups=prices.map((cost,i)=>({cost,edits:["c"+(i+1)]}));
  const checks=["capacity","events"];
  const trials=masks(groups).map(x=>{
    const v=values[x.mask];
    const states=[Math.trunc(v/3),v%3];
    return {...x,...(v===9?{invalid:"empty"}:{}),
      failed:checks.filter((_,i)=>v!==9&&states[i]===1),
      unknown:checks.filter((_,i)=>v!==9&&states[i]===2)};
  });
  const s=summarize({groups,checks},trials);
  return {status:s.status,range:[s.lower,s.best],counts:[s.passed,s.failed,s.unresolved,s.invalid,s.unknown],
    scope:[s.complete,s.minimums,s.tiedComplete],
    options:s.options.map(o=>[o.mask,o.cost,o.minimal]),
    cores:s.cores.map(c=>[checks.indexOf(c.check),c.keep,c.minimal,c.reversed.slice().sort((a,b)=>a-b)])
      .sort((a,b)=>a[0]-b[0]||a[1]-b[1])};
});
const a=assemble(example("research"));
const {left,right}=reviewDrafts(a),sources=[a,left,right];
const s=await explore(sources,await scan(sources));
function fields({book}){
  const d=book.definitions.find(d=>d.id===book.root);
  const r=book.definitions.find(d=>d.id==="review");
  return [d.parts.find(p=>p.id==="data").settings.capacity,d.protocol.sync.some(x=>x.id==="assign"),
    r.parts.find(p=>p.id==="capacity").value,r.protocol.transitions.some(t=>t.on==="reopen"),book.pools[0].limit];
}
const research=s.trials.map(t=>({t,books:projected(sources,{},s.menu,t.mask).map(fields)}));
process.stdout.write(JSON.stringify({results,research}));
"""


def reference(prices, values):
    # Rows use 0 = pass, 1 = fail, 2 = unknown per check, or 9 = invalid.
    n = len(prices)
    universe = set(range(n))
    sets = {i: {k for k, d in enumerate(reversed(f"{i:0{n}b}")) if d == '1'}
            for i in range(len(values)) if values[i] != 9}
    costs = {i: sum(prices[k] for k in group) for i, group in sets.items()}
    rows = {i: divmod(values[i], 3) for i in sets}
    success = {i for i in sets if rows[i] == (0, 0)}
    failure = {i for i in sets if 1 in rows[i]}
    partial = {i for i in sets if 2 in rows[i]}
    open_rows = partial - failure
    # The smallest possible cost is obtained by accepting every open row.
    # Rejecting them all attains the highest best cost if a success exists.
    best = min((costs[i] for i in success), default=None)
    low = min((costs[i] for i in success | open_rows), default=None)
    status = "impossible" if low is None else "minimum" if low == best else "incomplete"
    options = []
    for i in sorted(success, key=lambda x: (costs[x], x)):
        smaller = {j for j in sets if sets[j] < sets[i]}
        if smaller.isdisjoint(success):
            options.append([i, costs[i], smaller.isdisjoint(open_rows)])
    cores = []
    for column in (0, 1):
        keep = {i: universe - s for i, s in sets.items()}
        for i, group in keep.items():
            smaller = {rows[j][column] for j in keep if keep[j] < group}
            if rows[i][column] != 1 or 1 in smaller:
                continue
            fixes = []
            for j, plus in keep.items():
                if group < plus and len(plus - group) == 1 and rows[j][column] == 0:
                    fixes.append(2 ** next(iter(plus - group)))
            cores.append([column, sum(2 ** k for k in group), 2 not in smaller, sorted(fixes)])
    winners = {i for i in success if costs[i] == best}
    tied = best is not None and all(costs[i] > best for i in open_rows)
    return dict(status=status, range=[low, best], scope=[not partial, len(winners), tied],
                counts=[len(success), len(failure), len(open_rows), len(values)-len(sets), len(partial)],
                cores=sorted(cores), options=options)


def verify_sources(trials):
    assert len(trials) == 16
    for result in trials:
        t = result['t']
        retained = [digit == '0' for digit in reversed(f"{t['mask']:04b}")]
        a, b, c, d = retained
        assert result['books'] == [
            [8, False, 7, False, 14],
            [8, False, 7 + c, d, 16],
            [8 + a, b, 7, False, 16],
            [8 + a, b, 7 + c, d, 16],
        ], result
        bad = (8 + a) + (7 + c) > 16
        changed = b and d
        failures = (["capacity"] if bad else []) + (["events"] if changed else [])
        if bad:
            failures.extend(["signals", "targets"])
        assert t["failed"] == failures and t["unknown"] == []
        assert t["over"] == int(bad) and t["examples"] == 6 * changed
        assert t["samples"] == 78 * bad and t["misses"] == int(bad)


def main():
    rng = Random(7911)
    # Exhaust all joint observations for two groups, including mixed
    # failures, missing evidence and choices that cannot be constructed.
    cases = [([1, 1], v) for v in product(range(10), repeat=4)]
    # Independently vary prices and sample all supported dimensions.
    for n in range(9):
        for _ in range(96):
            cases.append(([rng.randint(1, 10) for _ in range(n)],
                          [rng.randrange(10) for _ in range(2**n)]))
    output = json.loads(check_output(["node", "--input-type=module", "-e", RUN],
                                     input=json.dumps(cases).encode()))
    verify_sources(output["research"])
    choices = interactions = reverse = 0
    for case, actual in zip(cases, output["results"], strict=True):
        expected = reference(*case)
        assert actual == expected, (case, actual, expected)
        choices += len(expected["options"])
        interactions += len(expected["cores"])
        reverse += sum(len(core[-1]) for core in expected["cores"])
    print(dict(cases=len(cases), trials=sum(len(v) for _, v in cases),
               choices=choices, interactions=interactions, restorations=reverse,
               research_combinations=16, projected_models=64))


if __name__ == '__main__':
    main()
