"""Check a Fabric1 family comparison and record only aggregate metrics in a local MLflow store."""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import statistics
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "review.family.v1"
LIMIT = 32 * 1024
MAX_INTEGER = 2**53 - 1
FOLDS = ("all", "development", "holdout")
COUNTS = "families cases observations correct reliableCases reliable failures unstable costMicros".split()
LABELS = "classes kappa balanced outside"


def require(condition):
    if not condition:
        raise ValueError("Inconsistent family comparison")


def keys(obj, signature):
    require(type(obj) is dict and set(obj) == set(signature.split()))


def unique(items):
    result = {}
    for name, val in items:
        require(name not in result)
        result[name] = val
    return result


def whole(x, low=0, high=MAX_INTEGER):
    require(type(x) is int and low <= x <= high)
    return x


def scalar(x, low=0, high=1):
    require(type(x) in (float, int) and math.isfinite(x) and low <= x <= high)
    return x


def equal(x, expected, tolerance=2e-12):
    require(math.isclose(x, expected, rel_tol=tolerance, abs_tol=tolerance))


def interval(raw, count, n):
    keys(raw, "estimate level lower upper")
    equal(scalar(raw["level"]), .95)
    p = count / n
    equal(scalar(raw["estimate"]), p)
    z = statistics.NormalDist().inv_cdf(.975)
    center = (count + z*z/2) / (n + z*z)
    width = z * math.sqrt(count * (1-p) + z*z/4) / (n + z*z)
    equal(scalar(raw["lower"]), max(0, center-width), 1e-9)
    equal(scalar(raw["upper"]), min(1, center+width), 1e-9)


def categories(c, n, hits, failures, cases):
    keys(c, LABELS)
    classes = whole(c["classes"], 1, cases)
    outside = whole(c["outside"], 0, n-hits-failures)
    balanced = scalar(c["balanced"])
    k = c["kappa"]
    if classes == 1:
        equal(balanced, hits/n)
        if hits == n:
            require(k is None)
        else:
            equal(scalar(k, -1), 0)
    elif hits == n:
        equal(scalar(k, -1), 1)
    else:
        # Kappa fixes the scalar product of the two class histograms.
        # Validate feasibility without requiring the histograms or labels.
        require(-1 <= scalar(k, -1) < 1)
        same = (hits*n - k*n*n)/(1-k)
        equal(same, round(same), 1e-9)
        require(hits <= round(same) <= (n-classes+1)*(n-failures-outside))
    if hits in (0, n):
        equal(balanced, hits/n)
    else:
        require(0 < balanced < 1)


def arm(x, labels):
    keys(x, " ".join(COUNTS) + " p95Ms interval meanFamilyAccuracy accuracy" + (" categories" if labels else ""))
    families = whole(x["families"], 1, 60)
    cases = whole(x["cases"], families, 60)
    n = whole(x["observations"], cases, 60)
    repeats = n // cases
    require(n == cases*repeats and 1 <= repeats <= 5)
    reliable = whole(x["reliable"], 0, families)
    passed = whole(x["reliableCases"], reliable, cases-(families-reliable))
    if reliable == families:
        require(passed == cases)
    mixed = whole(x["unstable"], 0, cases-passed)
    hits = whole(x["correct"], passed*repeats+mixed, passed*repeats+mixed*(repeats-1))
    failures = whole(x["failures"], 0, n-hits)
    whole(x["costMicros"])
    whole(x["p95Ms"])
    interval(x["interval"], reliable, families)
    equal(scalar(x["accuracy"]), hits/n)
    mean = scalar(x["meanFamilyAccuracy"])
    require(reliable/families - 1e-12 <= mean <= 1 - (families-reliable)/(families*n) + 1e-12)
    if families == cases or families == 1 or hits in (0, n):
        equal(mean, hits/n)
    if labels:
        categories(x["categories"], n, hits, failures, cases)
    return repeats


def pairs(raw, n, base, candidate, grouped):
    keys(raw, "gains losses both neither change" + (" p" if grouped else ""))
    g, l, b, m = [whole(raw[k], 0, n) for k in ("gains", "losses", "both", "neither")]
    require(g+l+b+m == n and base == b+l and candidate == b+g)
    equal(scalar(raw["change"], -1), (g-l)/n)
    if grouped:
        tail = sum(math.comb(g+l, i) for i in range(min(g, l)+1))
        require(math.isclose(scalar(raw["p"]), min(1, 2*tail/(2**(g+l))), rel_tol=2e-12))


def sensitivity(x, n, families, cases):
    if families < 2:
        require(x is None)
        return
    keys(x, "low high naiveSe se")
    low, high = scalar(x["low"], -1), scalar(x["high"], -1)
    change = cases["change"]
    require(low-1e-12 <= change <= high+1e-12)
    discordant = cases["gains"]+cases["losses"]
    naive = math.sqrt(max(0, (discordant-n*change**2)/(n-1)/n))
    equal(scalar(x["naiveSe"]), naive)
    se = scalar(x["se"])
    if families == n:
        equal(se, naive*math.sqrt((n-1)/n))
        ds = ([1]*cases["gains"] + [-1]*cases["losses"] + [0]*(n-discordant))
        changes = [(sum(ds)-v)/(n-1) for v in ds]
        equal(low, min(changes))
        equal(high, max(changes))
    elif not naive:
        equal(se, 0)
        equal(low, change)
        equal(high, change)


def fold(report, labels):
    keys(report, "baseline candidate cases families costChangeMicros sensitivity")
    a, b = report["candidate"], report["baseline"]
    repeats = arm(a, labels)
    require(repeats == arm(b, labels) and a["cases"] == b["cases"] and a["families"] == b["families"])
    if labels:
        require(a["categories"]["classes"] == b["categories"]["classes"])
    delta = whole(report["costChangeMicros"], -MAX_INTEGER)
    require(delta == a["costMicros"]-b["costMicros"])
    pairs(report["cases"], a["cases"], b["reliableCases"], a["reliableCases"], False)
    pairs(report["families"], a["families"], b["reliable"], a["reliable"], True)
    for name in ("gains", "losses"):
        require(report["families"][name] <= report["cases"][name])
    sensitivity(report["sensitivity"], a["cases"], a["families"], report["cases"])
    return repeats


def combine(all_rows, parts, labels):
    for side in ("candidate", "baseline"):
        ref = all_rows[side]
        rows = [x[side] for x in parts]
        for name in COUNTS:
            require(ref[name] == sum(v[name] for v in rows))
        require(min(x["p95Ms"] for x in rows) <= ref["p95Ms"] <= max(x["p95Ms"] for x in rows))
        equal(ref["meanFamilyAccuracy"], sum(v["families"]*v["meanFamilyAccuracy"] for v in rows)/ref["families"])
        if labels:
            c = ref["categories"]
            # "Outside" refers to the vocabulary of the complete test.
            # A single-class split can predict a class used only elsewhere.
            if c["classes"] == 1:
                require(c["outside"] == ref["observations"]-ref["correct"]-ref["failures"])
            sizes = [x["categories"]["classes"] for x in rows]
            require(max(sizes) <= c["classes"] <= sum(sizes))
            require(c["outside"] == sum(x["categories"]["outside"] for x in rows))
    for unit in ("cases", "families"):
        for name in ("gains", "losses", "both", "neither"):
            require(all_rows[unit][name] == sum(x[unit][name] for x in parts))
    if len(parts) == 1:
        require(all_rows == parts[0])


def reason(x):
    # Source overlap is a private check. It can veto review, never grant it.
    if x["reason"] == "overlap":
        return "overlap"
    a, dev, test = (x[name] for name in FOLDS)
    if dev is None or test is None:
        return "no_split"
    if a["candidate"]["failures"] or a["baseline"]["failures"]:
        return "failures"
    if a["cases"]["losses"] or a["families"]["losses"]:
        return "regression"
    if test["candidate"]["families"] < 6 or dev["candidate"]["families"] < 2:
        return "small"
    if test["candidate"]["interval"]["lower"] < x["minimum"]/100:
        return "floor"
    if not test["families"]["gains"] or test["families"]["p"] >= .05:
        return "weak"
    return "ready"


def validate(data):
    keys(data, "method reference minimum reason review all development holdout")
    require(data["method"] == FORMAT and data["reference"] in ("registered", "reviewed"))
    whole(data["minimum"], 0, 100)
    required = data["all"]
    require(type(required) is dict and type(required.get("candidate")) is dict)
    labels = "categories" in required["candidate"]
    repeats = fold(required, labels)
    require(required["candidate"]["families"] >= 2)
    parts = [data[name] for name in FOLDS[1:] if data[name] is not None]
    require(parts and all(fold(r, labels) == repeats for r in parts))
    combine(required, parts, labels)
    require(data["reason"] == reason(data))
    require(data["review"] is (data["reason"] == "ready"))
    return repeats


def reading(title, split, pair):
    measure = {"cost.delta_micros": pair["costChangeMicros"]}
    for side in ("candidate", "baseline"):
        record = pair[side]
        for k in (*COUNTS, "accuracy", "meanFamilyAccuracy", "p95Ms"):
            measure[f"{side}.{k}"] = record[k]
        for k in ("estimate", "lower", "upper"):
            measure[f"{side}.reliability.{k}"] = record["interval"][k]
        for k, val in record.get("categories", {}).items():
            if val is not None:
                measure[f"{side}.labels.{k}"] = val
    for kind in ("cases", "families", "sensitivity"):
        for k, val in (pair[kind] or {}).items():
            measure[f"{kind}.{k}"] = val
    return Reading(title, {"split": split}, measure)


def load(path):
    with path.open("rb") as stream:
        packet = stream.read(LIMIT+1)
    require(0 < len(packet) <= LIMIT)
    data = json.loads(packet.decode("utf-8"), object_pairs_hook=unique)
    repeats = validate(data)
    root = reading("Agreement", "all", data["all"])
    root.params.update({"reference": data["reference"], "decision": data["reason"], "repetitions": repeats})
    root.metrics["minimum.percent"] = data["minimum"]
    children = [reading(name.title(), name, data[name]) for name in FOLDS[1:] if data[name] is not None]
    report = {"reason": data["reason"], "families": data["all"]["candidate"]["families"],
              "projects": data["all"]["candidate"]["observations"]*2,
              "decision_source": "registered_aggregates", "external_action_authorized": False}
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()
    return Study(root, children, report), digest


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "agreement_v1")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Validate aggregate arithmetic without writing to a tracker")
    mode.add_argument("--audit", action="store_true", help="Re-read the recorded parent and splits")
    parser.add_argument("--directory", type=Path, default=Path(".fabric1-mlflow"))
    args = parser.parse_args()
    try:
        study, digest = load(args.file)
    except (ValueError, OverflowError, OSError, RecursionError, TypeError, KeyError, RuntimeError):
        parser.exit(2, "Expected a consistent aggregate comparison up to 32 KiB. Use Export aggregates.\n")
    report = {"valid": True, **study.report}
    if args.check:
        print(json.dumps(report, allow_nan=False))
        return
    os.umask(0o077)
    try:
        home = args.directory.resolve()
        require(not args.audit or (home/"fabric1.db").is_file())
        home.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (home/".fabric1.lock").open("a") as guard:
            fcntl.flock(guard.fileno(), fcntl.LOCK_EX)
            mlflow = configure(home, False)
            result = push(mlflow, study, digest, "Fabric1 family comparisons", args.audit)
        print(json.dumps({**result, **report}, allow_nan=False))
    except Exception as error:
        print("Agreement tracking failed. Verify the local database and complete split tree.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
