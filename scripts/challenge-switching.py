"""Development comparison. Read output from sample-switching.mjs on stdin.
Uses the independent interval checker, SciPy and NumPy.
"""
from collections import Counter
from pathlib import Path
from copy import deepcopy
import json
import math
import runpy
import sys
import numpy as np
from scipy.linalg import expm, eigvals

module = runpy.run_path(str(Path(__file__).with_name("verify-switching.py")))
check = module["check"]
rng = np.random.default_rng(35)
tally = Counter()
worst = 0.


def as_float(q):
    return float(module["numeric"](q))


def compare(p, expected):
    global worst
    error = np.max(abs(p-expected))/max(1, np.max(abs(p)))
    assert error < 1e-10, error
    worst = max(worst, error)


def challenge(plan, a, energy):
    common = energy["kind"] == "common"
    ps = [np.array([[float(q["lo"])/2**112 for q in r] for r in p]) for p in energy["forms"]]
    for i, j in module["graph"](plan):
        u, v = (ps[0], ps[0]) if common else (ps[i], ps[j])
        for h in rng.uniform(0, 4, 48):
            f = expm((plan["modes"][i]["hold"]+h)*a[i])
            assert np.linalg.eigvalsh(u-f.T @ v @ f)[0] > -1e-10
            tally["uneven_holds"] += 1


def reject(file):
    try:
        check(file)
    except (ValueError, AssertionError):
        tally["edits_rejected"] += 1
        return
    raise AssertionError("altered certificate accepted")


for line in sys.stdin:
    record = json.loads(line)
    if "file" in record:
        file = record["file"]
        result = check(file)
        tally[result["outcome"]] += 1
        r = file["analysis"]
        a = [np.array([[as_float(q) for q in row] for row in m["matrix"]]) for m in r["modes"]]
        if "energy" in r:
            challenge(file["plan"], a, r["energy"])
        if "floor" in r:
            f = r["floor"]
            tally["verified_floors"] += 1
            tally["tight"] += int(f["tight"])
            challenge(f["plan"], a, f["energy"])
            if tally["verified_floors"] == 1:
                x = deepcopy(file)
                x["analysis"]["floor"]["ticks"] -= 1
                reject(x)
                x = deepcopy(file)
                x["analysis"]["floor"]["energy"]["forms"][0][0][0] = dict(lo="-1", hi="-1")
                reject(x)
                x = deepcopy(file)
                x["analysis"]["witness"]["schedule"][0]["duration"] = .01
                reject(x)
                x = deepcopy(file)
                x["analysis"]["witness"]["bound"]["lower"] = 2
                reject(x)
                x = deepcopy(file)
                x["analysis"]["floor"]["failed"]["hold"] = 2.15
                reject(x)
        continue
    tally["products"] += 1
    p = np.eye(len(record["transition"]))
    tr = 0.
    for leg in record["legs"]:
        a = np.asarray(leg["raw"]) * leg["t"]
        f = expm(a)
        compare(f, leg["transition"])
        tally["exponentials"] += 1
        tr += np.trace(a)
        p = f @ p
    compare(p, record["transition"])
    assert abs(record["det"]-math.exp(tr)) < 1e-8
    rho = max(abs(eigvals(p)))
    if "bound" in record:
        assert rho >= record["bound"]["lower"]*(1-1e-10)
        tally["growth_witnesses"] += 1
    elif rho > 1+1e-7:
        tally["no_witness_despite_growth"] += 1
print(dict(tally), "max relative matrix difference", worst)
