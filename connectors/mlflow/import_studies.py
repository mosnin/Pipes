"""Independent checker and local MLflow recorder for scheduling evidence.

The only accepted payload is the bounded numeric projection. Do not pass
raw study results, projects, traces or an agent request to this program.
"""
from __future__ import annotations

import argparse
from collections import Counter
import fcntl
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path
import os
import re
import sys
import time

from import_evidence import configure, log, run

FORMAT = "fabric1.schedule-metrics.v1"
METHODS = ("design", "compose", "evaluate", "read", "retest")
CONDITIONS = ("normal", "slow", "outage")
OUTCOMES = ("pending", "stopped", "paused", "held", "proposal", "current", "confirmed")
MAX_INTEGER = (1 << 53) - 1


def require(value):
    if not value:
        raise ValueError("Inconsistent scheduling evidence")


def whole(value, low=0, high=MAX_INTEGER):
    require(type(value) is int and low <= value <= high)
    return value


def probability(value):
    require(type(value) in (float, int) and math.isfinite(value) and 0 <= value <= 1)
    return value


def vector(value, low, high=None):
    require(type(value) is list and low <= len(value) <= (low if high is None else high))
    return value


def fields(value, keys):
    require(type(value) is dict and set(value) == set(keys.split()))


def unique(pairs):
    obj = {}
    for key, value in pairs:
        require(key not in obj)
        obj[key] = value
    return obj


def mix(shares):
    require(sum(whole(n, 0, 100) for n in vector(shares, 3)) == 100)
    return shares


@lru_cache(maxsize=16384)
def lower(n, passed, comparisons, cells):
    if passed == 0:
        return 0.0
    from scipy.special import betaincinv
    exact = float(betaincinv(passed, n - passed + 1, .05 / (comparisons * cells)))
    return max(0.0, math.floor((exact - 1e-12) * 1e6) / 1e6)


def adverse(center, rates, shift):
    """Minimize a linear score on the three-condition transport ball."""
    lo, mid, hi = sorted(range(3), key=lambda i: (rates[i], i))
    weights = center.copy()
    for take in (hi, mid):
        if rates[take] == rates[lo]:
            continue
        change = min(shift, weights[take])
        weights[take] -= change
        weights[lo] += change
        shift -= change
    return sum(rates[i] * weights[i] for i in range(3)) / 100, weights


def side(summary, cells, n, center, shift, target, offset, comparisons, size):
    paths = []
    for index, rows in enumerate(cells):
        limits = [lower(n, row[offset], comparisons, size) for row in rows]
        bound, where = adverse(center, limits, shift)
        estimate, _ = adverse(center, [row[offset] / n for row in rows], shift)
        # Exhaust the small integer grid independently of the TS binary search.
        radius = max((r for r in range(101) if adverse(center, limits, r)[0] >= target), default=-1)
        paths.append({"path": index + 1, "bound": bound, "mix": where, "limit": radius,
                      "estimate": estimate, "supported": bound >= target, "miss": estimate < target})
    worst = min(paths, key=lambda p: p["bound"])
    radius = min(p["limit"] for p in paths)
    path, bound, limit, *weights = vector(summary, 6)
    require(whole(path, 1, len(paths)) == worst["path"] and whole(limit, -1, 100) == radius)
    require(mix(weights) == worst["mix"] and abs(probability(bound) - worst["bound"]) < 1e-12)
    return {"path": path, "limit": radius, "bound": worst["bound"], "margin": worst["bound"] - target,
            "missed": sum(p["miss"] for p in paths), "supported": sum(p["supported"] for p in paths),
            "estimate": min(p["estimate"] for p in paths)}


def assessment(raw, center, shift, comparisons):
    fields(raw, "target trials verdict current proposed original policies rows")
    target = probability(raw["target"])
    n = whole(raw["trials"], 96, 256)
    eligible = whole(raw["original"], 0, 1)
    policies = vector(raw["policies"], 2)
    for policy in policies:
        width, attempts = vector(policy, 2)
        whole(width, 1, 32)
        whole(attempts, 1, 4)
    changed = policies[0] != policies[1]
    paths = vector(raw["rows"], 1, 32)
    size = len(paths) * (6 if changed else 3)
    gains = losses = 0
    for rows in paths:
        for row in vector(rows, 3):
            for x in vector(row, 14):
                whole(x)
            gain, loss, current, proposed = row[0], row[1], row[2], row[8]
            require(sum(row[2:6]) == sum(row[8:12]) == n)
            require(current + gain == proposed + loss and loss <= current and gain <= n - current)
            if not changed:
                require(gain == loss == 0 and row[2:8] == row[8:14])
            gains += gain
            losses += loss
    a, b = (side(raw[name], paths, n, center, shift, target, index, comparisons, size)
            for name, index in (("current", 2), ("proposed", 8)))
    if not eligible:
        verdict = "previous_hold"
    elif losses:
        verdict = "regression"
    elif b["missed"]:
        verdict = "miss"
    elif b["supported"] != len(paths):
        verdict = "uncertain"
    else:
        verdict = "review" if changed else "unchanged"
    require(raw["verdict"] == verdict)
    return {"verdict": verdict, "trials": n, "target": target, "paths": len(paths), "cells": size,
            "current": a, "proposed": b, "gains": gains, "losses": losses, "policies": policies,
            "path_cases": len(paths) * n * 3, "counts": paths}


def item(raw, center, shift, comparisons):
    fields(raw, "outcome steps readings")
    state = raw["outcome"]
    require(state in OUTCOMES)
    calls = vector(raw["steps"], 0, 5)
    stages = vector(raw["readings"], 0, 2)
    plan = []
    for i, step in enumerate(calls):
        method, ok, duration = vector(step, 3)
        plan.append(whole(method, 0, 4))
        whole(ok, 0, 1)
        whole(duration, 0, 86_400_000)
        require(ok or (state == "stopped" and i + 1 == len(calls)))
    # Only records returned by successful report reads count as evidence.
    require(any(plan == path[:len(plan)] for path in ([0, 3, 4, 3], [1, 2, 3, 4, 3], [2, 3, 4, 3], [3, 4, 3])))
    require(sum(m == 3 and ok for m, ok, _ in calls) == len(stages))
    if state == "pending":
        require(not calls)
    elif state not in ("paused", "stopped"):
        require(calls)
    readings = [assessment(r, center, shift, comparisons) for r in stages]
    if 4 in plan:
        require(readings and readings[0]["verdict"] == "review")
    if len(readings) == 2:
        src, retry = readings
        require(src["paths"] == retry["paths"] and src["target"] == retry["target"]
                and src["trials"] == retry["trials"] and src["policies"][1] == retry["policies"][0])
    if state in ("current", "proposal", "confirmed"):
        require(len(readings) == (2 if state == "confirmed" else 1) and plan[-1] == 3)
        require(readings[-1]["verdict"] == ("review" if state == "proposal" else "unchanged"))
    return {"outcome": state, "steps": calls, "readings": readings}


def validate(packet):
    fields(packet, "format batch shift mix comparisons budget parallel peak calls rows")
    require(packet["format"] == FORMAT)
    batch = whole(packet["batch"], 0, 1)
    rows = vector(packet["rows"], 1, 32 if batch else 1)
    center = mix(packet["mix"])
    shift = whole(packet["shift"], 0, 100)
    comparisons = whole(packet["comparisons"], 2 * len(rows) if batch else 1, 64)
    budget = whole(packet["budget"], 1, 160)
    calls = whole(packet["calls"], 1, budget)
    parallel = whole(packet["parallel"], 1, 4)
    peak = whole(packet["peak"], 1, min(parallel, len(rows)))
    if not batch:
        require(budget == 5 and parallel == peak == 1)
    items = [item(r, center, shift, comparisons) for r in rows]
    coverage = Counter(r["outcome"] for r in items)
    require(sum(len(r["steps"]) for r in items) == calls and peak <= len(items) - coverage["pending"])
    readings = [stage for r in items for stage in r["readings"]]
    require(readings)
    latest = [r["readings"][-1] for r in items if r["readings"]]
    lowest = min(r["proposed"]["margin"] for r in latest)
    metrics = {"assignments": len(items), "started": len(items) - coverage["pending"],
               "with_evidence": len(latest), "assessments": len(readings), "call_cap": budget,
               "calls": calls, "peak_parallel": peak, "parallel_cap": parallel, "comparisons": comparisons,
               "shift_pp": shift, "latest_margin_pp": lowest * 100,
               "latest_losses": sum(s["losses"] for s in latest),
               "path_cases": sum(r["path_cases"] for r in readings),
               **{f"mix.{key}": value for key, value in zip(CONDITIONS, center, strict=True)},
               **{f"status.{key}": coverage[key] for key in OUTCOMES}}
    return items, metrics


def load(path):
    with path.open("rb") as reader:
        raw = reader.read(2_000_001)
    require(len(raw) <= 2_000_000)
    data = json.loads(raw.decode("utf8"), object_pairs_hook=unique)
    items, metrics = validate(data)
    canonical = json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return items, metrics, hashlib.sha256(canonical.encode("ascii")).hexdigest()


def observations(entries):
    steps = [s for row in entries for s in row["steps"]]
    return {"tool_time_ms": sum(s[2] for s in steps),
            "failed_calls": sum(1 - s[1] for s in steps),
            **{f"calls.{name}": sum(s[0] == i for s in steps) for i, name in enumerate(METHODS)}}


def record_counts(client, job, result):
    """One metric series per condition and measure. Step is one-based path."""
    from mlflow.entities import Metric

    metrics = {k: result[k] for k in ("target", "paths", "cells", "trials", "path_cases", "gains", "losses")}
    params = {}
    for i, name in enumerate(("current", "proposed")):
        metrics.update({name + "." + k: v for k, v in result[name].items()})
        params[name + ".parallelism"], params[name + ".attempts"] = result["policies"][i]
    log(client, job, metrics, params)
    series = []
    stamp = time.time_ns() // 1_000_000
    measure = ("passed", "deadline", "budget", "failure", "p95_ms", "total_cost_micros")
    columns = ["gains", "losses"] + [side + "." + k for side in ("current", "proposed") for k in measure]
    for path, rows in enumerate(result["counts"], start=1):
        for name, row in zip(CONDITIONS, rows, strict=True):
            for label, value in zip(columns, row, strict=True):
                series.append(Metric(name + "." + label, float(value), stamp, path))
    for start in range(0, len(series), 490):
        client.log_batch(job, metrics=series[start:start + 490])


def record_trace(mlflow, job, ordinal, entry):
    from mlflow.entities import AssessmentSource
    from mlflow.tracing.utils.environment import resolve_env_metadata

    metadata = {k: "fabric1" for k in resolve_env_metadata()}
    with mlflow.start_span("fabric1.schedule_replay", span_type="CHAIN", run_id=job) as root:
        mlflow.update_current_trace(metadata=metadata, tags={"fabric1.kind": "reconstructed"})
        token = root.trace_id
        root.set_inputs({"assignment": ordinal})
        for number, (method, ok, elapsed) in enumerate(entry["steps"], start=1):
            with mlflow.start_span("operation." + METHODS[method], span_type="TOOL") as child:
                child.set_inputs({"ordinal": number})
                child.set_outputs({"completed": bool(ok), "recorded_ms": elapsed})
        for i, stage in enumerate(entry["readings"]):
            name = "source" if i == 0 else "confirmation"
            with mlflow.start_span("checked." + name, span_type="EVALUATOR") as child:
                child.set_inputs({"paths": stage["paths"], "trials": stage["trials"], "target": stage["target"]})
                child.set_outputs({"verdict": stage["verdict"], "losses": stage["losses"], **stage["proposed"]})
        root.set_outputs({"outcome": entry["outcome"]})
    saved = mlflow.get_trace(token)
    require(saved and len(saved.data.spans) == 1 + len(entry["steps"]) + len(entry["readings"]))
    require(all(saved.info.trace_metadata.get(k) == "fabric1" for k in metadata))
    if entry["readings"]:
        latest = entry["readings"][-1]
        mlflow.log_feedback(trace_id=token, name="fabric1_numeric_schedule_supported",
                            value=latest["verdict"] in ("unchanged", "review"),
                            source=AssessmentSource(source_type="CODE", source_id=FORMAT))
    return token


def push(mlflow, items, metrics, digest, name, traces):
    experiment = mlflow.set_experiment(name).experiment_id
    client = mlflow.MlflowClient()
    key = digest + (".schedule_traces_v1" if traces else ".schedule_runs_v1")
    query = f"tags.`fabric1.key` = '{key}' AND attributes.status = 'FINISHED'"
    previous = client.search_runs([experiment], filter_string=query, max_results=1)
    if previous:
        return {"study": previous[0].info.run_id, "replayed": True}
    tags = {"fabric1.format": FORMAT, "fabric1.key": key, "fabric1.kind": "simulation",
            "fabric1.source": "numeric_export"}
    with run(client, experiment, "Schedule study " + digest[:8], None, tags) as root:
        log(client, root, {**metrics, **observations(items)})
        for i, entry in enumerate(items, start=1):
            if entry["outcome"] == "pending":
                continue
            tag = {"fabric1.kind": "assignment", "fabric1.outcome": entry["outcome"]}
            with run(client, experiment, f"Assignment {i}", root, tag) as row:
                log(client, row, {**observations([entry]), "assignment": i, "calls": len(entry["steps"]),
                                  "assessments": len(entry["readings"])})
                for j, reading in enumerate(entry["readings"]):
                    label = "Source" if j == 0 else "Confirmation"
                    stage_tags = {"fabric1.kind": "assessment", "fabric1.phase": label.lower(),
                                  "fabric1.verdict": reading["verdict"]}
                    with run(client, experiment, f"{label} {i}", row, stage_tags) as job:
                        record_counts(client, job, reading)
                if traces:
                    client.set_tag(row, "fabric1.trace", record_trace(mlflow, row, i, entry))
    return {"study": root, "replayed": False, "assignments": metrics["started"],
            "assessments": metrics["assessments"], "traces": metrics["started"] if traces else 0}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packet", type=Path)
    parser.add_argument("--check", action="store_true", help="Check arithmetic locally without importing MLflow")
    parser.add_argument("--directory", type=Path, default=Path(".fabric1-mlflow"))
    parser.add_argument("--experiment", default="Fabric1 scheduling studies")
    parser.add_argument("--traces", action="store_true", help="Reconstruct a trace for each started assignment")
    parser.add_argument("--remote", action="store_true", help="Use the explicitly configured HTTPS tracking server")
    args = parser.parse_args()
    try:
        require(re.fullmatch("[a-zA-Z0-9 _.-]{1,100}", args.experiment))
        items, summary, digest = load(args.packet)
    except (ValueError, OverflowError, OSError, RecursionError, TypeError):
        parser.exit(2, "Expected a consistent Fabric1 numeric schedule export up to 2 MB.\n")
    if args.check:
        print(json.dumps({"valid": True, **summary, **observations(items)}))
        return
    home = args.directory.resolve()
    os.umask(0o077)
    home.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        with (home / ".fabric1.lock").open("a") as guard:
            fcntl.flock(guard.fileno(), fcntl.LOCK_EX)
            mlflow = configure(home, args.remote)
            result = push(mlflow, items, summary, digest, args.experiment, args.traces)
        print(json.dumps(result))
    except Exception as error:
        print("MLflow import failed. Check the tracker settings and failed runs.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
