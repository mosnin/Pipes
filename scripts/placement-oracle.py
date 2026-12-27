"""Independent exact reachability and eigenmode checks for Fabric1 placements."""
from collections import Counter
from functools import lru_cache
from itertools import product
import json
import math
import sys

import numpy as np

sys.path.insert(0, sys.argv[1])
from structures.core import _cover

tests = json.load(sys.stdin)
stats = Counter()


def rank(matrix, selected):
    """Rank of [B, AB, ..., A^(n-1) B] by integral row elimination."""
    n = len(matrix)
    basis = {}
    for site in selected:
        column = [int(i == site) for i in range(n)]
        for _ in range(n):
            work = column[:]
            for i in range(n):
                if not work[i]:
                    continue
                if i not in basis:
                    basis[i] = work
                    break
                row = basis[i]
                work = [a * row[i] - b * work[i] for a, b in zip(work, row)]
                scale = math.gcd(*work) or 1
                work = [x // scale for x in work]
            column = [sum(a*b for a,b in zip(row, column)) for row in matrix]
    return len(basis)


for test in tests["matrices"]:
    matrix = test["matrix"]
    n = len(matrix)
    stats["matrices"] += 1
    assert all(type(x) is int for row in matrix for x in row)
    assert len(test["ranks"]) == 1 << n
    for mask, observed in enumerate(test["ranks"]):
        chosen = [i for i in range(n) if mask & (1 << i)]
        actual = rank(matrix, chosen)
        assert observed == actual, (matrix, mask, observed, actual)
        stats["exactRanks"] += 1
    # With simple eigenvalues in a real symmetric matrix the PBH test
    # reduces to covering the nonzero coordinates of every eigenvector.
    if matrix != list(map(list, zip(*matrix))):
        continue
    values, vectors = np.linalg.eigh(matrix)
    if np.min(np.diff(values), initial=1) < 1e-6:
        stats["repeatedSpectra"] += 1
        continue
    assert not np.any((np.abs(vectors) > 1e-10) & (np.abs(vectors) < 1e-7))
    cover = [(i, sum(1 << j for j in range(n) if abs(row[j]) > 1e-7))
             for i, row in enumerate(vectors)]
    stats["simpleSpectra"] += 1
    for access in range(1 << n):
        candidates = [(i, bits) for i, bits in cover if access & (1 << i)]
        best = _cover(candidates, (1 << n)-1)
        actual = min((k.bit_count() for k, count in enumerate(test["ranks"])
                      if k & access == k and count == n), default=None)
        assert actual == (None if best is None else len(best))
        stats["proCoverChecks"] += 1
        if best is not None:
            assert test["ranks"][sum(1 << i for i in best)] == n
            stats["coverWitnesses"] += 1


@lru_cache(None)
def tank_rank(rate, mask):
    # Four times the continuous-time matrix has integral coefficients.
    a = int(4*rate)
    assert a == 4*rate
    matrix = [[-4, 0, 4], [0, -a, a], [4, a, -6-a]]
    # The sensor and actuator matrices are duals. This plant is symmetric.
    return rank(matrix, [i for i in range(3) if mask & (1 << i)])


for study in tests["tanks"]:
    rate = study["rate"]
    choices = []
    for placement in product((0,1), repeat=3):
        if any((fixed == "blocked" and keep) or (fixed == "installed" and not keep)
               for keep, fixed in zip(placement, study["access"])):
            continue
        mask = sum(v << i for i, v in enumerate(placement))
        if tank_rank(rate, mask) != 3:
            continue
        if study["outage"] and any(tank_rank(rate, mask ^ (1 << i)) != 3
                                    for i, v in enumerate(placement) if v):
            continue
        added = [i for i, v in enumerate(placement) if v and study["access"][i] == "available"]
        choices.append((sum(study["prices"][i] for i in added), len(added), mask))
    if choices:
        price, count, _ = min(choices)
        expected = "budget" if price > study["budget"] else "candidate"
        assert study["status"] == expected
        assert (price, count, study["mask"]) in choices
        assert study["price"] == price
        stats["optimalTankPlans"] += 1
    else:
        assert study["status"] == ("infeasible" if set(study["access"]) == {"blocked"} else "unresolved")
        assert "mask" not in study
        stats["unsatisfiedTankPlans"] += 1

print(json.dumps(stats))
