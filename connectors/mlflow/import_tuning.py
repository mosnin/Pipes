"""Check the design search, accounting and replay ledger before local MLflow import."""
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

FORMAT = "fabric1.tuning-metrics.v1"
LIMIT = 65536


def require(value):
    if not value:
        raise ValueError("Inconsistent tuning review")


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


def series(rows, start, end, design, proposals, used):
    require(type(rows) is list and len(rows) <= 32)
    previous = start
    sampled, differentiated, accepted, certified = 0, 0, 0, 0
    history = {}
    for i, row in enumerate(rows):
        require(type(row) is list and len(row) == 10)
        before, after, attempts, slopes, radius, estimate, upper, lower, kept, settled = row
        require(real(before) == previous and real(after) <= before and before >= 0)
        sampled += count(attempts, 128)
        differentiated += count(slopes, 16)
        require(1 / 4096 <= real(radius) <= 1)
        if i == 0:
            require(radius == 0.5)
        else:
            prior = rows[i - 1]
            possible = [prior[4] / 2]
            if prior[8]:
                possible.extend([prior[4], min(1, prior[4] * 1.6)])
            require(radius in possible)
        require(count(kept, 1) == int(after < before) and kept <= attempts)
        accepted += kept
        previous = after
        modeled = estimate is not None
        if modeled:
            require(count(settled, 1) in (0, 1))
            require(real(lower) <= real(upper) + 1e-8 * max(1, abs(upper)))
            require(real(estimate) <= upper and upper >= -0.005)
            gap = max(0, upper - lower)
            require(settled == int(gap <= 1e-8 * max(1, abs(lower), abs(upper))))
            certified += settled
        else:
            require(lower is None and upper is None and settled is None)
            gap = 0
        # Missing local rows carry zero in the trace and a separate presence flag.
        columns = dict(before=before, after=after, proposals=attempts, slopes=slopes,
                       radius=radius, selected=kept, has_model=int(modeled),
                       estimate=estimate or 0, upper=upper or 0, lower=lower or 0,
                       gap=gap, settled=settled or 0)
        for key, value in columns.items():
            history.setdefault(key, []).append(value)
    require(previous == end and sampled == proposals)
    require(design * (1 + sampled) + differentiated == used)
    return history, accepted, certified, differentiated


def replay(row, kind, fine, goals):
    require(type(row) is list and len(row) == 8 and row[0] == kind)
    require(count(row[1], 1) == fine)
    held = count(row[7], 1)
    if row[2] is None:
        require(held and row[3:7] == [None] * 4)
        return {"complete": 0, "held": 1}
    before, passed, lost, met = (count(v, goals) for v in row[2:6])
    score = real(row[6])
    require(before >= lost and met <= goals - before and passed == before - lost + met)
    if passed < goals:
        require(held == 1 and score >= 0)
    else:
        # A timing, reservation or event mismatch can hold an otherwise clear grid.
        require(score <= 0)
    return dict(complete=1, held=held, before=before, passed=passed, lost=lost, met=met, score=score)


def analyze(data):
    fields(data, "format status external_action_authorized limit selection reserved axes goals "
                 "design held_out proposals original final eligible rounds cases")
    require(data["format"] == FORMAT and data["status"] == "hold")
    require(data["external_action_authorized"] is False and type(data["eligible"]) is bool)
    limit = count(data["limit"], 128)
    used = count(data["selection"], limit)
    reserved = count(data["reserved"], limit)
    axes = count(data["axes"], 12)
    goals = count(data["goals"], 1600)
    design = count(data["design"], 5)
    held_out = count(data["held_out"], 8)
    proposals = count(data["proposals"], 128)
    original, final = real(data["original"]), real(data["final"])
    require(axes and goals and design and max(used, 2 * design) + reserved <= limit)
    cases = data["cases"]
    require(type(cases) is list and len(cases) % 2 == 0 and len(cases) * goals <= 8192)
    scenarios = len(cases) // 2 - design - held_out
    require(0 <= scenarios <= 24 and reserved == 4 + 6 * (len(cases) // 2 - 1))
    history, accepted, certified, slopes = series(data["rounds"], original, final, design, proposals, used)
    kinds = ["base"] + ["design"] * (design - 1) + ["scenario"] * scenarios + ["reserved"] * held_out
    children, values = [], []
    held, outside, incomplete = 0, 0, 0
    for i, kind in enumerate(kinds):
        grids = {}
        for fine, label in enumerate(("initial", "half")):
            row = replay(cases[2 * i + fine], kind, fine, goals)
            if not fine and kind in ("base", "design"):
                require(row["complete"])
                values.append(row["score"])
            held += row["held"]
            incomplete += 1 - row["complete"]
            if kind in ("reserved", "scenario"):
                outside += row["held"]
            grids.update({label + "_" + key: v for key, v in row.items()})
        children.append(Reading("Tuning case " + str(i + 1), {"case": i + 1, "role": kind}, grids))
    require(max(values) == final)
    require(data["eligible"] == (accepted > 0 and final <= 0 and not held))
    params = dict(axes=axes, goals=goals, design=design, held_out=held_out, scenarios=scenarios)
    metrics = dict(limit=limit, selection=used, reserved=reserved, spent=used + reserved, trials=proposals,
                   accepted=accepted, gradients=slopes, rounds=len(data["rounds"]), within_tolerance=certified,
                   original=original, final=final, clear_grids=len(cases)-held, held_grids=held,
                   outside_search_held=outside, incomplete=incomplete, eligible=int(data["eligible"]))
    root = Reading("Design tuning", params, metrics, history)
    report = {**params, "proposals": proposals, "accepted": accepted, "held_grids": held,
              "eligible_draft": data["eligible"], "held": True}
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, report), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "tuning_v1")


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
        parser.exit(2, "Expected a consistent numeric tuning review up to 64 KiB.\n")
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
            result = push(mlflow, study, digest, "Fabric1 tuning reviews", args.audit)
        print(json.dumps({**result, **summary}, allow_nan=False))
    except Exception as error:
        print("Tuning tracking failed. Check the local database and recorded histories.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
