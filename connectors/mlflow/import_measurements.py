"""Check numeric measurement evidence and compare acquisition order in local MLflow."""
from __future__ import annotations

import argparse
import fcntl
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import re
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "fabric1.measurement-proof.v1"
LIMIT = 64 * 1024
MAX_NUMBER = 10**25 - 1
PRICE = 10**9
# Stored metric histories use doubles. Exact counts and bills are params.
MAX_ORDER_WORK = 1_500_000


def require(condition):
    if not condition:
        raise ValueError("Inconsistent measurement study")


def keys(data, names):
    require(type(data) is dict and set(data) == set(names.split()))


def unique(pairs):
    obj = {}
    for k, v in pairs:
        require(k not in obj)
        obj[k] = v
    return obj


def integer(x, low, high):
    require(type(x) is int and low <= x <= high)
    return x


def numbers(text):
    require(type(text) is str and re.fullmatch(r"0|[1-9][0-9]{0,24}", text))
    return int(text)


def array(xs, low, high):
    require(type(xs) is list and low <= len(xs) <= high)
    return xs


def mask(indices, n, allow_empty=False):
    out = 0
    for i in array(indices, 0 if allow_empty else 1, n):
        bit = 1 << integer(i, 0, n-1)
        require(not out & bit)
        out |= bit
    return out


def circuit(rows, root, n):
    """Count matching starts without evaluating the original simulator."""
    array(rows, 1, 768)
    integer(root, 0, len(rows)-1)
    steps = []
    depth = []
    width = []
    for i, row in enumerate(rows):
        array(row, 1, 513)
        op = integer(row[0], 0, 2)
        if op == 0:
            steps.append((op, mask(row[1:], n, True), 0))
            depth.append(1)
            width.append(1)
        else:
            require(len(row) == 3)
            a, b = (integer(j, 0, i-1) for j in row[1:])
            width.append(width[a]+width[b] if op == 1 else width[a]*width[b])
            depth.append(1+max(depth[a], depth[b]))
            require(depth[i] <= 224 and width[i] <= MAX_NUMBER)
            steps.append((op, a, b))
    active = {root}
    for i in reversed(range(len(steps))):
        require(i in active)
        op, a, b = steps[i]
        if op:
            active.update((a, b))

    @lru_cache(maxsize=8192)
    def remaining(selected):
        values = []
        for op, a, b in steps:
            if op == 0:
                v = int(not selected & a)
            else:
                v = values[a]+values[b] if op == 1 else values[a]*values[b]
            values.append(v)
        return values[root]
    return remaining


def validate_minimum(data, prices, remaining):
    """Every feasible panel hits each certified row. Solve that relaxation."""
    keys(data, "cost chosen required")
    n = len(prices)
    all_bits = (1 << n)-1
    picks = data["chosen"]
    selected = mask(picks, n)
    require(remaining(selected) == 0)
    paid = integer(data["cost"], 0, n*PRICE)
    require(sum(prices[i] for i in picks) == paid)
    # The public solver breaks ties by cardinality. A redundant channel
    # (including one with price zero) would violate that promise.
    require(all(remaining(selected ^ (1 << i)) > 0 for i in picks))
    clauses = []
    for row in array(data["required"], 1, 32):
        clause = mask(row, n)
        require(remaining(all_bits ^ clause) > 0)
        clauses.append(clause)
    clauses.sort(key=int.bit_count)
    work = 0

    @lru_cache(maxsize=8192)
    def minimum(rows):
        nonlocal work
        if not rows:
            return 0
        branch, *tail = rows
        best = n*PRICE+1
        while branch:
            work += 1
            require(work <= 8192)
            bit = branch & -branch
            branch ^= bit
            rest = tuple(row for row in tail if not row & bit)
            best = min(best, prices[bit.bit_length()-1]+minimum(rest))
        return best
    require(minimum(tuple(clauses)) == paid)
    return selected


def acquisition(prices, chosen, remaining, size):
    """Minimize sum of cost times ambiguous passes just before each reading.

    This is an ordering study within a fixed set. No priors, estimates of
    frequency, or observations made later enter the calculation.
    """
    def evaluate(path):
        exposure, used = 0, 0
        for i in path:
            exposure += prices[i]*remaining(used)
            used |= 1 << i
        return exposure

    original = evaluate(chosen)
    if len(chosen) > 12 or size*(1 << len(chosen)) > MAX_ORDER_WORK:
        return list(chosen), original, original, "declared_only"

    @lru_cache(maxsize=None)
    def best(used):
        before = remaining(used)
        if not before:
            return 0, ()
        options = []
        for i in chosen:
            bit = 1 << i
            if used & bit:
                continue
            value, suffix = best(used | bit)
            options.append((value+before*prices[i], (i, *suffix)))
        return min(options)

    score, order = best(0)
    require(len(order) == len(chosen) and score == evaluate(order) <= original)
    return list(order), score, original, "exact_order"


def analyze(packet):
    fields = "source expected external_action_authorized format claim passes target nodes source_sha256 bytes ledger"
    if type(packet) is dict and "draft_only" in packet:
        require(packet["draft_only"] is True)
        fields += " draft_only"
    keys(packet, fields)
    require(packet["external_action_authorized"] is False and packet["format"] == FORMAT)
    require(packet["claim"] in ("minimum_price", "indistinguishable"))
    win = packet["claim"] == "minimum_price"
    ledger = packet["ledger"]
    keys(ledger, "format source expected target passes root nodes prices"+(" optimum" if win else ""))
    for name, prefix in (("source", "fs_"), ("expected", "fx_"), ("source_sha256", "")):
        require(type(packet[name]) is str and re.fullmatch(prefix+r"[0-9a-f]{64}", packet[name]))
    for name in ("source", "expected", "target", "passes", "format"):
        require(ledger[name] == packet[name])
    integer(packet["bytes"], 1, 500000)
    nodes = array(ledger["nodes"], 1, 768)
    size = integer(packet["nodes"], 1, 768)
    require(size == len(nodes))
    numbers(ledger["target"])
    total = numbers(ledger["passes"])
    prices = [integer(x, 0, PRICE) for x in array(ledger["prices"], 0, 512)]
    n = len(prices)
    remaining = circuit(nodes, ledger["root"], n)
    require(total > 0 and remaining(0) == total)
    overlap = remaining((1 << n)-1)
    require(win == (overlap == 0))
    params = {"claim": packet["claim"], "passing_starts": str(total), "common_starts": str(overlap),
              "evidence": "numeric_circuit", "authorization": "none"}
    report = {"claim": packet["claim"], "passing_starts": str(total), "common_starts": str(overlap),
              "source_verified": False, "external_action_authorized": False}
    metrics = {"candidates": n, "family.nodes": size, "all.ambiguous_fraction": overlap/total}
    children, history = [], {}
    if win:
        data = ledger["optimum"]
        selected = validate_minimum(data, prices, remaining)
        order, area, baseline, method = acquisition(prices, data["chosen"], remaining, size)
        report.update(order=order, minimum_cost=data["cost"], exposure=str(area),
                      original_exposure=str(baseline), order_method=method)
        params.update(order_method=method, exposure=str(area), original_exposure=str(baseline))
        metrics.update({"plan.cost": data["cost"], "plan.count": len(order),
                        "order.reduction": (baseline-area)/baseline if baseline else 0.0})
        path, used, spent, prior = [1.0], 0, 0, total
        costs = [0]
        for step, i in enumerate(order, 1):
            bit = 1 << i
            used |= bit
            spent += prices[i]
            left, omitted = remaining(used), remaining(selected ^ bit)
            require(0 <= left < prior and omitted > 0)
            row = Reading("Reading "+str(step),
                          {"ordinal": i, "step": step, "before": str(prior), "after": str(left),
                           "without": str(omitted)},
                          {"channel.cost": prices[i], "prefix.cost": spent, "ambiguous.fraction": left/total,
                           "omitted.fraction": omitted/total, "eliminated.fraction": (prior-left)/total})
            children.append(row)
            path.append(left/total)
            costs.append(spent)
            prior = left
        require(used == selected and prior == 0)
        history = {"prefix.ambiguous_fraction": path, "prefix.cost": costs}
    else:
        require(all(x == 0 for x in prices))
    root = Reading("Measurement plan", params, metrics, history)
    # The tracker receives a digest and numeric results. Neither source,
    # target ID, case names, actual readings nor the circuit are artifacts.
    digest = hashlib.sha256(json.dumps(ledger, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    return Study(root, children, report), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT+1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "measurement_v1")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Validate the numeric measurement circuit without writing to a tracker")
    mode.add_argument("--audit", action="store_true", help="Re-read the recorded parent and readings")
    parser.add_argument("--directory", type=Path, default=Path(".fabric1-mlflow"))
    args = parser.parse_args()
    try:
        study, digest = load(args.file)
    except (ValueError, OverflowError, OSError, RecursionError, TypeError, KeyError, RuntimeError):
        parser.exit(2, "Expected a consistent measurement ledger up to 64 KiB.\n")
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
            result = push(mlflow, study, digest, "Fabric1 measurement plans", args.audit)
        print(json.dumps({**result, **report}, allow_nan=False))
    except Exception as error:
        print("Measurement tracking failed. Check the local database and recorded sequence.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
