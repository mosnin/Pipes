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
REFINEMENT = "fabric1.tuning-metrics.v2"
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


def series(rows, start, end, design, proposals, used, restore=False):
    require(type(rows) is list and len(rows) <= 32)
    previous = start
    sampled, differentiated, accepted, certified = 0, 0, 0, 0
    history = {}
    for i, row in enumerate(rows):
        require(type(row) is list and len(row) == 10)
        before, after, attempts, slopes, radius, estimate, upper, lower, kept, settled = row
        require(real(before) == previous)
        real(after)
        # Restoring exact decay can trade away unused room while
        # preserving all finite requirements on an initially clear run.
        recovering = restore and not accepted and before <= 0 and after <= 0
        require(recovering or (after <= before and before >= 0))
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
        require(count(kept, 1) <= attempts)
        require((kept and (recovering or after < before)) or (not kept and after == before))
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


def refinement(info, used, reserved, design, goals, held_out, proposals, first, last, rounds, checked, limit, restore):
    """Validate each re-solve and every non-promoted grid position.
    Only the final pass has an outer trajectory. The child traces pair
    every screened score with its grid index, including an invalid row.
    """
    fields(info, "grid retries passes")
    size = count(info["grid"], 16)
    retries = count(info["retries"], 4)
    passes = info["passes"]
    require(size and held_out and type(passes) is list and 1 <= len(passes) <= retries + 1)
    training = design - len(passes) + 1
    require(training >= 1)
    candidates = list(range(size))
    work, seen, children = 0, 0, []
    for k, p in enumerate(passes):
        require(type(p) is list and len(p) == 9)
        units, slopes, steps, proposals_k, opening, closing, decision, added, rows = p
        require(count(units, used) == training * (1 + count(proposals_k, used)) + count(slopes, used))
        require(slopes <= 16 * count(steps, 32))
        require((real(opening) >= real(closing) or
                 (restore and opening <= 0 and closing <= 0)) and
                (opening == closing or proposals_k > 0))
        if not steps:
            require(not slopes and not proposals_k and opening == closing)
        if k == len(passes) - 1:
            require(added is None and decision != "promote")
            require((proposals, first, last, rounds, checked) == (proposals_k, opening, closing, steps, slopes))
        else:
            require(decision == "promote" and count(added, size - 1) in candidates)
        require(type(rows) is list and len(rows) in (0, len(candidates)))
        work += units
        seen += len(rows)
        room = limit - reserved - work
        eligible = training < 5 and k < retries
        enough = room >= len(candidates) + 2 * (training + 1)
        require(room >= 0)
        if not candidates:
            require(decision == "complete")
        elif decision == "stalled":
            require(not rows and (restore or closing >= 0))
        elif not eligible:
            require(not rows and decision == "limit" and closing <= 0)
        elif not enough:
            require(not rows and decision == "budget" and closing <= 0)
        else:
            require(rows and closing <= 0)
        history, worst, invalid, protected = {}, None, 0, 0
        for i, record in enumerate(rows):
            require(type(record) is list and len(record) == 5)
            slot, misses, score, boundary, problem = record
            require(count(slot, size - 1) == candidates[i])
            count(problem, 1)
            if score is None:
                require(problem and misses is None and boundary is None)
                invalid += 1
            else:
                count(boundary, goals - 1)
                count(misses, goals)
                require(real(score) >= 0 if misses else real(score) <= 0)
                if misses and (worst is None or score > worst[0]):
                    worst = score, slot
                protected += problem
            for key, value in dict(slot=slot, issue=problem, has_reading=int(score is not None),
                                   score=score or 0, misses=misses or 0, tightest=boundary or 0).items():
                history.setdefault(key, []).append(value)
        if rows:
            if invalid:
                require(decision == "invalid")
            elif worst is not None:
                require(decision == "promote" and added == worst[1])
            else:
                require(decision == ("protected" if protected else "clear"))
        work += len(rows)
        params = dict(ordinal=k + 1, decision=decision, design=training)
        counts = dict(start=opening, finish=closing, used=units, slopes=slopes, rounds=steps,
                      proposals=proposals_k, screened=len(rows), promoted=-1 if added is None else added)
        children.append(Reading("Design pass " + str(k + 1), params, counts, history))
        if added is not None:
            candidates.remove(added)
            training += 1
    require(work == used and training == design)
    return children, len(candidates), seen, passes[-1][0]


def decay(data, design, conditions):
    fields(data, "required initial_issue checked blocks work terms counts")
    required, initial = data["required"], data["initial_issue"]
    require(type(required) is bool and type(initial) is bool and (required or not initial))
    # Work and terms are recorded for diagnostics. An attempted check can
    # cross its cap and report an unavailable verdict.
    checked = count(data["checked"], 512)
    blocks = count(data["blocks"], 512 * 96)
    require(checked and blocks <= checked * 96)
    work = count(data["work"], 1_000_000_000)
    terms = count(data["terms"], 1_000_000_000)
    pairs = data["counts"]
    require(type(pairs) is list and len(pairs) == conditions)
    states = None
    unstable, untested = 0, 0
    training_issue = False
    columns = []
    for i, pair in enumerate(pairs):
        require(type(pair) is list and len(pair) == 2)
        results = {}
        for j, row in enumerate(pair):
            prefix = "chosen_" if j else "original_"
            results[prefix + "resolved"] = int(row is not None)
            if row is None:
                untested += j
                issue = True
            else:
                require(type(row) is list and len(row) == 3)
                growing, axis, decaying = [count(x, 96) for x in row]
                size = growing + axis + decaying
                require(1 <= size <= 96 and states in (None, size) and blocks > 0)
                states = size
                issue = bool(growing or axis)
                unstable += int(j and issue)
                results.update({prefix + "growing": growing, prefix + "axis": axis, prefix + "decaying": decaying})
            if not j and i < design and issue:
                training_issue = True
        columns.append(results)
    require(initial == (required and training_issue))
    return columns, dict(stability_checks=checked, stability_blocks=blocks, stability_work=work,
                         stability_terms=terms, nondecaying=unstable, unavailable=untested), required and bool(unstable + untested)


def analyze(data):
    extended = type(data) is dict and data.get("format") == REFINEMENT
    has_grid = extended and "refinement" in data
    has_stability = extended and "stability" in data
    require(not extended or has_grid or has_stability)
    fields(data, "format status external_action_authorized limit selection reserved axes goals "
                 "design held_out proposals original final eligible rounds cases" + (" refinement" if has_grid else "") +
                 (" stability" if has_stability else ""))
    require(data["format"] in (FORMAT, REFINEMENT) and data["status"] == "hold")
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
    final_units, grid, seen, prior = used, 0, 0, []
    gate = data.get("stability", {})
    require(type(gate) is dict)
    restore = gate.get("initial_issue", False)
    if has_grid:
        require(type(data["rounds"]) is list)
        require(all(type(row) is list and len(row) == 10 for row in data["rounds"]))
        gradients = sum(count(row[3], 16) for row in data["rounds"])
        prior, grid, seen, final_units = refinement(
            data["refinement"], used, reserved, design, goals, held_out, proposals,
            original, final, len(data["rounds"]), gradients, limit, bool(gate.get("required")))
    scenarios = len(cases) // 2 - design - held_out - grid
    require(0 <= scenarios <= 24 and reserved == 4 + 6 * (len(cases) // 2 - 1))
    details, verified, decay_hold = [], {}, False
    if has_stability:
        details, verified, decay_hold = decay(gate, design, len(cases) // 2 - scenarios)
    history, accepted, certified, slopes = series(data["rounds"], original, final, design, proposals, final_units, restore)
    kinds = ["base"] + ["design"] * (design - 1) + ["grid"] * grid + ["scenario"] * scenarios + ["reserved"] * held_out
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
        if has_stability and kind != "scenario":
            grids.update(details[i - (scenarios if kind == "reserved" else 0)])
        children.append(Reading("Tuning case " + str(i + 1), {"case": i + 1, "role": kind}, grids))
    require(max(values) == final)
    require(data["eligible"] == (accepted > 0 and final <= 0 and not held and not decay_hold))
    params = dict(axes=axes, goals=goals, design=design, held_out=held_out, scenarios=scenarios)
    metrics = dict(limit=limit, selection=used, reserved=reserved, spent=used + reserved, trials=proposals,
                   accepted=accepted, gradients=slopes, rounds=len(data["rounds"]), within_tolerance=certified,
                   original=original, final=final, clear_grids=len(cases)-held, held_grids=held,
                   outside_search_held=outside, incomplete=incomplete, eligible=int(data["eligible"]))
    if has_stability:
        params.update(require_decay=gate["required"])
        metrics.update(verified)
    if has_grid:
        params.update(grid=data["refinement"]["grid"], retries=data["refinement"]["retries"])
        metrics.update(passes=len(prior), screening=seen, promotions=len(prior) - 1)
        children.extend(prior)
    root = Reading("Design tuning", params, metrics, history)
    report = {**params, "proposals": proposals, "accepted": accepted, "held_grids": held,
              "eligible_draft": data["eligible"], "held": True}
    if has_stability:
        report.update(decay_required=gate["required"], decay_hold=decay_hold)
    if has_grid:
        report.update(passes=len(prior), screening=seen)
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, report), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    if "passes" in study.report or "decay_required" in study.report:
        return store(mlflow, study, digest, name, audit_only, REFINEMENT, "tuning_v2")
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
