"""Independent algebra check for a Fabric1 stability certificate. Needs SymPy.
Run with python3 scripts/verify-stability.py < certificate.json.
This checks the reported rational model. Confirm its source in Studio separately.
"""
import json
import re
import sys
import sympy as sp

x, t, e = sp.symbols("x t e")


def require(q, why):
    if not q:
        raise ValueError(why)


def rational(s):
    # Do not pass an input string to a general expression parser.
    require(type(s) is str and len(s) < 3000 and
            re.fullmatch(r"-?\d+(?:/[1-9]\d*)?", s), "Expected a fraction")
    pair = s.split("/")
    return sp.Rational(int(pair[0]), int(pair[1]) if len(pair) == 2 else 1)


def matrix(a, n):
    require(len(a) == n and all(len(r) == n for r in a), "Matrix dimensions")
    return sp.Matrix([[rational(q) for q in r] for r in a])


def hurwitz(coeff, n):
    def entry(i, j):
        index = int(1 + 2 * i - j)
        return coeff[index] if 0 <= index < len(coeff) else 0
    return sp.Matrix(n, n, entry)


def check_block(a, row=None):
    # SymPy uses a division-free characteristic polynomial algorithm.
    n = a.rows
    require(0 < n <= 20, "Block size")
    if row is not None:
        scale = rational(row["scale"])
        require(scale.is_Integer and scale > 0, "Scale")
        a = a * scale
    p = a.charpoly(x).all_coeffs()
    if row is not None:
        require(p == list(map(rational, row["polynomial"])), "Polynomial")
    h = hurwitz(p, n)
    d = [h[:j, :j].det(method="domain-ge") for j in range(1, n+1)]
    if row is not None:
        require(d == list(map(rational, row["minors"])), "Hurwitz determinants")
    q = None
    plus, minus, orders = [1], [1], []
    prev, rev = 1, 1
    for k, det in enumerate(d, 1):
        order, sign = 0, int(sp.sign(det))
        if sign == 0:
            if q is None:
                shifted = sp.Poly(a.charpoly(x).as_expr().subs(x, x+e), x)
                q = hurwitz(shifted.all_coeffs(), n)
            poly = sp.Poly(q[:k, :k].det(method="domain-ge"), e)
            (order,), coeff = poly.terms()[-1]
            sign = int(sp.sign(coeff))
            require(sign != 0, "Indeterminate shift sign")
        orders.append(dict(order=order, sign=sign))
        neg = sign*(-1)**order
        plus.append(sign*prev)
        minus.append(neg*rev)
        prev, rev = sign, neg

    def changes(v):
        return sum(i != j for i, j in zip(v, v[1:]))

    growing, decaying = changes(plus), n-changes(minus)
    counts = [growing, n-growing-decaying, decaying]
    if row is not None:
        require(row["right"] == plus and row["left"] == minus and row["orders"] == orders, "Routh column signs")
        require(counts == read_counts(row), "Group mode counts")
    return counts


def read_counts(row):
    return [row[k] for k in ("growing", "axis", "decaying")]


def check_partition(a, ids, given=None):
    require(ids == sorted(set(ids)) and ids and ids[0] >= 0 and ids[-1] < a.rows, "State selection")
    b = a.extract(ids, ids)
    parts = {tuple(sorted(ids[i] for i in s)) for s in b.strongly_connected_components()}
    rows = {tuple(z["ids"]): z for z in given} if given is not None else {}
    if given is not None:
        require(set(rows) == parts and len(given) == len(parts), "Feedback groups")
    values = [check_block(a.extract(g, g), rows.get(g)) for g in parts]
    return [sum(v) for v in zip(*values)]


def equal_up_to_positive_scale(var, got, vals):
    expected = sp.Poly(sum(rational(v)*var**j for j, v in enumerate(vals)), var)
    if got.is_zero:
        require(not vals, "Zero factor")
    else:
        require(not expected.is_zero and got.monic() == expected.monic() and
                sp.sign(got.LC()) == sp.sign(expected.LC()), "Polynomial factor")


def check_range(report, a, ids):
    n = len(ids)
    base, slope = matrix(report["base"], n), matrix(report["slope"], n)
    setting = rational(report["setting"])
    require(a.extract(ids, ids) == base + slope*setting, "Setting value")
    r = report["range"]
    lo, hi = rational(r["lower"]), rational(r["upper"])
    require(lo < hi, "Lower and upper limits")
    variable = base + (lo + (hi-lo)*t)*slope
    groups = {tuple(sorted(g)) for g in variable.strongly_connected_components()}
    require(len(r["factors"]) == len(groups), "Factor count")
    polynomial = sp.Poly(1, t)
    # Compute polynomial determinants directly, with no sampled interpolation.
    for f in r["factors"]:
        block = tuple(f["ids"])
        require(block in groups and len(block) <= 20, "Setting group")
        groups.remove(block)
        b = variable.extract(block, block)
        h = hurwitz(b.charpoly(x).all_coeffs(), len(block))
        p = sp.Poly(h.det(method="domain-ge"), t)
        equal_up_to_positive_scale(t, p, f["coefficients"])
        require(p.degree() <= f["degree"], "Degree bound")
        polynomial *= p
    equal_up_to_positive_scale(t, polynomial, r["polynomial"])
    require(polynomial.is_zero == r["obstructed"], "Obstruction")
    if r["obstructed"]:
        require(not r["bands"] and not r["roots"], "Obstructed ranges")
        return
    p = polynomial.sqf_part()
    require(int(p.count_roots(0, 1)) == len(r["roots"]), "Root count")
    roots = []
    for root in r["roots"]:
        l, u = rational(root["lo"]), rational(root["hi"])
        require(lo <= l <= u <= hi and (not roots or roots[-1][1] <= l), "Root order")
        ll, uu = (l-lo)/(hi-lo), (u-lo)/(hi-lo)
        require(int(p.count_roots(ll, uu)) == 1, "Root bracket")
        if u > l:
            require(p.eval(ll) and p.eval(uu), "Open bracket endpoints")
        roots.append((l, u))
    required = set(range(len(roots)+1))
    if roots and roots[0][1] == lo:
        required.remove(0)
    if roots and roots[-1][0] == hi:
        required.remove(len(roots))
    for band in r["bands"]:
        j = band["right"]
        require(j in required and j == band["left"]+1, "Band coverage")
        required.remove(j)
        q = rational(band["point"])
        require((roots[j-1][1] if j else lo) <= q <= (roots[j][0] if j < len(roots) else hi), "Witness location")
        require(p.eval((q-lo)/(hi-lo)), "Witness at boundary")
        require(check_partition(base + q*slope, list(range(n))) == read_counts(band), "Witness classification")
    require(not required, "Missing interval")


def check(value):
    require(value["format"] == "fabric1.stability.v1" and value["external_action_authorized"] is False, "Format")
    r = value["analysis"]
    require(r["plan"] == value["plan"], "Plan")
    n = len(r["coordinates"])
    require(0 < n <= 96, "State limit")
    a = matrix(r["matrix"], n)
    b = sp.Matrix([rational(v) for v in r["offset"]])
    require(b.rows == n, "Forcing")
    fixed = r["fixed"]
    if fixed["kind"] == "none":
        require(a.rank() != a.row_join(b).rank(), "Equilibrium exists")
    else:
        v = sp.Matrix([rational(q) for q in fixed["x"]])
        require(a*v+b == sp.zeros(n, 1), "Equilibrium")
    ids = r["ids"]
    counts = check_partition(a, ids, r["selected"]["blocks"])
    require(counts == read_counts(r["selected"]), "Selected result")
    cache = {tuple(ids): counts}
    require(len(r["tree"]) <= 3200 and len(r["subsets"]) <= 63, "Review size")

    def verify(row, scope):
        key = tuple(scope)
        if key not in cache:
            cache[key] = check_partition(a, scope)
        require(cache[key] == read_counts(row), "Nested result")

    for row in r["tree"]:
        path = row["path"]
        scope = [k for k, c in enumerate(r["coordinates"])
                 if not path or c["owner"] == path or c["owner"].startswith(path+".")]
        require(row["ids"] == scope, "Nested addresses")
        verify(row, scope)
    groups = r["groups"]
    require(0 < len(groups) <= n and r["exhaustive"] == (len(groups) <= 6), "Comparison groups")
    require(len(r["subsets"]) == ((2**len(groups)-1) if r["exhaustive"] else 0), "Subset coverage")
    bad = []
    for mask, row in enumerate(r["subsets"], 1):
        active = [g for k, g in enumerate(groups) if (mask >> k) & 1]
        require(row["mask"] == mask and row["paths"] == [g["path"] for g in active], "Mask")
        verify(row, sorted(i for g in active for i in g["ids"]))
        fails = bool(row["growing"] or row["axis"])
        minimal = fails and not any(other & mask == other for other in bad)
        require(row["minimal"] == minimal, "Minimal subset")
        if fails:
            bad.append(mask)
    if r.get("range") is not None:
        check_range(r, a, ids)
    return dict(states=n, boundaries=len(r["tree"]), subsets=len(r["subsets"]),
                modes=counts, settings=len(r.get("range", {}).get("bands", [])))


if __name__ == "__main__":
    raw = sys.stdin.buffer.read(2*1024*1024+1)
    require(len(raw) <= 2*1024*1024, "Use a certificate up to 2 MiB")
    print(json.dumps(check(json.loads(raw))))
