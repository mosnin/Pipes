#!/usr/bin/env python3
"""Independent active-set enumeration for Regional service.

Use python3 scripts/verify-regional-service.py. This reference has no graph
parser or linear optimizer. It uses the two desk equations directly, enumerates
physical actuator corners, and solves intersections of four active constraints
using standard-library fractions. It applies to this synthetic example only.
"""
from fractions import Fraction as F
from itertools import combinations, product
import json
import math

PRICES = (5, 4, 2, 3)
CURRENT = (9, 9, 4, 4)
ERROR = tuple(map(F, (".1", ".1", ".2", ".2")))
RANGE = ((3, 19), (3, 19), (0, 14), (0, 8))
SHARES = ((F(".6"), F(".25")), (F(".4"), F(".75")))
IDENTITY = tuple(tuple(F(i == j) for i in range(4)) for j in range(4))


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def intersect(rows):
    m = [list(a) + [b] for a, b in rows]
    for i in range(4):
        k = next((j for j in range(i, 4) if m[j][i]), None)
        if k is None:
            return None
        m[k], m[i] = m[i], m[k]
        m[i] = [v / m[i][i] for v in m[i]]
        for j in range(4):
            if i != j and m[j][i]:
                m[j] = [x - m[j][i] * y for x, y in zip(m[j], m[i])]
    return tuple(r[-1] for r in m)


def conditions(reserve, total):
    for axis, (lo, hi) in zip(IDENTITY, RANGE):
        yield axis, F(hi)
        yield [-x for x in axis], F(-lo)
    yield tuple(map(F, [0, 0, 1, 1])), F(reserve)
    yield (F(1),) * 4, F(total)
    # A full queue as demand peaks and availability falls. At an empty
    # desk only arrivals remain. Initial values are inside the box. The
    # maximum reserve deliveries are 10.4 and 11.6, both below 15.
    for i, (remote, mobile) in enumerate(SHARES):
        yield (F(i == 0) * -1, F(i == 1) * -1, -remote, -mobile), -F(12) / F(".8")


def rows(reserve=18, total=36):
    errors = list(product(*[(-e, e) for e in ERROR]))
    return [(a, min(b - dot(a, e) for e in errors)) for a, b in conditions(reserve, total)]


def solve(reserve=18, total=36, pins=()):
    matrix = rows(reserve, total)
    fixed = [(IDENTITY[i], v) for i, v in enumerate(pins)]
    result = set()
    for active in combinations(matrix, 4 - len(fixed)):
        x = intersect([*fixed, *active])
        if x and all(dot(a, x) <= b for a, b in matrix):
            result.add(x)
    return sorted(result, key=lambda x: (dot(PRICES, x), x))


def hull(points):
    def half(order):
        stack = []
        for x, y in order:
            while len(stack) >= 2:
                (u, v), (s, t) = stack[-2:]
                if (s - u) * (y - v) > (t - v) * (x - u):
                    break
                stack.pop()
            stack.append((x, y))
        return stack[:-1]
    order = sorted(set(p[:2] for p in points))
    return half(order) + half(reversed(order))


def margin(x, i):
    supply = x[i] + dot(x[2:], SHARES[i]) - ERROR[i] - dot(ERROR[2:], SHARES[i])
    return F(".8") * supply - 12


def trace(rate):
    # Closed form of dQ/dt = 12 - ((12+margin)/100) Q.
    k = float(12 + rate) / 100
    final = 12 / k + (100 - 12 / k) * math.exp(-24 * k)

    def samples(steps):
        values, dt = [100.0], 24 / steps
        for _ in range(steps):
            x = values[-1]
            a = 12 - x * k
            b = 12 - (x + .5 * dt * a) * k
            c = 12 - (x + .5 * dt * b) * k
            d = 12 - (x + dt * c) * k
            values.append(x + dt * (a + 2 * b + 2 * c + d) / 6)
        return values

    coarse, fine = samples(96), samples(192)
    drift = max(abs(a - b) for a, b in zip(coarse, fine[::2]))
    if abs(final - fine[-1]) > 1e-7:
        raise ValueError("Unresolved numerical discrepancy")
    return dict(final=final, drift=drift, first=next((i/8 for i, v in enumerate(fine) if v > 100.0000001), None))


def reference():
    vertices = solve()
    ring = hull(vertices)
    pinned = solve(pins=ring[1])[0]
    best = vertices[0]
    return dict(vertices=len(vertices), best=best, cost=dot(PRICES, best),
                initial=dot(PRICES, CURRENT), projection=ring, pinned=pinned,
                pinnedCost=dot(PRICES, pinned), reducedCost=dot(PRICES, solve(reserve=14)[0]),
                lowCapacityVertices=len(solve(total=30)), start=[margin(CURRENT, i) for i in range(2)],
                proposed=[margin(best, i) for i in range(2)], before=trace(margin(CURRENT, 0)),
                after=trace(margin(best, 0)))


if __name__ == "__main__":
    print(json.dumps(reference(), default=str))
