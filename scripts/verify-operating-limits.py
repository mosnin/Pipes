#!/usr/bin/env python3
"""Independent exhaustive reference for the Fabric1 cooling example.

Uses only the Python standard library. No expression parser, graph traversal,
symbolic simplifier or operating checker is shared with the production code.
The result applies to these example equations and units only.
"""
from fractions import Fraction as F
from itertools import product
import json

EAST, WEST, LOOP = "hall.east.heat", "hall.west.heat", "coolant"
STOCKS = (EAST, WEST, LOOP)
OUTPUTS = ("hall.east.rise", "hall.west.rise", "temperature")
WIDTH = (60, 30, 48)
CASES = [
    ("1.5", "4", ".8", ".8"), ("1.2", "4", ".8", ".8"),
    ("1", "4", ".8", ".8"), ("1.125", "4", ".8", ".8"),
    ("1.125", "5.25", ".8", ".8"), ("1.5", "5.5", ".8", ".8"),
    ("1.5", "4", ".6", ".8"), ("1.5", "4", ".8", ".6"),
    ("1.3333333333333333", "4", ".8", ".8"),
    ("1.3333333333333335", "4", ".8", ".8"),
]


def margins(pt, setting):
    e, w, c, u, v, a, b, t = pt
    rise = (e / 2, w, c / 4)
    x = 2 * setting * a * (rise[0] - rise[2])
    y = setting * b * (rise[1] - rise[2])
    rates = (u - x, v - y, x + y - 9 * (rise[2] - t))
    for i, key in enumerate(STOCKS):
        is_upper = pt[i] == WIDTH[i]
        yield "rate/" + key + ("/upper" if is_upper else "/lower"), -rates[i] if is_upper else rates[i]
        start = (12, 12, 8)[i]
        yield "initial/" + key + "/lower", F(start)
        yield "initial/" + key + "/upper", F(WIDTH[i] - start)
        yield "output/" + OUTPUTS[i] + "/lower", rise[i]
        yield "output/" + OUTPUTS[i] + "/upper", (30, 30, 12)[i] - rise[i]


def verify(case):
    pump, ambient, east, west = map(F, case)
    endpoints = [(0, n) for n in WIDTH] + [(12, "32.4"), (6, "15.84"),
                                           (east, 1), (west, 1), (0, ambient)]
    low, high = F(1, 2), F(2)
    worst, best = {}, {}
    count = 0
    for raw in product(*endpoints):
        count += 1
        pt = tuple(map(F, raw))
        f0 = dict(margins(pt, F(0)))
        f1 = dict(margins(pt, F(1)))
        for name, value in margins(pt, pump):
            worst[name] = min(value, worst.get(name, value))
            best[name] = max(value, best.get(name, value))
            slope = f1[name] - f0[name]
            if slope > 0:
                low = max(low, -f0[name] / slope)
            elif slope < 0:
                high = min(high, -f0[name] / slope)
            else:
                assert value >= 0, name
    bounds = []
    for name, value in best.items():
        if name.startswith("rate/"):
            if worst[name] < 0:
                bounds.append(F(0))
            elif value > 0:
                bounds.append(F(WIDTH[STOCKS.index(name.split("/")[1])]) / value)
    assert len(worst) == len(best) == 18 and count == 256
    return dict(case=case, endpoints=count, worst=worst, best=best, euler=min(bounds),
                low=low, high=high, possible=low <= high,
                failures=sorted(k for k in worst if worst[k] < 0))


if __name__ == "__main__":
    results = [verify(c) for c in CASES]
    assert (results[0]["low"], results[0]["high"]) == (F(9, 8), F(4, 3))
    assert results[1]["euler"] == F(20, 63)
    print(json.dumps(results, default=str, sort_keys=True))
