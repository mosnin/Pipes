"""Independent closed-form solution, singular values and decision boundary."""

import json
import math
import sys

import numpy as np

sys.path.insert(0, sys.argv[1])
from structures import analyze
from structures.contracts import validate

samples = json.load(sys.stdin)
errors = {}


def compare(label, observed, expected, tolerance):
    # Compare all entries in units of the largest reference element.
    ref = np.asarray(expected)
    largest = np.max(np.abs(ref))
    scale = largest if largest > 0 else 1.0
    discrepancy = float(np.max(np.abs(observed - ref)) / scale)
    if not discrepancy <= tolerance:
        raise ValueError((label, discrepancy, tolerance))
    errors[label] = max(errors.get(label, 0), discrepancy)


for data in samples["matrices"]:
    m = np.asarray(data["rows"])
    singular = np.linalg.svd(m, compute_uv=False)
    complete = np.pad(singular, (0, m.shape[1] - len(singular)))
    rank = int((singular > max(1e-10, singular[0] * 1e-6)).sum())
    if data["rank"] != rank:
        raise ValueError(("matrix rank", data["rank"], rank))
    compare("matrixPeak", data["peak"], singular[0], 1e-11)
    compare("matrixDirection", np.linalg.norm(m @ data["pattern"]), singular[0], 1e-11)
    compare("matrixSpectrum", data["rms"], complete, 1e-7)

points = 0
for data in samples["networks"]:
    # A is -I plus one weighted shift in units of a single time constant.
    # N^4=0, hence only four terms in the exponential can contribute.
    k = data["count"]
    points += k
    u = np.arange(k) * .025 / data["lag"]
    x = np.zeros((k, 4, 4))
    for i in range(4):
        for j in range(i, 4):
            x[:, j, i] = (np.exp(-u) * u ** (j-i) / math.factorial(j-i)
                          * math.prod(data["gains"][i:j])
                          * data["inputs"][i] / data["outputs"][j])
    peak = np.linalg.svd(x, compute_uv=False)[:, 0]
    fixed = np.linalg.norm(x @ data["pattern"], axis=1)
    stack = x.copy()
    stack[[0, -1]] /= np.sqrt(2)
    ref = np.linalg.svd(stack.reshape(-1, 4), compute_uv=False) / math.sqrt(k-1)
    compare("localEnvelope", data["envelope"], peak, 1e-5)
    compare("signedPositive", data["plus"], fixed, 1e-5)
    compare("signedNegative", data["minus"], fixed, 1e-5)
    compare("windowSpectrum", data["rms"], ref, 1e-5)
    if data["rank"] != 4 or abs(np.linalg.norm(data["pattern"]) - 1) > 1e-12:
        raise ValueError("rank or replay direction")

result = analyze(validate(samples["model"]))
decisions = {"totals": result["baseline"]["status"]}
for variant in result["variants"]:
    if len(variant["edits"]) == 1:
        decisions[variant["edits"][0]] = variant["status"]
if decisions != {"totals": "infeasible", "late": "infeasible", "level": "feasible"}:
    raise ValueError(decisions)
print(json.dumps({"numpy": np.__version__, "fineSamples": points,
                  "rankAgreements": len(samples["matrices"]) + len(samples["networks"]),
                  "maximumRelativeErrors": errors, "observations": decisions}))
