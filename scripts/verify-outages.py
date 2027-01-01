"""Compare cumulative downtime with an independent 1,024-state chain.

Use NumPy and SciPy from the repository root. The predicted distributions
use a count model, Poisson clock expansion and Bernstein convolution. Here
every physical replica has its own bit. For each test frequency propagate
exp(z * total downtime) directly on that labelled state space. The test
covers all inspection prefixes, fixed and state-dependent priorities,
both possible endpoint masses and several compression orders.
"""
import argparse
import json
import runpy
from pathlib import Path
from subprocess import check_output

import numpy as np
from scipy.interpolate import BPoly
from scipy.optimize import brentq
from scipy.sparse import diags
from scipy.sparse.linalg import expm_multiply
from scipy.special import roots_legendre

base = runpy.run_path("scripts/verify-repairs.py")
down, counts = base["down"], base["counts"]
nodes, weights = roots_legendre(112)
modes = [-1, -4, -20, .75j, 2.25j, np.pi*1.5j, np.pi*3j, np.pi*7j, np.pi*15j, np.pi*32j]


def probability_law(state):
    horizon, panels = state["horizon"], state["inspections"]
    return BPoly(np.array(state["coefficients"]).T, np.linspace(0, horizon, panels+1))


def transform(curve, z):
    # E(exp(zD)) = 1 + z * integral exp(zt) P(D>t) dt. This also
    # works at atoms at zero or at the end of the shift.
    a = curve.x[:-1, None]
    half = np.diff(curve.x)[:, None]/2
    t = a + (nodes + 1)*half
    return 1 + z*np.sum(np.exp(z*t)*curve(t)*weights*half)


def quantify(curve, budget=35):
    end = curve.x[-1]
    def chance(t):
        return float(curve(t)) if t < end else 0.
    def above(t):
        return float(curve.integrate(t, end)) if t < end else 0.
    if chance(0) <= .05:
        q = 0.
    elif curve(end) >= .05:
        q = end
    else:
        q = brentq(lambda t: float(curve(t)) - .05, 0., end, xtol=1e-12)
    risk = chance(budget)
    return dict(mean=above(0), chance=risk, worst=float(q + above(q)/.05), q=float(q),
                over=above(budget), conditional=budget + above(budget)/risk if risk else None,
                unbroken=1-chance(0), all=float(curve(end)), horizon=float(end),
                plot=[chance(t) for t in np.linspace(0, end, 161)[:-1]]+[float(curve(end)), 0.])


def verify(case, sampled=None):
    spec = case["spec"]
    dt = spec["hours"]/spec["reviews"]
    controls = spec["policies"]
    generators = [base["generator"](spec, p["priority"])[0].T.tocsr() for p in controls]
    target = np.array([g["failed"] for g in spec["groups"]])
    start = np.flatnonzero((counts == target).all(axis=1))[0]
    # Use the decision table exactly as published, including tied minima.
    by_id = {tuple(c): i for i, c in enumerate(case["counts"])}
    policy = np.array(case["choices"])[:, [by_id[tuple(c)] for c in counts]]
    if case["rule"] != "responsive":
        policy.fill(next(i for i, r in enumerate(controls) if r["id"] == case["rule"]))
    curves = list(map(probability_law, case["states"]))
    assert len(curves) == len(policy) == spec["reviews"]
    errors, relative, checks = [], [], []
    for mode in modes:
        z = mode/(spec["hours"]*60)
        # Apply the Feynman-Kac diagonal in minutes per hour. Split at
        # inspections before exponentiating so each rule remains active
        # until the next observation even when several parts change.
        terms = [(a + diags(down.astype(float)*z*60))*dt for a in generators]
        p = np.zeros(len(down), dtype=complex)
        p[start] = 1.
        for step, (choice, curve) in enumerate(zip(policy, curves, strict=True)):
            after = np.zeros_like(p)
            for i in np.unique(choice):
                selected = p*(choice == i)
                if np.any(selected):
                    after += expm_multiply(terms[i], selected)
            p = after
            actual = transform(curve, z)
            error = float(abs(p.sum() - actual))
            bound = 3.e-10 + abs(z)*curve.x[-1]*case["states"][step]["error"]
            if error > bound:
                raise ValueError((case["id"], step, mode, error, bound))
            errors.append(error)
            relative.append(error/bound)
    for curve, state in zip(curves, case["states"], strict=True):
        row = quantify(curve)
        if abs(row["mean"] - state["mean"]) > state["horizon"]*state["error"] + 1.e-9:
            raise ValueError("Mean outside envelope")
        checks.append(row)
    report = dict(id=case["id"], states=len(down), comparisons=len(errors), maxError=max(errors),
                  maxErrorToMargin=max(relative), checks=checks)
    if sampled:
        curve = curves[-1]
        eps = float(np.sqrt(np.log(2.e5)/(2*sampled["samples"])))
        deltas, integrals = [], []
        for t, exceed, loss in zip(sampled["thresholds"], sampled["exceed"], sampled["excess"], strict=True):
            assert t < curve.x[-1]
            deltas.append(float(abs(curve(t)-exceed)))
            integrals.append(float(abs(curve.integrate(t, curve.x[-1])-loss)/(curve.x[-1]-t)))
        if max(deltas+integrals) > eps + case["states"][-1]["error"]:
            raise ValueError("Labelled simulation differs beyond DKW allowance")
        report.update(samples=sampled["samples"], jumps=sampled["events"], sampledError=max(deltas),
                      lossErrorFraction=max(integrals), allowance=eps)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--input", type=Path, help="Optional saved replay-outages.mjs JSON lines.")
    parser.add_argument("--sampled", type=Path, help="Optional simulate-outages.py JSON lines.")
    args = parser.parse_args()
    lines = (args.input.read_bytes() if args.input else check_output(["node", "scripts/replay-outages.mjs"]))
    simulations = {}
    if args.sampled:
        for line in args.sampled.read_text().splitlines():
            sample = json.loads(line)
            simulations[sample["case"]] = sample
    results = []
    for line in lines.splitlines():
        data = json.loads(line)
        result = verify(data, simulations.pop(data["id"], None))
        print(json.dumps({k: v for k, v in result.items() if k != "checks"}, allow_nan=False), flush=True)
        results.append(result)
    if simulations or not results:
        raise ValueError("Unmatched input")
    if args.evidence:
        args.evidence.write_text(json.dumps(results, allow_nan=False)+"\n", encoding="utf8")
