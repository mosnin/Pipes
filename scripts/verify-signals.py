#!/usr/bin/env python3
"""Check seeded Shifting demand fixtures with a second formulation.

    node scripts/sample-signals.mjs | python3 scripts/verify-signals.py

Requires SciPy with the HiGHS backend. Only read locally generated samples.
This numerical check is separate from the exact certificate verifier. One
four-variable block is allocated per report. Explicit pairwise constraints
enforce a consistent command whenever the controller cannot tell two
reports apart. No rows or observation columns from Fabric1 are read here.
"""
import json
import sys
from fractions import Fraction
from itertools import combinations, product

from scipy.optimize import linprog


def check(condition, message):
    if not condition:
        raise ValueError(message)


def close(number, exact):
    return abs(number - float(Fraction(exact))) < 1e-6


def categories(channel, horizon, purchased):
    if channel["path"] not in purchased:
        return [(-2, 2)]
    reach = channel["error"] + horizon * channel["drift"]
    cuts = channel["cuts"]
    return [(max(-2, a - reach), min(2, b + reach))
            for a, b in zip([-2] + cuts, cuts + [2])]


def reference(design, plan, paths):
    commands = design["controls"]
    prices = [c["cost"] for c in commands]
    installed = [c["path"] for c in commands]
    ranges = [categories(c, plan["horizon"], paths) for c in plan["signals"]]
    reports = list(product(*(range(len(x)) for x in ranges)))
    n = 4 * len(reports) + 1
    rows, bound, equal = [], [], []

    def block(r, values):
        coefficients = [0] * n
        coefficients[4*r:4*r+4] = values
        return coefficients

    def row(coefficients, rhs):
        rows.append(coefficients)
        bound.append(rhs)

    def robust(r, coefficients, ceiling):
        error = sum(abs(v) * c["tolerance"] for v, c in zip(coefficients, commands))
        row(block(r, coefficients), ceiling - error)

    for r, indices in enumerate(reports):
        lo, hi = map(sum, zip(*(w[i] for w, i in zip(ranges, indices))))
        # Both desks have their lowest availability at 0.8. At the upper
        # stock face, installed capacity must cover maximum local demand.
        # The step is short enough that departures cannot empty either desk.
        robust(r, [-1, 0, -.6, -.25], -(8 + hi) / .8)
        robust(r, [0, -1, -.4, -.75], -(8 - lo) / .8)
        for values in [[0, 0, .6, .25], [0, 0, .4, .75]]:
            robust(r, values, 15)
            robust(r, [-v for v in values], 0)
        for limit in design["limits"]:
            robust(r, [limit["factors"].get(p, 0) for p in installed], limit["max"])
        cost = block(r, prices)
        cost[-1] = -1
        row(cost, 0)

    for r, u in combinations(range(len(reports)), 2):
        for i, path in enumerate(installed):
            delta = [0] * n
            delta[4*r+i] = 1
            delta[4*u+i] = -1
            hidden = all(reports[r][k] == reports[u][k] or path not in s["seenBy"]
                         for k, s in enumerate(plan["signals"]))
            if hidden:
                equal.append(delta)
            if path in plan["spans"]:
                row(delta, plan["spans"][path])
                row([-v for v in delta], plan["spans"][path])

    bounds = [(c["lo"] + c["tolerance"], c["hi"] - c["tolerance"]) for c in commands]
    bounds = bounds * len(reports) + [(None, None)]

    def solve(objective):
        return linprog(objective, rows, bound, equal or None, [0] * len(equal) or None,
                       bounds=bounds, method="highs")

    objective = [0] * (n-1) + [1]
    first = solve(objective)
    if first.status == 2:
        return None
    check(first.success, first.message)
    row(objective, first.fun)
    second = solve([price / len(reports) for price in prices] * len(reports) + [0])
    check(second.success, second.message)
    return first.fun, second.fun


def verify(items):
    counts = {"systems": 0, "optimal": 0, "infeasible": 0, "excluded": 0, "ties": 0}
    check(len(items) == 320, "expected 320 seeded cases")
    for i, item in enumerate(items):
        plan, design = item["plan"], item["design"]
        available = []
        trials = {t["key"]: t for t in item["trials"]}
        check(len(trials) == len(item["trials"]) == 4, f"case {i} requires four choices")
        for bits in product([0, 1], repeat=2):
            key = "s" + "".join(map(str, bits))
            t = trials[key]
            active = [q for bit, q in zip(bits, plan["signals"]) if bit]
            paths = [q["path"] for q in active]
            fee = sum(q["fee"] for q in active)
            marker = f"case {i}, {key}"
            check(close(fee, t["fee"]) and t["paths"] == paths, "signals " + marker)
            if "budget" in plan and fee > plan["budget"] + 1e-8:
                check(t["status"] == "over-budget", "budget " + marker)
                counts["excluded"] += 1
                continue
            result = reference(design, plan, paths)
            if result is None:
                check(t["status"] == "infeasible", "conflict " + marker)
                counts["infeasible"] += 1
                continue
            worst, average = result
            check(t["status"] == "optimal" and close(worst, t["worst"]), "optimum " + marker)
            check(close(worst + fee, t["total"]), "total " + marker)
            check(close(average, t["mean"]), "tie break " + marker)
            available.append((round(worst+fee, 6), len(active), round(fee, 6), round(average, 6), key))
            counts["ties"] += 1
            counts["optimal"] += 1
        winner = min(available)[-1] if available else None
        check(winner == item.get("winner"), f"best choice in case {i}")
        counts["systems"] += 1
    return counts


if __name__ == "__main__":
    print(json.dumps(verify(json.load(sys.stdin))))
