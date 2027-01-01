"""Cross-check selective expansion with independent binary integer programs.

From the checkout run FABRIC1_LEVELS_EVIDENCE=1 npx vitest run tests/unit/levels.test.ts
then python scripts/verify-levels.py map-evidence.json with SciPy >= 1.12.
The input is local, generated from trusted test models.
"""
from collections import Counter
import json
from pathlib import Path
import sys

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import lil_matrix


def parent(path):
    return path.rpartition(".")[0]


def solve(model):
    parts = {s["path"]: s["parts"] for s in model["scopes"]}
    ids = sorted(parts)
    n = len(ids)
    index = {k: i for i, k in enumerate(ids)}
    checks = Counter(map(parent, model["goals"]))
    links = Counter(model["wires"])
    cost = np.array([parts[k] - int(bool(k)) for k in ids])
    edges = lil_matrix((n-1, n))
    for row, key in enumerate(ids[1:]):
        edges[row, index[key]] = 1
        edges[row, index[parent(key)]] = -1
    tests = 0
    for run in model["jobs"]:
        used = set(run["open"])
        pinned = {""} | {parent(k) for k in run["pin"]}
        assert pinned <= used and all(parent(k) in used for k in used)
        assert all(not k or parts[k] > 0 for k in used)
        assert sum(cost[index[k]] for k in used) == run["used"] <= run["budget"]
        assert sum(checks[k] for k in used) == run["checks"]
        assert sum(links[k] for k in used) == run["links"]
        first, second = (links, checks) if run["priority"] == "links" else (checks, links)
        a = np.array([first[k] for k in ids])
        b = np.array([second[k] for k in ids])
        # Use three independent solves with equality constraints instead
        # of relying on the integer encoding of the application's score.
        constraints = [LinearConstraint(cost, -np.inf, run["budget"])]
        if n > 1:
            constraints.append(LinearConstraint(edges.tocsr(), -np.inf, 0))
        lower = np.array([int(k in pinned) for k in ids])
        upper = np.array([int(k == "" or parts[k] > 0) for k in ids])
        for weight in (a, b, np.ones(n)):
            solution = milp(-weight, integrality=np.ones(n), bounds=Bounds(lower, upper),
                            constraints=constraints, options={"mip_rel_gap": 0})
            claimed = sum(weight[index[k]] for k in used)
            assert solution.success and abs(solution.fun + claimed) < 1e-6, (model["id"], run, solution)
            constraints.append(LinearConstraint(weight, claimed, claimed))
            tests += 1
    return tests


if __name__ == "__main__":
    models = json.loads(Path(sys.argv[1]).read_bytes())
    total = sum(solve(v) for v in models)
    print(json.dumps({"models": len(models), "limits": total//3, "independent_optima": total,
                      "largest": max(len(v["scopes"]) for v in models)}))
