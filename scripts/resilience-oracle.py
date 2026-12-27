"""Closed-form replenishment trajectories and exact finite separation."""
import json
import math
import sys
from collections import Counter

import numpy as np

sys.path.insert(0, sys.argv[1])
from structures.decisive import cheapest

samples = json.load(sys.stdin)
totals, errors = Counter(), Counter()


def reference(screen, n):
    # An always-passing witness separates rejections even on infeasible grids.
    # No observation of the selected design or any reserved case is supplied.
    rows = [int(x) for x in screen["masks"]]
    facts = {f"c{i:02}": (1, 0, [bool(x & (1 << k)) for k in range(n)] + [False])
             for i, x in enumerate(rows)}
    truth = [any(values[k] for _, _, values in facts.values()) for k in range(n)] + [False]
    best = cheapest(truth, facts, 1)
    assert best["choices"] == [f'c{c["index"]:02}' for c in screen["cases"]]
    assert screen["simulations"] == 2*n*best["cost"]
    totals["exactScreens"] += 1


def compare(name, got, expected, tolerance=4e-6):
    error = float(np.max(np.abs(np.asarray(got)-expected)/np.maximum(1., np.abs(expected))))
    errors[name] = max(errors[name], error)
    if error > tolerance:
        raise AssertionError((name, error, got, expected))


def matrix(gains, dt):
    u = np.arange(0., 14.+.1*dt, dt)
    a = np.zeros((len(u), 4, 4))
    for i in range(4):
        for j in range(i, 4):
            a[:, j, i] = (np.exp(-u) * u**(j-i) / math.factorial(j-i) * math.prod(gains[i:j]))
    return u+2, a


def verify_stress(spec, times, state, saved):
    totals["trajectories"] += 1
    totals["samples"] += len(times)
    norm = np.linalg.norm(state/10., axis=1)
    peak = np.argmax(norm)
    start = np.where(times >= 12-1e-10)[0][0]
    tail = start + np.argmax(norm[start:])
    outside = np.where(norm > spec["band"])[0]
    back = outside[-1]+1 if len(outside) else 0
    compare("peak", saved["peak"], norm[peak])
    compare("tail", saved["tail"], norm[tail])
    compare("last", saved["last"], norm[-1])
    compare("peakTime", saved["peakAt"], times[peak], 1e-11)
    compare("tailTime", saved["tailAt"], times[tail], 1e-11)
    if back < len(times):
        compare("returnTime", saved["returned"], times[back], 1e-11)
    else:
        assert "returned" not in saved
    assert saved["within"] == (norm[peak] <= spec["limit"] and norm[tail] <= spec["band"])
    assert saved["signal"] == np.argmax(np.abs(state[peak]))
    compare("dominant", saved["change"], state[peak, saved["signal"]])
    return [100+max(0., state[:, -1].max()), 100+state[-1, 0], 100+state[-1, -1], norm[peak], norm[tail]]


for row in samples["examples"]:
    p = row["packet"]
    spec = p["resilience"]
    totals[spec["status"]] += 1
    reference(row["screen"], len(p["models"]))
    models = []
    for m in p["models"]:
        params = dict(p["paired"]["baseline"])
        params.update(dict(m["parameters"]))
        g = [params[k] for k in (3, 6, 9)]
        models.append([matrix(g, dt) for dt in (.05, .025)])
    for c in p["cases"]:
        vector = spec["vectors"][c["condition"]]
        times, transition = models[c["model"]][int(c["phase"] == "finer")]
        values = verify_stress(spec, times, transition@vector, c["stress"])
        compare("measurements", c["values"], values)
    for r in spec["history"]:
        totals["challenges"] += 1
        model = models[r["candidate"]]
        _, singular, vectors = np.linalg.svd(model[1][1])
        t = np.argmax(singular[:, 0])
        compare("estimated", r["estimated"], singular[t, 0])
        # With repeated top singular values the reported direction need
        # not be unique. Test the achieved gain instead of comparing signs.
        compare("direction", np.linalg.norm(model[1][1][t]@r["delta"])/10., singular[t, 0])
        for replay in r["replays"]:
            for (times, transition), key in zip(model, ["coarse", "stress"], strict=True):
                verify_stress(spec, times, (transition@r["delta"])*replay["sign"], replay[key])
for row in samples["screens"]:
    reference(row["screen"], row["n"])
print(json.dumps(dict(counts=totals, maxScaledError=errors)))
