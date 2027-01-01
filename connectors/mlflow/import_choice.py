"""Recompute a read-only policy summary and track deadline tradeoffs locally.

The export carries numerical observations only. Verify the full policy
against the original revision in Studio to check models and decisions.
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "fabric1.choice-metrics.v1"
LIMIT = 256 * 1024
UNIT = 10**9


def require(ok):
    if not ok:
        raise ValueError("Inconsistent policy measurements")


def unique(items):
    result = dict(items)
    require(len(result) == len(items))
    return result


def check(x, lo=0, hi=UNIT):
    require(type(x) is int and lo <= x <= hi)
    return x


def analyze(data):
    fields = "format conditions options open checks states operations limit wait fixed lower frontier ledger"
    require(type(data) is dict and set(data) == set(fields.split()) and data["format"] == FORMAT)
    n = check(data["conditions"], 2, 4096)
    m = check(data["options"], 2, 24)
    unresolved = check(data["open"], 0, n*m)
    checks = check(data["checks"], 0, 128)
    require(not checks or checks == n*m)
    states = check(data["states"], 1, 40_000)
    operations = check(data["operations"], n*m, 16_000_000)
    wait, limit = check(data["wait"]), check(data["limit"])
    fixed, lower = data["fixed"], data["lower"]
    if fixed is not None:
        check(fixed, 0, 2*UNIT)
    if lower is not None:
        check(lower, 0, 11*UNIT)

    frontier, ledger = data["frontier"], data["ledger"]
    require(type(frontier) is list and len(frontier) <= 256 and type(ledger) is list)
    delays, losses = [], []
    upper, minimum, used = None, None, None
    for item in frontier:
        require(type(item) is list and len(item) == 2)
        deadline = check(item[0], 0, 8*UNIT)
        cost = check(item[1], 0, 18*UNIT)
        require(not delays or (deadline > delays[-1] and cost < losses[-1]))
        if deadline <= wait:
            upper, used = cost, deadline
        if minimum is None and cost <= limit:
            minimum = deadline
        delays.append(deadline)
        losses.append(cost)
    if fixed is not None:
        require(delays and delays[0] == 0 and losses[0] <= fixed)
    require(upper is None or (lower is not None and lower <= upper))
    require(unresolved or lower == upper)
    require(len(ledger) == (0 if upper is None else n))
    rows = []
    for item in ledger:
        require(type(item) is list and len(item) == 4)
        questions = check(item[3], 0, 8)
        extra = check(item[0], 0, 2*UNIT)
        fee, delay = check(item[1], 0, questions*UNIT), check(item[2], 0, used)
        require(delay <= questions*UNIT)
        rows.append((extra+fee+delay, extra, fee, delay, questions))
    if rows:
        require(max(r[0] for r in rows) == upper and max(r[3] for r in rows) == used)
        require(all(r[4] for r in rows) or (not any(r[4] for r in rows) and fixed == upper))

    ready = upper is not None and upper <= limit
    hold = lower is None or lower > limit
    require(ready == (minimum is not None and minimum <= wait))
    kind = "ready" if ready else "hold" if hold else "open"
    stats = {"states": states, "operations": operations, "checks": checks, "open_cells": unresolved,
             "regret_limit": limit, "max_wait": wait, "replayed": len(rows),
             "breakpoints": len(frontier), "ready": int(ready), "hold": int(hold),
             "unresolved": int(kind == "open")}
    for name, value in (("fixed", fixed), ("lower", lower), ("upper", upper),
                        ("first_acceptable_wait", minimum), ("used_wait", used)):
        if value is not None:
            stats[name] = value
    if fixed is not None:
        stats["improvement"] = fixed - upper
    if rows:
        stats["cases_at_worst"] = sum(r[0] == upper for r in rows)
        stats["max_readings"] = max(r[4] for r in rows)
    history = {"deadline": delays, "minimax_upper": losses} if delays else {}
    # Group by actual number of readings, keeping the local comparison
    # bounded even for 4,096 conditions. No labels or weights are inferred.
    children = []
    for count in sorted({r[4] for r in rows}):
        group = [r for r in rows if r[4] == count]
        child = {"conditions": len(group), "worst": max(r[0] for r in group),
                 "max_extra": max(r[1] for r in group), "max_fee": max(r[2] for r in group),
                 "max_delay": max(r[3] for r in group)}
        children.append(Reading("Readings "+str(count), {"count": count}, child))
    root = Reading("Operating policy", {"conditions": n, "options": m}, stats, history)
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, {"status": kind, "lower": lower, "upper": upper,
                                  "minimum_wait": minimum, "choices_checked": False}), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "choice_v1")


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
        parser.exit(2, "Expected a consistent numeric policy review up to 256 KiB.\n")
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
            result = push(mlflow, study, digest, "Fabric1 operating policies", args.audit)
        print(json.dumps({**result, **summary}, allow_nan=False))
    except Exception as error:
        print("Policy tracking failed. Check the local database and recorded histories.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
