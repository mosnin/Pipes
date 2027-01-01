"""Check the numerical ledger for a simulated setting change before local MLflow import."""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "fabric1.sensitivity-metrics.v1"
LIMIT = 32768


def require(value):
    if not value:
        raise ValueError("Inconsistent sensitivity review")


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


def vector(items, length):
    require(type(items) is list and len(items) == length)
    return [real(x) for x in items]


def close(x, y, scale=0):
    require(abs(x - y) <= 1e-9 * max(1, scale, abs(x), abs(y)))


def timeline(packet, slope, metrics, history):
    pos, neg = vector(packet["initial"], 2)
    require(pos >= 0 >= neg)
    initial = pos + neg
    bins = packet["bins"]
    require(type(bins) is list and len(bins) <= 32)
    values = [pos, neg]
    last = None
    for row in bins:
        lo, hi, up, down = vector(row, 4)
        require(count(lo, 20000) <= count(hi, 20000) and up >= 0 >= down)
        require(last is None or lo == last + 1)
        last = hi
        values.extend((up, down))
        for key, value in zip(("first_step", "last_step", "positive", "negative", "net"),
                              (lo, hi, up, down, up + down), strict=True):
            history.setdefault(key, []).append(value)
    mass = math.fsum(abs(v) for v in values)
    close(math.fsum(values), slope, mass)
    metrics.update(initial=initial, windows=len(bins), absolute_mass=mass,
                   cancelled_fraction=max(0, 1 - abs(slope) / mass) if mass else 0)


def probes(packet, slope, value, metrics):
    tests, label = packet["probes"], packet["probe_status"]
    require(type(tests) is list and len(tests) <= 2)
    if packet["whole"]:
        require(label == "discrete" and not tests)
        return
    if not tests:
        require(label in ("budget", "refused"))
        return
    consistent, resolved, flat = True, True, slope == 0
    for i, row in enumerate(tests):
        h, low, high, moved = vector(row, 4)
        require(h >= 4.99e-10)
        if i:
            require(h == tests[0][0] / 2)
        left = (value - low) / h
        right = (high - value) / h
        floor = 256 * sys.float_info.epsilon * max(1, abs(value), abs(low), abs(high)) / h
        size = max(abs(slope), abs(left), abs(right))
        tolerance = floor + size * 0.0005
        consistent &= count(moved, 1) == 0 and max(abs(left - slope), abs(right - slope)) <= tolerance
        resolved &= size > 4 * floor
        flat &= left == 0 and right == 0
        metrics.update({f"left_{i}": left, f"right_{i}": right, f"moved_{i}": moved, f"step_{i}": h})
    status = "disagreement" if not consistent else "matched" if resolved else "flat" if flat else "precision"
    require(status == label or (label == "refused" and len(tests) == 1))
    metrics["agreement"] = int(label == "matched")


def replay(packet, slope, value, metrics, histories):
    trial = packet["trial"]
    if trial is None:
        return []
    fields(trial, "planned delta estimate complete cases")
    delta, expected = real(trial["delta"]), real(trial["estimate"])
    require(delta != 0 and (not packet["whole"] or int(delta) == delta))
    close(value + delta * slope, expected)
    planned = count(trial["planned"], 50)
    require(planned >= 2 and planned % 2 == 0)
    rows = trial["cases"]
    require(type(rows) is list and len(rows) <= planned)
    require(type(trial["complete"]) is bool)
    metrics.update(change=delta, predicted=expected, planned=planned, evaluated=len(rows),
                   complete=int(trial["complete"]))
    issues = 0
    children = []
    for i, row in enumerate(rows):
        before, after, prior, passed, tested, lost, met, issue = vector(row, 8)
        require(packet["half"] is not None)
        if i < 2:
            close(before, packet["half"]["value"] if i else value)
            metrics["error_half" if i else "error"] = after - expected
        require(count(tested, 100000) == rows[0][4])
        count(prior, tested)
        count(passed, tested)
        count(lost, min(prior, tested - passed))
        count(met, min(passed, tested - prior))
        if passed < tested:
            require(issue == 1)
        issues += count(issue, 1)
        for key, result in zip(("before", "after", "prior", "passed", "tested", "lost", "restored", "held"),
                               row, strict=True):
            histories.setdefault(key, []).append(result)
        if i % 2:
            a = rows[i - 1]
            children.append(Reading(f"Case {i // 2 + 1}", {"case": i // 2},
                                    {"change": a[1] - a[0], "fine_change": after - before,
                                     "drift": after - a[1], "lost": a[5], "restored": a[6],
                                     "failed_grids": a[7] + issue}))
    require(trial["complete"] == (len(rows) == planned and not issues))
    metrics["held_cases"] = issues
    return children


def analyze(data):
    fields(data, "format status external_action_authorized copies whole dt value slope ties cautions "
                 "half initial bins probes probe_status trial")
    require(data["format"] == FORMAT and data["status"] == "hold" and data["external_action_authorized"] is False)
    require(type(data["whole"]) is bool and count(data["copies"], 1600) > 0)
    dt = real(data["dt"])
    require(dt > 0)
    value, slope = real(data["value"]), real(data["slope"])
    metrics = {"value": value, "slope": slope, "ties": count(data["ties"], 20000),
               "cautions": count(data["cautions"], 8), "dt": dt}
    half = data["half"]
    if half is not None:
        fields(half, "value slope ties cautions")
        metrics.update(fine_value=real(half["value"]), fine_slope=real(half["slope"]),
                       fine_ties=count(half["ties"], 20000), fine_cautions=count(half["cautions"], 8),
                       slope_drift=half["slope"] - slope)
    history = {}
    timeline(data, slope, metrics, history)
    probes(data, slope, value, metrics)
    children = replay(data, slope, value, metrics, history)
    params = {"copies": data["copies"], "whole": int(data["whole"]), "probe": data["probe_status"]}
    root = Reading("Sensitivity review", params, metrics, history)
    report = {**params, "windows": metrics["windows"], "observed": metrics.get("evaluated", 0),
              "held_cases": metrics.get("held_cases", 0), "held": True}
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, report), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "sensitivity_v1")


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
        parser.exit(2, "Expected a consistent numeric sensitivity review up to 32 KiB.\n")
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
            result = push(mlflow, study, digest, "Fabric1 sensitivity reviews", args.audit)
        print(json.dumps({**result, **summary}, allow_nan=False))
    except Exception as error:
        print("Sensitivity tracking failed. Check the local database and recorded histories.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
