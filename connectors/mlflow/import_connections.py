"""Recompute connection effects and log one numeric measurement to local MLflow."""
from __future__ import annotations

import argparse
import fcntl
from fractions import Fraction
import hashlib
from itertools import combinations, permutations
import json
import math
import os
from pathlib import Path
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "fabric1.connection-metrics.v1"
LIMIT = 32768


def require(value):
    if not value:
        raise ValueError("Inconsistent connection study")


def unique(items):
    result = dict(items)
    require(len(result) == len(items))
    return result


def fields(obj, names):
    require(type(obj) is dict and set(obj) == set(names.split()))


def count(value, maximum):
    require(type(value) is int and 0 <= value <= maximum)
    return value


def real(value):
    require(type(value) in (float, int) and abs(value) <= 1e100 and math.isfinite(value))
    return value


def vector(values, length):
    require(type(values) is list and len(values) == length)
    return values


def explain(values, size):
    # Independent exact arithmetic on the supplied binary64 readings.
    # Enumerate every order. A pair's context precedes its first member.
    amounts = list(map(Fraction, values))
    singles = [amounts[1 << j] - amounts[0] for j in range(size)]
    pairs = list(combinations(range(size), 2))
    shares, terms = [Fraction()] * size, [Fraction()] * len(pairs)
    for order in permutations(range(size)):
        before, used = [0] * size, 0
        for j in order:
            before[j] = used
            used |= 1 << j
            shares[j] += amounts[used] - amounts[before[j]]
        for k, (i, j) in enumerate(pairs):
            prior = before[i] & before[j]
            a, b = 1 << i, 1 << j
            terms[k] += amounts[prior | a | b] - amounts[prior | a] - amounts[prior | b] + amounts[prior]
    orders = math.factorial(size)
    delta = amounts[-1] - amounts[0]
    require(sum(shares) == delta * orders)
    require(sum(terms) + sum(singles) * orders == delta * orders)
    return {"change": float(delta), "alone": list(map(float, singles)),
            "shares": [float(x / orders) for x in shares], "pairs": [float(x / orders) for x in terms]}


def resolution(raw, size):
    fields(raw, "runs change alone shares pairs")
    rows = vector(raw["runs"], 1 << size)
    values, status = [], []
    for row in rows:
        value, passed, checks, negative, shortages = vector(row, 5)
        values.append(real(value))
        count(checks, 1000000)
        count(passed, checks)
        count(negative, 1600)
        count(shortages, 16)
        status.append(int(passed != checks or negative > 0 or shortages > 0))
    require(len({row[2] for row in rows}) == 1)
    calculated = explain(values, size)
    # The producer uses floating-point differences and compensated sums.
    # Accept only rounding error relative to the scale of these inputs.
    tolerance = 64 * math.ulp(max(1., *(abs(v) for v in values)))
    require(abs(real(raw["change"]) - calculated["change"]) <= tolerance)
    for name in ("alone", "shares", "pairs"):
        expected = calculated[name]
        vector(raw[name], len(expected))
        for value, ref in zip(raw[name], expected, strict=True):
            require(abs(real(value) - ref) <= tolerance)
    return {**calculated, "values": values, "held": status}


def analyze(data):
    fields(data, "format status external_action_authorized signals measure main half held changed_verdicts")
    require(data["format"] == FORMAT and data["status"] == "hold" and data["external_action_authorized"] is False)
    index = count(data["measure"], 63)
    n = count(data["signals"], 6)
    require(n > 0)
    total = 1 << n
    main = resolution(data["main"], n)
    half = resolution(data["half"], n) if data["half"] is not None else None
    studies = [main] + ([half] if half else [])
    held = sum(max(run["held"][i] for run in studies) for i in range(total))
    changed = sum(half["held"][i] != main["held"][i] for i in range(total)) if half else 0
    require(held == count(data["held"], total))
    require(changed == count(data["changed_verdicts"], total))
    params = {"signals": n, "measure": index, "refined": int(bool(half))}
    metrics = {"orders": math.factorial(n), "sets": total, "simulations": total * len(studies),
               "held_sets": held, "changed_verdicts": changed}
    histories = {"outcomes": main["values"], "held": main["held"]}
    if half:
        histories.update(fine_outcomes=half["values"], fine_held=half["held"])
        metrics["max_drift"] = max(abs(x - y) for k in ("values", "shares", "pairs")
                                   for x, y in zip(main[k], half[k], strict=True))
    for r, prefix in zip(studies, ("", "fine_")):
        metrics.update({prefix + "separate": r["values"][0], prefix + "connected": r["values"][-1],
                        prefix + "change": r["change"], prefix + "joint": math.fsum(r["pairs"])})
        for (i, j), value in zip(combinations(range(n), 2), r["pairs"], strict=True):
            metrics[f"{prefix}pair_{i}_{j}"] = value
    root = Reading("Connection effects", params, metrics, histories)
    children = []
    for i in range(n):
        m = {}
        for r, prefix in zip(studies, ("", "fine_")):
            m[prefix + "share"] = r["shares"][i]
            m[prefix + "alone"] = r["alone"][i]
            m[prefix + "last"] = r["values"][-1] - r["values"][(total - 1) ^ (1 << i)]
        children.append(Reading(f"Signal {i + 1}", {"index": i}, m))
    report = {**params, "combinations": total, "held_sets": held, "changed_verdicts": changed,
              "change": metrics["change"], "joint": metrics["joint"], "held": True}
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, report), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "connection_v1")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Verify the numeric study without opening a tracker")
    mode.add_argument("--audit", action="store_true", help="Verify recorded runs and histories without logging metrics")
    parser.add_argument("--directory", type=Path, default=Path(".fabric1-mlflow"))
    args = parser.parse_args()
    try:
        study, digest = load(args.file)
    except (ValueError, OverflowError, OSError, RecursionError, TypeError, KeyError, RuntimeError):
        parser.exit(2, "Expected a consistent numeric connection study up to 32 KiB.\n")
    summary = {"valid": True, **study.report}
    if args.check:
        print(json.dumps(summary, allow_nan=False))
        return
    os.umask(0o077)
    try:
        home = args.directory.resolve()
        require(not args.audit or (home / "fabric1.db").is_file())
        home.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (home / ".fabric1.lock").open("a") as guard:
            fcntl.flock(guard.fileno(), fcntl.LOCK_EX)
            mlflow = configure(home, False)
            result = push(mlflow, study, digest, "Fabric1 connection effects", args.audit)
        print(json.dumps({**result, **summary}, allow_nan=False))
    except Exception as error:
        print("Connection study tracking failed. Check the local database and recorded histories.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
