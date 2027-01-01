"""Replay Fabric1 rate evidence with independent occupation integrals.

The reference replay uses a dense state vector, the entire clock path,
and a log-domain mixture with SciPy roots. For a reproducible stress test
pass --simulate. Run from the TypeScript project root with NumPy and SciPy.
"""
import argparse
import json
from pathlib import Path
from subprocess import check_output

import numpy as np
from scipy.special import gammaln, logsumexp
from scipy.optimize import brentq

B = np.array([1/60, 1., 24., 168., 8760.])
HOUR = 3600000
ORIGINAL = np.array([[.01, .01, .0625, .0625, .125, .125], [1, 1, .5, .5, 1, 1]])


def mixture(n, t):
    return gammaln(n+1) + logsumexp(np.log(B) - (n+1)*np.log(t+B)) - np.log(len(B))


def roots(n, t, k, level):
    limit = np.log(k/(1-level))
    constant = mixture(n, t) - limit
    if n == 0:
        return [0., -constant/t]
    center = np.log(n/t)
    def fn(log_rate):
        return constant + t*np.exp(log_rate) - n*log_rate
    return np.exp([brentq(fn, center-100, center, xtol=1.e-14),
                   brentq(fn, center, center+12, xtol=1.e-14)])


def replay(log):
    # Independent forward integration. Advance ALL parts at each change,
    # recording the actual exposure on each side of the reserved cutoff.
    size, split = log["sizes"], log["split"]
    members = sum(size)
    state = np.array(["UQR?".index(c) for c in log["initial"]])
    span = log["duration"]
    assert split == 60*24*HOUR and span == 90*24*HOUR
    days = np.zeros((90, members, 6), dtype=np.int64)
    idx = np.arange(members)
    t = 0
    for after, i, code in [*log["changes"], (span, None, None)]:
        while after > t:
            day = t//(24*HOUR)
            end = min(after, (day+1)*24*HOUR)
            days[day, idx, state] += end-t
            t = end
        if i is None:
            break
        next_state = "UQR?".index(code)
        if 3 not in (state[i], next_state):
            row = (after-1)//(24*HOUR)
            if state[i] == 0:
                days[row, i, 4] += 1
            if next_state == 0:
                assert state[i] == 2
                days[row, i, 5] += 1
        state[i] = next_state
    assert (days[:, :, :4].sum(axis=2) == 24*HOUR).all()
    assert (days[:, :, 2].sum(axis=1) <= 24*HOUR).all()
    grouped = np.add.reduceat(days, np.cumsum([0, *size[:-1]]), axis=1)
    return days, grouped[:60].sum(axis=0), grouped[60:].sum(axis=0)


def audit(example):
    log = example["log"]
    days, fit, test = replay(log)
    result = example["response"]
    assert fit.tolist() == result["evidence"]["fit"]
    assert test.tolist() == result["evidence"]["test"]
    gain = 0.
    flagged = 0
    rows = []
    for i, at_risk in enumerate([0, 2]):
        for j, (a, b) in enumerate(zip(fit, test, strict=True)):
            n, hours = int(a[4+i]), float(a[at_risk]/HOUR)
            observed, later = int(b[4+i]), float(b[at_risk]/HOUR)
            rate, base = n/hours, ORIGINAL[i, j]
            low, high = roots(n, hours, 12, .95)
            # Evaluate each path log likelihood separately.
            delta = (observed*np.log(rate) - later*rate) - (observed*np.log(base) - later*base)
            reported = result["groups"][j][["failures", "repairs"][i]]
            for name, value in zip(["rate", "low", "high", "gain", "hours", "heldHours"],
                                   [rate, low, high, delta, hours, later], strict=True):
                np.testing.assert_allclose(reported[name], value, atol=2.e-11, rtol=1.e-10)
            reading = "Higher" if low > base else "Lower" if high < base else "In range"
            flagged += int(reading != "In range")
            gain += delta
            rows.append(dict(rate=rate, base=base, n=n, hours=hours, low=low, high=high,
                             later=later, count=observed, gain=delta, finding=reading,
                             wide=list(roots(n, hours, 12, .99))))
    assert result["summary"]["flagged"] == flagged
    assert abs(gain - result["summary"]["gain"]) < 1.e-8
    return dict(rows=rows, fit=fit.tolist(), test=test.tolist(), gain=gain, flagged=flagged,
                days=days.sum(axis=1).tolist(), member=days[:, 5, :].tolist())

def stress(seed=607549, trials=8192, size=12):
    # Twelve constant exponential clocks per synthetic study. Inspect
    # each of the first 64 jumps both just before and after the event
    # and stop at any false exclusion. This stresses repeated looks.
    rng = np.random.default_rng(seed)
    rates = np.exp(np.linspace(np.log(1.e-3), np.log(100.), size))
    elapsed = np.zeros((trials, size))
    rejected = np.zeros(trials, dtype=bool)
    threshold = np.log(size/.05)
    for n in range(64):
        elapsed += rng.exponential(size=(trials, size))/rates
        terms = np.array([np.log(b) for b in B])
        values = np.log(elapsed[:, :, None]+B)
        for count in [n, n+1]:
            ratio = (gammaln(count+1) - np.log(len(B)) - count*np.log(rates) + rates*elapsed +
                     logsumexp(terms-(count+1)*values, axis=2))
            rejected |= np.any(ratio > threshold, axis=1)
    assert rejected.mean() < .06
    return dict(trials=trials, clocks=size, readings=trials*size*128,
                excluded=int(rejected.sum()), fraction=float(rejected.mean()))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path)
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--simulate", action="store_true")
    args = parser.parse_args()
    body = (args.input.read_bytes() if args.input else
            check_output(["node", "scripts/replay-rate-evidence.mjs"]))
    lines = body.splitlines()
    models = [audit(json.loads(raw)) for raw in lines[:2]]
    assert models[0]["fit"] == models[1]["fit"]
    assert models[0]["gain"] > 0 > models[1]["gain"]
    errors = []
    for line in lines[2:]:
        row = json.loads(line)
        target = np.array(roots(row["n"], row["hours"], row["groups"], row["q"]))
        delta = np.abs(np.array([row["low"], row["high"]]) - target)
        errors.extend(delta/np.maximum(1.e-300, target))
    assert len(errors) == 4032 and max(errors) < 1.e-8, max(errors)
    if args.evidence:
        args.evidence.write_text(json.dumps(models, allow_nan=False)+"\n", encoding="utf8")
    print(json.dumps(dict(studies=len(models), gains=[m["gain"] for m in models],
                          endpoints=len(errors), maxRelativeError=max(errors)), allow_nan=False), flush=True)
    if args.simulate:
        print(json.dumps(stress()))
