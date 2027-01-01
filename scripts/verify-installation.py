"""Verify the candidate on the pinned production declaration with SciPy HiGHS.

The model below selects tools with binary variables. A skill earns credit
only if all tools are listed. It uses neither the application's search
order nor its state partition. Tool changes, definition count and bytes
are separate tie breaks. Run at repository root.
"""
from pathlib import Path
from subprocess import check_output
import json
import numpy as np
from scipy.optimize import milp, Bounds, LinearConstraint


def read(path):
    return json.loads(Path(path).read_text())


manifest = read("src/domain/product/contracts/pipes-2026-12-22.json")
live = {t["name"]: t["effect"] for t in manifest["mcp"]["tools"]}
book = read("integrations/fabric1/catalog.json")["assignments"]
labels = book["tools"]
gaps = [k for k, v in labels.items() if live.get(k) != v["effect"]]
size = len(gaps)
changes = [k for k in gaps if labels[k]["effect"] != "read"]


def verify(data):
    q, result = data["q"], data["result"]
    need = {k: [n for n in v["tools"] if q["mode"] == "task" or labels[n]["effect"] == "read"]
            for k, v in book["skills"].items()}
    required = set(q["required"])
    rows = {k: set(v).intersection(gaps) for k, v in need.items() if v}
    jobs = [k for k, g in rows.items() if g]
    assert result["baseline"] == len(rows) - len(jobs)
    mandatory = set().union(*(rows[k] for k in required if k in rows))
    impossible = (not required.issubset(rows) or
                  (not q["includeChanges"] and bool(mandatory & set(changes))) or
                  len(mandatory) > q["limit"])
    if impossible:
        assert "blocked" in result
        return (0, q["limit"] + 1)
    assert result["exact"] and mandatory == set(result["needed"])
    assert len(result["bestAt"]) == q["limit"] + 1
    count = size + len(jobs)
    matrix = []
    for i, k in enumerate(jobs):
        for dep in rows[k]:
            row = np.zeros(count)
            row[size + i] = 1
            row[gaps.index(dep)] = -1
            matrix.append(row)
    caps = np.ones(count)
    if not q["includeChanges"]:
        for k in changes:
            caps[gaps.index(k)] = 0
    floors = np.zeros(count)
    for k in mandatory:
        floors[gaps.index(k)] = 1
    matrix.append(np.r_[np.ones(size), np.zeros(len(jobs))])
    # The full byte sum, number of tools and number of writes are bounded.
    # One additional covered skill always dominates all secondary scores.
    unit = sum(labels[k]["bytes"] for k in gaps) + 1
    effect = unit * (size + 1)
    reward = effect * (size + 1)
    c = [labels[k]["bytes"] + unit + effect * int(k in changes) for k in gaps] + [-reward]*len(jobs)
    verified = blocked = 0
    for cap, answer in enumerate(result["bestAt"]):
        if cap < len(mandatory):
            assert answer is None
            blocked += 1
            continue
        maximum = [0.] * (len(matrix) - 1) + [float(cap)]
        fit = milp(c, integrality=np.ones(count), bounds=Bounds(floors, caps),
                   constraints=LinearConstraint(np.asarray(matrix), -np.inf, maximum),
                   options={"mip_rel_gap": 0.0})
        assert fit.success and fit.mip_gap == 0
        selected = set(answer["definitions"])
        newly = set(k for k in jobs if rows[k].issubset(selected))
        assert mandatory.issubset(selected) and len(selected) <= cap
        assert selected.issubset(gaps) and newly == set(answer["adds"])
        cost = sum(labels[k]["bytes"] for k in selected)
        assert cost + (len(selected) + 1 if selected else 0) == answer["bytes"]
        assert answer["changes"] == len(selected.intersection(changes))
        assert q["includeChanges"] or answer["changes"] == 0
        expected = cost + len(selected)*unit + answer["changes"]*effect - len(newly)*reward
        if abs(float(fit.fun) - expected) > .05:
            raise ValueError((q, cap, fit.fun, expected))
        verified += 1
    return (verified, blocked)


if __name__ == "__main__":
    cases = check_output(["node", "scripts/installation-cases.mjs"]).splitlines()
    results = [verify(json.loads(v)) for v in cases]
    valid, blocked = map(sum, zip(*results))
    print(json.dumps(dict(problems=len(cases), capacities=valid+blocked,
                          optima=valid, infeasible=blocked, missing=len(gaps))))
