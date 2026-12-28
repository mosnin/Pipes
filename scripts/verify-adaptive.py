#!/usr/bin/env python3
"""Exhaust a two-sensor family independently using exact rack equations.

Only this example is covered. There are three choices at each internal
node (stop, test east, test west); a cached binary test need not repeat.
All four quadrants are closed on the true state after adding drift.
"""
from fractions import Fraction as F
from itertools import product
import json


def interval(e, w):
    # Rack demands at their upper faces with the warmest allowed return.
    minimum = max(F(1, 2), F(9, 10) / e[0], F(22, 25) / w[0])
    # Shared return face when both racks and ambient are hottest.
    maximum = min(F(2), F("58.5") / (36 * e[1] + 18 * w[1]))
    return minimum, maximum


def solve(age, error, tolerance, depth):
    radius = error + age * F(".02")
    whole = F(".8"), F(1)
    split = [(whole[0], min(F(".9") + radius, whole[1])),
             (max(F(".9") - radius, whole[0]), whole[1])]

    def all_trees(e, w, d):
        low, high = interval(e or whole, w or whole)
        if low + 2 * tolerance <= high:
            yield 0, 1
        if d:
            if not e:
                for x, y in product(*(all_trees(b, w, d-1) for b in split)):
                    yield 2 + max(x[0], y[0]), x[1] + y[1]
            if not w:
                for x, y in product(*(all_trees(e, b, d-1) for b in split)):
                    yield 1 + max(x[0], y[0]), x[1] + y[1]

    return min(all_trees(None, None, depth), default=(None, 0))


def verify_corners():
    b = (F(".8"), F(1))
    tested = 0
    for e, w in product([b, (b[0], F(".91")), (F(".89"), b[1])], repeat=2):
        feasible = []
        for x, y, t, u, v, a, s, h in product((0, 30), (0, 30), (0, 12),
                                               (12, F("32.4")), (6, F("15.84")),
                                               e, w, (0, F("5.5"))):
            east, west = 2*a*(x-t), s*(y-t)
            # Require inward derivatives on all six boundaries.
            feasible.extend(((u, -east) if x == 0 else (-u, east),
                             (v, -west) if y == 0 else (-v, west),
                             (9*(h-t), east+west) if t == 0 else (9*(t-h), -east-west)))
            tested += 1
        assert all(c >= 0 for c, m in feasible if not m)
        low = max([F(".5")] + [-F(c)/m for c, m in feasible if m > 0])
        high = min([F(2)] + [-F(c)/m for c, m in feasible if m < 0])
        assert (low, high) == interval(e, w)
    return tested


def main():
    cases = []
    for h, err, tol, depth in product(("0", ".25", ".8", "1.14", "1.15", "2.2"),
                                      ("0", ".005", ".015", ".1"),
                                      ("0", ".004", ".005", ".01"), range(3)):
        cost, leaves = solve(F(h), F(err), F(tol), depth)
        cases.append([float(h), float(err), float(tol), depth, cost, leaves])
    ages = [k for k in range(401) if solve(F(k, 100), F(".005"), F(".005"), 2)[1]]
    assert ages == list(range(max(ages)+1))
    print(json.dumps(dict(cases=cases, corners=verify_corners(),
                          last=str(F(max(ages), 100)), first=str(F(max(ages)+1, 100)))))


if __name__ == "__main__":
    main()
