"""Independently check numeric Fabric1 repair comparisons and record or audit MLflow runs."""
from __future__ import annotations

import argparse
from dataclasses import dataclass, field
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
import time

from import_evidence import configure, log, run

FORMAT = "fabric1.repair-metrics.v1"
LIMIT = 256 * 1024
HOUR = 3600000
MAX_TIME = 315576000000
COMMON = "format kind basis external_action_authorized"


def require(value):
    if not value:
        raise ValueError("Inconsistent repair evidence")


def whole(n, low, high):
    require(type(n) is int and low <= n <= high)
    return n


def scalar(x, low=0, high=1):
    require(type(x) in (int, float) and math.isfinite(x) and low <= x <= high)
    return x


def vector(v, n, high=None):
    require(type(v) is list and n <= len(v) <= (high if high is not None else n))
    return v


def keys(obj, signature):
    require(type(obj) is dict and set(obj) == set(signature.split()))


def unique(entries):
    v = {}
    for k, x in entries:
        require(k not in v)
        v[k] = x
    return v


@dataclass
class Reading:
    name: str
    params: dict
    metrics: dict
    history: dict = field(default_factory=dict)


@dataclass
class Study:
    root: Reading
    children: list[Reading]
    report: dict


def outage_row(row, x, index):
    from scipy.interpolate import BPoly
    from scipy.optimize import brentq

    keys(row, "crews priority degree mean error coefficients")
    t, n = x["horizon"], x["inspections"]
    crews = whole(row["crews"], 1, 192)
    priority = whole(row["priority"], 0, 8)
    d = whole(row["degree"], 0, 144 if n == 1 else 12)
    mean = scalar(row["mean"], 0, t)
    error = scalar(row["error"])
    grid = vector(row["coefficients"], n)
    last = 1
    for j, values in enumerate(grid):
        vector(values, d+1)
        require(j == 0 or last == values[0])
        for value in values:
            last = scalar(value, 0, last)
    knots = [j*t/n for j in range(n)] + [t]
    # Keep the Bernstein basis. Conversion to powers is ill-conditioned
    # for high degrees. An atom at exactly t is allowed and contributes to
    # all integrals, but P(D > t) is always zero.
    curve = BPoly(list(zip(*grid)), knots, extrapolate=False)
    area = float(curve.integrate(0, t))
    require(abs(area - mean) <= t * (error + 1e-9))

    def survival(z):
        if z == t:
            return 0.0
        return min(1.0, max(0.0, float(curve(z))))

    def excess(z):
        if z == t:
            return 0.0
        return min(t - z, max(0.0, float(curve.integrate(z, t))))

    def quantile(p):
        if p <= 0:
            return 0.0
        if p > 1:
            return t
        threshold = 1 - p
        for j, values in enumerate(grid):
            if values[0] <= threshold:
                return knots[j]
            if values[-1] == threshold:
                return knots[j+1]
            if values[-1] < threshold:
                return brentq(lambda z: float(curve(z)) - threshold, knots[j], knots[j+1])
        return t

    budget, allowed, level = x["budget"], x["allowed"], x["level"]
    chance, above, q = survival(budget), excess(budget), quantile(level)
    lower = max(0.0, chance-error)
    upper = min(1.0, chance+error) if budget != t else 0.0
    status = "over" if lower > allowed else "within" if upper <= allowed else "unresolved"
    cvar = min(t, q + excess(q)/(1-level))
    radius = t*error/(1-level)
    metrics = {
        "case": index, "crews": crews, "mean_min": mean, "area_min": area,
        "uninterrupted": 1-grid[0][0], "entirely_down": last, "error": error,
        "chance": chance, "chance_low": lower, "chance_high": upper,
        "excess_min": above, "excess_low_min": max(0.0, above-(t-budget)*error),
        "excess_high_min": min(t-budget, above+(t-budget)*error),
        "quantile_min": q, "quantile_low_min": quantile(level-error),
        "quantile_high_min": quantile(level+error), "shortfall_min": cvar,
        "shortfall_low_min": max(0.0, cvar-radius), "shortfall_high_min": min(t, cvar+radius),
    }
    if lower > 0:
        metrics["conditional_min"] = min(t, budget + above/chance)
    history = {"curve.budget_min": [k*t/100 for k in range(100)]+[t]}
    history["curve.exceedance"] = [survival(z) for z in history["curve.budget_min"]]
    params = {"case": index, "crews": crews, "priority": priority, "degree": d, "result": status}
    return Reading(f"Plan {index}", params, metrics, history)


def outages(x):
    keys(x, COMMON + " horizon inspections states budget allowed level rows")
    require(x["basis"] == "model")
    t = scalar(x["horizon"], 1, 525600)
    whole(x["inspections"], 1, 48)
    whole(x["states"], 1, 8192)
    scalar(x["budget"], 0, t)
    scalar(x["allowed"])
    scalar(x["level"], .001, .999999)
    rows, seen, priorities = [], set(), {0}
    summary = []
    for i, row in enumerate(vector(x["rows"], 1, 10), start=1):
        child = outage_row(row, x, i)
        params, metrics = child.params, child.metrics
        key = (params["crews"], params["priority"], params["degree"])
        require(key not in seen and params["priority"] <= len(priorities))
        seen.add(key)
        priorities.add(params["priority"])
        rows.append(child)
        base = rows[0].metrics
        for name in ("mean_min", "chance", "shortfall_min"):
            metrics["delta."+name] = metrics[name] - base[name]
        # Bounds on the change use both numerical margins. They convey
        # no information about sampling uncertainty or model validity.
        metrics["delta.chance_low"] = metrics["chance_low"] - base["chance_high"] if i > 1 else 0
        metrics["delta.chance_high"] = metrics["chance_high"] - base["chance_low"] if i > 1 else 0
        summary.append({**params, **{k: metrics[k] for k in (
            "mean_min", "chance", "quantile_min", "shortfall_min", "delta.chance_low", "delta.chance_high")}})
    params = {k: x[k] for k in ("states", "inspections", "level", "allowed")}
    params.update(horizon_min=t, budget_min=x["budget"], reference_case=1)
    stats = {s: sum(v.params["result"] == s for v in rows) for s in ("within", "over", "unresolved")}
    passing = [v.params["crews"] for v in rows if v.params["result"] == "within"]
    if passing:
        stats["fewest_crews_within_tested"] = min(passing)
    return Study(Reading("Outage comparisons", params, {"plans": len(rows), **stats}), rows,
                 {"plans": summary, **stats})

def band(n, hours, tests, coverage):
    # Invert the log marginal likelihood ratio in log(rate) space.
    # Independent of the application's loss function and search bounds.
    from scipy.optimize import brentq
    from scipy.special import logsumexp

    if not hours:
        return 0.0, None
    scales = (1/60, 1, 24, 168, 8760)
    marginal = math.lgamma(n+1) + float(logsumexp([
        math.log(b) - (n+1)*math.log(b+hours) for b in scales])) - math.log(len(scales))
    limit = math.log(tests/(1-coverage))
    if not n:
        return 0.0, (limit-marginal)/hours

    def difference(x):
        return marginal + math.exp(x)*hours - n*x - limit

    peak = math.log(n/hours)
    return (math.exp(brentq(difference, -100, peak, xtol=1e-14)),
            math.exp(brentq(difference, peak, 100, xtol=1e-14)))


def clock(n, elapsed, later, held, base, tests, coverage):
    hours, future = elapsed/HOUR, held/HOUR
    lo, hi = band(n, hours, tests, coverage)
    rate = n/hours if hours else None
    keep = rate is None or not 1e-8 <= rate <= 10000
    proposal = base if keep else rate
    finding = ("unobserved" if hi is None else "higher" if base < lo else
               "lower" if base > hi else "compatible")
    metrics = {"events": n, "fit_hours": hours, "later_events": later,
               "later_hours": future, "baseline_per_hour": base, "draft_per_hour": proposal}
    if hi is not None:
        metrics.update(estimate_per_hour=rate, low_per_hour=lo, high_per_hour=hi)
    if not held:
        result = "unobserved"
    elif base == 0 and later:
        result = "baseline impossible" if proposal else "both impossible"
    else:
        gain = (later*math.log(proposal/base) if later else 0) - (proposal-base)*future
        metrics["gain_nats"] = gain
        result = "candidate" if gain > 0 else "baseline" if gain < 0 else "same"
    return metrics, {"fit": finding, "held": result, "kept": int(keep)}


def rates(x):
    keys(x, COMMON+" crews duration split peak sizes coincident changes fit test baseline coverage")
    require(x["basis"] in ("observed", "synthetic") and x["coverage"] in (.9, .95, .99))
    sizes = vector(x["sizes"], 1, 24)
    k = len(sizes)
    total = sum(whole(n, 1, 192) for n in sizes)
    require(total <= 192)
    duration = whole(x["duration"], 2, MAX_TIME)
    split = whole(x["split"], 1, duration-1)
    crews = whole(x["crews"], 1, total)
    peak = whole(x["peak"], 0, crews)
    changes = whole(x["changes"], 0, 100000)
    simultaneous = whole(x["coincident"], 0, changes)
    exits = 0
    metrics = {"clocks": 2*k, "changes": changes, "coincident": simultaneous, "peak_crews": peak}
    for period, span in (("fit", split), ("test", duration-split)):
        active, gap = 0, 0
        for row, size in zip(vector(x[period], k), sizes, strict=True):
            limit = size*span
            up, waiting, work, missing, faults, fixes = (whole(v, 0, limit) for v in vector(row, 6))
            require(up+waiting+work+missing == limit and faults <= up and fixes <= work)
            require(abs(faults-fixes) <= size+missing)
            active += work
            exits += faults + fixes
            gap += missing
        require(active <= span*peak)
        metrics[period+".observed"] = 1-gap/(span*total)
        metrics[period+".gap_hours"] = gap/HOUR
    require(simultaneous != 1 and simultaneous <= exits <= changes)
    rows, changed = [], []
    for i, pair in enumerate(vector(x["baseline"], k)):
        fit, test = x["fit"][i], x["test"][i]
        params = {"group": i+1, "members": sizes[i]}
        child = {"fit.queued_hours": fit[1]/HOUR, "test.queued_hours": test[1]/HOUR,
                 "fit.gap_hours": fit[3]/HOUR, "test.gap_hours": test[3]/HOUR}
        for j, base in enumerate(vector(pair, 2)):
            scalar(base, 0, 10000)
            require(base >= 1e-8 or (base == 0 and j == 0))
            part = ("failure", "repair")[j] + "."
            v, p = clock(fit[4+j], fit[j*2], test[4+j], test[j*2], base, 2*k, x["coverage"])
            if v["draft_per_hour"] != base:
                changed.append((p["held"], v.get("gain_nats")))
            child.update({part+key: value for key, value in v.items()})
            params.update({part+key: value for key, value in p.items()})
        rows.append(Reading(f"Group {i+1}", params, child))
    labels = [row.params for row in rows]
    prefix = ("failure.", "repair.")
    metrics["changed"] = len(changed)
    metrics["retained"] = sum(p[key+"kept"] for p in labels for key in prefix)
    metrics["flagged"] = sum(p[key+"fit"] in ("higher", "lower") for p in labels for key in prefix)
    if any(p[key+"held"] == "both impossible" for p in labels for key in prefix):
        result = "both impossible"
    elif not changed:
        result = "unchanged"
    elif any(c[0] == "unobserved" for c in changed):
        result = "incomplete"
    elif any(c[0] == "baseline impossible" for c in changed):
        result = "baseline impossible"
    else:
        gain = sum(c[1] for c in changed)
        metrics["gain_nats"] = gain
        result = "candidate" if gain > 0 else "baseline" if gain < 0 else "same"
    params = {"coverage": x["coverage"], "fit_ms": split, "later_ms": duration-split,
              "result": result, "crews": crews}
    return Study(Reading("Clock review", params, metrics), rows, {"result": result, **metrics})


def load(path):
    with path.open("rb") as stream:
        raw = stream.read(LIMIT+1)
    require(0 < len(raw) <= LIMIT)
    data = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
    require(type(data) is dict and data.get("format") == FORMAT and
            data.get("external_action_authorized") is False and data.get("kind") in ("rates", "outage"))
    study = outages(data) if data["kind"] == "outage" else rates(data)
    info = {"kind": data["kind"], "basis": data["basis"]}
    study.root.params.update(info)
    study.report.update(info)
    for record in [study.root] + study.children:
        require(all(math.isfinite(v) for v in record.metrics.values()))
        require(all(math.isfinite(v) for values in record.history.values() for v in values))
    key = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()
    return study, key

def record(client, job, reading):
    from mlflow.entities import Metric

    log(client, job, reading.metrics, reading.params)
    if reading.history:
        stamp = time.time_ns() // 1000000
        values = [Metric(key, float(x), stamp, step)
                  for key, path in reading.history.items() for step, x in enumerate(path)]
        client.log_batch(job, metrics=values)


def check_run(client, entry, reading, finished=True):
    require(entry.info.status == ("FINISHED" if finished else "RUNNING"))
    require(entry.data.params == {k: str(v) for k, v in reading.params.items()})
    expected = {**reading.metrics, **{k: v[-1] for k, v in reading.history.items()}}
    require(entry.data.metrics.keys() == expected.keys())
    for name, v in expected.items():
        require(math.isclose(entry.data.metrics[name], v, rel_tol=2e-12, abs_tol=1e-14))
    for name, path in reading.history.items():
        points = sorted(client.get_metric_history(entry.info.run_id, name), key=lambda m: m.step)
        require(len(points) == len(path))
        for i, (point, value) in enumerate(zip(points, path, strict=True)):
            require(point.step == i and math.isclose(point.value, value, rel_tol=2e-12, abs_tol=1e-14))


def audit(client, exp, key, study, root, finished):
    parent = client.get_run(root)
    require(parent.info.experiment_id == exp and parent.data.tags.get("fabric1.key") == key and
            parent.data.tags.get("fabric1.format") == FORMAT and
            "mlflow.parentRunId" not in parent.data.tags)
    check_run(client, parent, study.root, finished)
    # The identifier came back from the tracker. Constrain it before
    # inserting it into the MLflow filter expression.
    require(re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", root))
    query = f"tags.`mlflow.parentRunId` = '{root}'"
    children = client.search_runs([exp], filter_string=query, max_results=len(study.children)+1)
    require(len(children) == len(study.children) and not getattr(children, "token", None))
    by_position = {r.data.tags.get("fabric1.position"): r for r in children}
    for pos, ref in enumerate(study.children, start=1):
        item = by_position.get(str(pos))
        require(item is not None and item.data.tags.get("fabric1.format") == FORMAT)
        check_run(client, item, ref)


def push(mlflow, study, digest, name, audit_only=False):
    client = mlflow.MlflowClient()
    found = client.get_experiment_by_name(name)
    require(found or not audit_only)
    experiment = found.experiment_id if found else client.create_experiment(name)
    key = digest + ".repairs_v1"
    query = f"tags.`fabric1.key` = '{key}' AND attributes.status = 'FINISHED'"
    previous = client.search_runs([experiment], filter_string=query, max_results=2)
    require(len(previous) <= 1 and not getattr(previous, "token", None))
    if previous:
        root = previous[0].info.run_id
        audit(client, experiment, key, study, root, True)
    else:
        require(not audit_only)
        tags = {"fabric1.format": FORMAT, "fabric1.key": key}
        with run(client, experiment, study.root.name+" "+digest[:8], None, tags) as root:
            record(client, root, study.root)
            for pos, row in enumerate(study.children, start=1):
                labels = {"fabric1.format": FORMAT, "fabric1.position": str(pos)}
                with run(client, experiment, row.name, root, labels) as child:
                    record(client, child, row)
            audit(client, experiment, key, study, root, False)
        require(client.get_run(root).info.status == "FINISHED")
    return {"study": root, "replayed": bool(previous), "children": len(study.children), "verified": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packet", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Recompute locally without loading MLflow")
    mode.add_argument("--audit", action="store_true", help="Check a completed comparison without logging a run")
    parser.add_argument("--directory", type=Path, default=Path(".fabric1-mlflow"))
    parser.add_argument("--experiment", default="Fabric1 repair studies")
    parser.add_argument("--remote", action="store_true", help="Use the explicitly configured HTTPS tracker")
    args = parser.parse_args()
    try:
        require(re.fullmatch("[a-zA-Z0-9 _.-]{1,100}", args.experiment) and args.experiment.strip())
        study, digest = load(args.packet)
    except (ValueError, OverflowError, OSError, RecursionError, TypeError, KeyError, RuntimeError):
        parser.exit(2, "Expected a consistent numeric Fabric1 repair file up to 256 KiB.\n")
    report = {"valid": True, "external_action_authorized": False, **study.report}
    if args.check:
        print(json.dumps(report, allow_nan=False))
        return
    os.umask(0o077)
    try:
        home = args.directory.resolve()
        require(not args.audit or args.remote or (home/"fabric1.db").is_file())
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (home/".fabric1.lock").open("a") as guard:
            fcntl.flock(guard.fileno(), fcntl.LOCK_EX)
            mlflow = configure(home, args.remote)
            result = push(mlflow, study, digest, args.experiment, args.audit)
        print(json.dumps({**result, **report}, allow_nan=False))
    except Exception as error:
        print("Repair tracking failed. Check the destination and the complete run tree.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
