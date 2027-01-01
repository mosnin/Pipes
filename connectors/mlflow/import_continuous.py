"""Audit numerical continuous-time summaries and track per-output bounds locally.

This checks internal consistency, not the underlying system equations. Re-run
the full JSON receipt in Fabric1 before treating a finding as verified.
"""
from __future__ import annotations

import argparse
from decimal import Decimal, localcontext
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "fabric1.continuous-metrics.v1"
LIMIT = 32 * 1024
BUDGET = 14_000_000


def require(value):
    if not value:
        raise ValueError("Inconsistent continuous measurements")


def unique(items):
    result = dict(items)
    require(len(result) == len(items))
    return result


def integer(value, lo, hi):
    require(type(value) is int and lo <= value <= hi)
    return value


def real(value):
    require(type(value) is str and len(value) <= 220)
    require(re.fullmatch(r"-?(?:0|[1-9][0-9]{0,79})(?:\.[0-9]{1,145})?(?:e[+-]?[0-9]{1,3})?", value))
    number = Decimal(value)
    require(-269 <= number.adjusted() <= 269 and math.isfinite(float(number)))
    return number


def review_output(row, intervals, index):
    require(type(row) is list and len(row) == 12)
    a, b, lower, minimum, maximum, upper, first, hit, count, left, right, sides = row
    require(a is not None or b is not None)
    lo = real(a) if a is not None else None
    hi = real(b) if b is not None else None
    require(lo is None or hi is None or lo < hi)
    x, m, n, y = map(real, (lower, minimum, maximum, upper))
    require(x <= m <= y and x <= n <= y)
    integer(count, 0, intervals)

    def outside(low, high):
        return (lo is not None and low < lo) or (hi is not None and high > hi)

    require(outside(x, y) == (count > 0) == (first is not None))
    mask = int(lo is not None and m < lo) + 2*int(hi is not None and n > hi)
    require(integer(sides, 0, 3) == mask and (mask > 0) == (hit is not None))
    values = {"min_outer": float(x), "min_attained_upper": float(m),
              "max_attained_lower": float(n), "max_outer": float(y),
              "peak_gap": float(y-n), "trough_gap": float(m-x),
              "open_windows": count, "within": int(not count), "violation": int(hit is not None),
              "lower_crossing": int(bool(sides & 1)), "upper_crossing": int(bool(sides & 2))}
    if first is not None:
        integer(first, 0, intervals-1)
        require(count <= intervals-first)
        values["possible_from"] = first
    if hit is not None:
        integer(hit, first, intervals)
        require(hit == 0 or hit > first)
        values["witness_at"] = hit
    require((left is None) == (right is None))
    values["all_time"] = 0
    if left is not None:
        p, q = real(left), real(right)
        require(p <= q and p <= y and q >= x)
        values.update({"tail_lower": float(p), "tail_upper": float(q),
                       "all_time": int(not count and not outside(p, q))})
    for key, limit in (("lower_limit", lo), ("upper_limit", hi)):
        if limit is not None:
            values[key] = float(limit)
    return Reading("Output "+str(index), {"position": index}, values)


def analyze(data):
    require(type(data) is dict and set(data) == {"format", "duration", "outputs", "passes"})
    require(data["format"] == FORMAT)
    duration = real(data["duration"])
    require(0 < duration <= 1_000_000)
    outputs, passes = data["outputs"], data["passes"]
    require(type(outputs) is list and 1 <= len(outputs) <= 8)
    require(type(passes) is list and 1 <= len(passes) <= 11)
    history = {"resolution": [], "open_windows": [], "work_units": []}
    previous = None
    for row in passes:
        require(type(row) is list and len(row) == 4)
        steps, opened, work, gap = row
        integer(steps, 4, 4096)
        require(not (steps & (steps-1)) and (not previous or steps == 2*previous))
        integer(opened, 0, steps*len(outputs))
        integer(work, 1, BUDGET)
        require(gap is None or (opened and integer(gap, 0, steps) >= 0))
        history["resolution"].append(steps)
        history["open_windows"].append(opened)
        history["work_units"].append(work)
        previous = steps
    require(all(history["open_windows"][:-1]))
    total = sum(history["work_units"])
    require(total <= 2*BUDGET)
    with localcontext() as ctx:
        ctx.prec = 600
        children = [review_output(row, steps, i) for i, row in enumerate(outputs, 1)]
    records = [item.metrics for item in children]
    require(opened == sum(v["open_windows"] for v in records))
    starts = [v["possible_from"] for v in records if v["open_windows"]]
    hits = [v["witness_at"] for v in records if v["violation"]]
    require(gap == (min(hits)-min(starts) if hits else None))
    counts = {"within": sum(v["within"] for v in records), "violations": len(hits),
              "all_time": sum(v["all_time"] for v in records)}
    counts["unresolved"] = len(records)-counts["within"]-len(hits)
    metrics = {**counts, "duration": float(duration), "total_work": total, "passes": len(passes)}
    if hits:
        metrics.update({"first_possible": min(starts), "first_witness": min(hits),
                        "bracket_width": float(duration*gap/steps)})
    root = Reading("Continuous limits", {"outputs": len(outputs)}, metrics, history)
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, {**counts, "passes": len(passes), "equations_checked": False}), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "continuous_v1")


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
        parser.exit(2, "Expected a consistent numeric continuous review up to 32 KiB.\n")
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
            result = push(mlflow, study, digest, "Fabric1 continuous limits", args.audit)
        print(json.dumps({**result, **summary}, allow_nan=False))
    except Exception as error:
        print("Continuous study tracking failed. Check the local database and recorded histories.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
