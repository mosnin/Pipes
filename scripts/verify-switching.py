"""Check a Fabric1 switching certificate with independent interval arithmetic.

Requires mpmath, SymPy and the neighboring verify-stability.py. Verify the
source and the plan against the original model separately in Fabric1.
"""
from fractions import Fraction as F
from pathlib import Path
from math import factorial
import json
import re
import runpy
import sys
from mpmath import iv
import sympy as sp

fixed = runpy.run_path(str(Path(__file__).with_name("verify-stability.py")))
iv.dps = 88
unit = 2**112
require = fixed["require"]


def numeric(x):
    require(type(x) in (int, float, str) and len(str(x)) <= 300 and
            re.fullmatch(r"-?\d+(?:\.\d+)?(?:[eE][+-]?\d{1,3}|/[1-9]\d*)?", str(x)), "Expected a number")
    return F(str(x))


def real(q):
    return iv.mpf(q.numerator) / q.denominator


def inner(value, item):
    a, b = numeric(item["lo"]), numeric(item["hi"])
    require(a.denominator == b.denominator == 1 and a <= b, "Interval endpoints")
    require(value >= real(a/unit) and value <= real(b/unit), "Interval mismatch")
    return value


def lift(a):
    return iv.matrix([[real(q) for q in row] for row in a])


def flight(a, time):
    # Direct matrix power series on a smaller interval than the application
    # uses. Bounds on the geometric tail apply to every matrix entry.
    n = len(a)
    norm = max(sum(map(abs, r)) for r in a)*time
    k = 0
    while norm > F(1, 4):
        norm /= 2
        k += 1
        require(k <= 18, "Rescale the test")
    c = lift(a)*real(time/2**k)
    result = term = iv.eye(n)
    for j in range(1, 49):
        term = term*c / j
        result = result + term
    pad = iv.mpf([-2, 2]) / (4**49*factorial(49))
    for i in range(n):
        for j in range(n):
            result[i, j] += pad
    for _ in range(k):
        result = result*result
    return result


def check_matrix(matrix, given, positive=False):
    n = matrix.rows
    require(len(given) == n and all(len(r) == n for r in given), "Certificate matrix")
    for i in range(n):
        for j in range(n):
            inner(matrix[i, j], given[i][j])
            if positive:
                require(given[i][j] == given[j][i], "Asymmetric energy")


def spd(matrix, pivots):
    # Independently enclose Cholesky diagonals from the original entries.
    n = matrix.rows
    require(len(pivots) == n, "Incomplete pivot set")
    l = iv.zeros(n)
    for i in range(n):
        for j in range(i+1):
            val = matrix[i, j] - sum(l[i, k]*l[j, k] for k in range(j))
            if j < i:
                l[i, j] = val / l[j, j]
            else:
                require(inner(val, pivots[j]) > 0 and numeric(pivots[j]["lo"]) > 0, "Definiteness")
                l[i, i] = iv.sqrt(val)


def graph(plan):
    modes = plan["modes"]
    require(2 <= len(modes) <= 8, "Mode count")
    names = [m["id"] for m in modes]
    require(len(set(names)) == len(names), "Duplicate identifier")
    edges = []
    for i, m in enumerate(modes):
        require(0 <= numeric(m["hold"]) <= 10**6, "Hold")
        require(len(set(m["next"])) == len(m["next"]) <= 7, "Repeated edge")
        for key in m["next"]:
            j = names.index(key)
            require(i != j, "Repeated regime")
            edges.append((i, j))
    return edges


def rational_spd(matrix, pivots):
    # The energy and its rate have rational coefficients. A square root
    # introduces a tiny interval even when a pivot is exactly dyadic.
    # Ratios of principal determinants preserve those point equalities.
    n = matrix.rows
    require(len(pivots) == n and matrix == matrix.T, "Symmetric rational certificate")
    prev = sp.Integer(1)
    for i in range(1, n+1):
        d = matrix[:i, :i].det(method="domain-ge")
        item = pivots[i-1]
        lo, hi = numeric(item["lo"]), numeric(item["hi"])
        require(lo.denominator == hi.denominator == 1 and 0 < lo <= F(d/prev)*unit <= hi,
                "Exact positive pivot")
        prev = d


def check_energy(energy, a, plan):
    n, size = len(a[0]), len(a)
    edges = graph(plan)
    common = energy["kind"] == "common"
    require(common or energy["kind"] == "dwell", "Energy type")
    require(len(energy["forms"]) == len(energy["base"]) == (1 if common else size), "Energy count")
    require(len(energy["decrease"]) == size and
            len(energy["switches"]) == (0 if common else len(edges)), "Inequality count")
    matrices = []
    exact = []
    for index, entries in enumerate(energy["forms"]):
        require(len(entries) == n and all(len(row) == n for row in entries), "Form dimensions")
        require(all(q["lo"] == q["hi"] for row in entries for q in row), "Exact forms")
        raw = [[numeric(q["lo"])/unit for q in row] for row in entries]
        p = lift(raw)
        check_matrix(p, entries, True)
        exact.append(sp.Matrix(raw))
        rational_spd(exact[-1], energy["base"][index])
        matrices.append(p)
    for i, row in enumerate(a):
        product = exact[0 if common else i]*sp.Matrix(row)
        rational_spd(-product-product.T, energy["decrease"][i])
    if not common:
        maps = {}
        for k, (i, j) in enumerate(edges):
            if numeric(plan["modes"][i]["hold"]) == 0:
                rational_spd(exact[i]-exact[j], energy["switches"][k])
                continue
            if i not in maps:
                maps[i] = flight(a[i], numeric(plan["modes"][i]["hold"]))
            g = maps[i]
            spd(matrices[i]-g.T*matrices[j]*g, energy["switches"][k])


def det(matrix):
    # LU with row exchanges for the sign tests. If close to singular,
    # require another proof instead of rounding away a zero.
    a = matrix.copy()
    d = iv.mpf(1)
    for i in range(a.rows):
        k = max(range(i, a.rows), key=lambda k: abs(a[k, i]).a)
        require(abs(a[k, i]) > 0, "Ambiguous determinant")
        if i != k:
            for j in range(i, a.rows):
                a[k, j], a[i, j] = a[i, j], a[k, j]
            d = -d
        d *= a[i, i]
        for j in range(i+1, a.rows):
            t = a[j, i]/a[i, i]
            for k in range(i+1, a.rows):
                a[j, k] -= t*a[i, k]
    return d


def witness(w, a, plan, lower_hold=0):
    legs = w["schedule"]
    n = len(a[0])
    edges = graph(plan)
    p = iv.eye(n)
    require(0 < len(legs) <= 12, "Schedule length")
    for k, v in enumerate(legs):
        i = v["mode"]
        j = legs[(k+1) % len(legs)]["mode"]
        duration = numeric(v["duration"])
        require(type(i) is int and 0 <= i < len(a), "Unknown regime")
        require(len(legs) == 1 or (i, j) in edges, "Unknown transition")
        require(0 < duration <= 10**6 and duration >= max(lower_hold, numeric(plan["modes"][i]["hold"])), "Early switch")
        p = flight(a[i], duration)*p
    check_matrix(p, w["p"])
    b = w["bound"]
    # Endpoints for the multiplier are dyadic binary64 values.
    lo = real(F(b["lower"]))
    require(lo >= 1, "Growth threshold")
    if b["kind"] == "trace":
        q = b["power"]
        require(type(q) is int and q in (1, 2, 4, 8, 16, 32, 64, 128, 256), "Trace power")
        t = p**q
        require(abs(inner(sum(t[i, i] for i in range(n)), b["proof"])) > n*lo**q, "Trace test")
    else:
        require(b["kind"] in ("negative", "positive"), "Bound type")
        other = p if b["kind"] == "negative" else -p
        require(inner(det(iv.eye(n)+other), b["atOne"]) < 0, "Growth at one")
        require(inner(det(iv.eye(n)*lo+other), b["proof"]) < 0, "Root lower bound")
        if "upper" in b:
            hi = real(F(b["upper"]))
            require(hi > lo and inner(det(iv.eye(n)*hi+other), b["other"]) > 0, "Root upper bound")


def check(file):
    require(file["format"] == "fabric1.switching.v1" and file["external_action_authorized"] is False, "Format")
    r = file["analysis"]
    plan = r["plan"]
    require(plan == file["plan"] and r["scope"] == file["scope"] and r["scaleBits"] == 112, "Review")
    edges = graph(plan)
    n = len(r["states"])
    require(1 <= n <= 10 and len(r["modes"]) == len(plan["modes"]), "Model size")
    matrices = []
    failed = []
    for i, m in enumerate(r["modes"]):
        require(m["id"] == plan["modes"][i]["id"], "Regime order")
        q = m["matrix"]
        mat = fixed["matrix"](q, n)
        counts = fixed["check_block"](mat, m["counts"])
        verdict = "growing" if counts[0] else "axis" if counts[1] else "decaying"
        require(verdict == m["verdict"], "Frozen result")
        if verdict != "decaying":
            failed.append(i)
        matrices.append([[numeric(x) for x in row] for row in q])
    kind = r["outcome"]
    require(len(edges) == r["edges"] and (kind == "fixed") == bool(failed), "Status")
    if kind == "fixed":
        require(r["fixed"] in failed, "Fixed failure")
    elif kind == "cycle":
        witness(r["witness"], matrices, plan)
    elif kind in ("common", "dwell"):
        require(r["energy"]["kind"] == kind, "Energy status")
        check_energy(r["energy"], matrices, plan)
    else:
        require(kind == "unresolved", "Unknown decision")
    result = dict(states=n, regimes=len(matrices), edges=len(edges), outcome=kind)
    if "floor" in r:
        f = r["floor"]
        require(kind in ("cycle", "unresolved") and type(f["ticks"]) is int and f["ticks"] > 0, "Floor")
        dt = numeric(r["dt"])
        bound = numeric(f["hold"])
        require(bound == dt*f["ticks"] > 0, "Grid point")
        lifted = f["plan"]
        require(len(lifted["modes"]) == len(matrices), "Lifted regime count")
        for before, after in zip(plan["modes"], lifted["modes"]):
            require(after == dict(before, hold=after["hold"]) and
                    numeric(after["hold"]) == max(bound, numeric(before["hold"])), "Changed policy")
        check_energy(f["energy"], matrices, lifted)
        if "failed" in f:
            lower = f["failed"]
            h = numeric(lower["hold"])
            require(type(lower["ticks"]) is int and 0 <= h == dt*lower["ticks"] < bound, "Counterexample tick")
            witness(lower["witness"], matrices, plan, h)
            require(f["tight"] == (h+dt == bound), "Adjacent tick")
        else:
            require(f["tight"] is False, "Missing neighboring witness")
        result.update(ticks=f["ticks"], tight=f["tight"])
    return result


if __name__ == "__main__":
    raw = sys.stdin.buffer.read(2*1024*1024+1)
    require(len(raw) <= 2*1024*1024, "Use a certificate up to 2 MiB")
    print(json.dumps(check(json.loads(raw))))
