#!/usr/bin/env python3
"""Compare Fabric1 startup plans against direct assignments and sensor sets.

Run from the project root with dependencies installed. No service needed.
No partition enumeration, bit-pair pricing or chain reduction in this oracle.
"""
import itertools as it
import json
import random
import subprocess

BRIDGE = """
import {createJiti} from "jiti";
import {readFileSync} from "node:fs";
const j=createJiti(import.meta.url,{alias:{"@":process.cwd()+"/src"}});
const {solve}=j("./src/domain/studio/wiring/fallback");
for (const v of JSON.parse(readFileSync(0,"utf8")))console.log(JSON.stringify(solve(...v)));
"""


def check(case, result):
    n, rows, sensors, budget = case
    candidates = [[i for i, row in enumerate(rows) if row["loss"][c] is not None] for c in range(n)]
    feasible = []
    count = 0
    for size in range(len(sensors) + 1):
        for subset in it.combinations(range(len(sensors)), size):
            cost = sum(sensors[j]["cost"] for j in subset)
            pairs = [(a, b) for a, b in it.combinations(range(n), 2)
                     if all(abs(sensors[j]["values"][a] - sensors[j]["values"][b])
                            <= 2 * sensors[j]["tolerance"] for j in subset)]
            for ranks in it.product(*candidates):
                count += 1
                if any(ranks[a] != ranks[b] for a, b in pairs):
                    continue
                loss = max(rows[k]["loss"][i] for i, k in enumerate(ranks))
                feasible.append((len(set(ranks)), cost, size, loss))
    for k, level in enumerate(result["levels"], start=1):
        values = [v for v in feasible if v[0] <= k]
        assert level["lowestCost"] == min((v[1] for v in values), default=None)
        usable = [v for v in values if v[1] <= budget["budget"]]
        choice = level["best"]
        if not usable:
            assert choice is None
            continue
        score = (len(choice["use"]), choice["cost"], len(choice["inputs"]), choice["loss"])
        key = (lambda x: x) if budget["priority"] == "fewest" else (lambda x: (x[3], *x[:3]))
        assert score == min(usable, key=key), (case, result, min(usable, key=key))
        assert choice["use"] == sorted(set(choice["ranks"]))
        assert choice["cost"] == sum(sensors[j]["cost"] for j in choice["inputs"])
        assert choice["loss"] == max(rows[r]["loss"][i] for i, r in enumerate(choice["ranks"]))
        for a, b in it.combinations(range(n), 2):
            if choice["ranks"][a] != choice["ranks"][b]:
                assert any(abs(sensors[j]["values"][a] - sensors[j]["values"][b])
                           > 2 * sensors[j]["tolerance"] for j in choice["inputs"])
    assert result["chosen"] == result["levels"][budget["layouts"] - 1]["best"]
    if result["chosen"]:
        expect = "ready"
    elif not all(candidates):
        expect = "uncovered"
    elif not feasible:
        expect = "ambiguous"
    elif min(v[0] for v in feasible) > budget["layouts"]:
        expect = "layouts"
    else:
        expect = "budget"
    assert result["status"] == expect
    return count


def experiment(r):
    n = r.randint(1, 6)
    m = r.randint(0, 4)
    rows = [{"rank": i, "loss": [r.randint(-9, 9) if r.random() < .64 else None for _ in range(n)]}
            for i in range(m)]
    sensors = [{"cost": r.randint(0, 5), "tolerance": r.randint(0, 2),
                "values": [r.randint(-4, 5) for _ in range(n)]} for _ in range(r.randint(0, 4))]
    return n, rows, sensors, dict(layouts=r.randint(1, n), budget=r.randint(0, 8),
                                  priority=r.choice(["performance", "fewest"]))


if __name__ == "__main__":
    rng = random.Random(121)
    cases = [experiment(rng) for _ in range(8192)]
    output = subprocess.run(["node", "--input-type=module", "-e", BRIDGE], input=json.dumps(cases),
                            text=True, stdout=subprocess.PIPE, check=True)
    results = [json.loads(line) for line in output.stdout.splitlines()]
    assert len(cases) == len(results)
    count = sum(check(case, result) for case, result in zip(cases, results))
    print(json.dumps(dict(problems=len(cases), tested=count, levels=sum(v[0] for v in cases),
                          states={s: sum(v["status"] == s for v in results)
                                  for s in sorted({v["status"] for v in results})})))
