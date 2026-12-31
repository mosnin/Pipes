"""Reprice delayed dispatch studies and record numeric results in local MLflow."""
from __future__ import annotations

import argparse
from collections import defaultdict
import fcntl
import hashlib
import json
from math import inf
import os
from pathlib import Path
import sys

from import_evidence import configure
from numeric_tracking import Reading, Study, store

FORMAT = "fabric1.reporting-metrics.v1"
LIMIT = 32 * 1024
TOTAL = 23_000_000
UNIT = 1_000_000


def require(test):
    if not test:
        raise ValueError("Inconsistent reporting evidence")


def keys(value, expected):
    require(type(value) is dict and set(value) == set(expected.split()))


def unique(pairs):
    result = dict(pairs)
    require(len(pairs) == len(result))
    return result


def number(value, low, high):
    require(type(value) is int and low <= value <= high)
    return value


def vector(values, low, high, first, last):
    require(type(values) is list and first <= len(values) <= last)
    for v in values:
        number(v, low, high)
    return values


def match(actual, expected):
    # Python's booleans and integral floats compare equal to integers.
    # Keep these types distinct even in the nested claim tables.
    if type(expected) is list:
        require(type(actual) is list and len(actual) == len(expected))
        for left, right in zip(actual, expected, strict=True):
            match(left, right)
    else:
        require(type(actual) is int and actual == expected)


def encode(cost):
    return -1 if cost == inf else cost


class Game:
    def __init__(self, data):
        keys(data, """fixed slots outcomes designs paired verified overlap control reserved delay
            prices change budget switches loads extraLoad capacity cost perfect optimistic
            reason delays selected recommendation frontier""")
        self.data = data
        self.base = len(vector(data["prices"], 0, UNIT, 2, 4))
        slots = number(data["slots"], 1, 12)
        fixed = vector(data["fixed"], 0, self.base - 1, 0, slots - 1)
        self.depth = slots - len(fixed)
        self.size = self.base ** self.depth
        require(self.size <= 64)
        self.outcomes = vector(data["outcomes"], 0, 2, self.size, self.size)
        self.powers = [self.base ** k for k in range(self.depth)]
        self.digits = [tuple(i // power % self.base for power in self.powers) for i in range(self.size)]
        self.masks = 1 << self.depth
        self.owned = number(data["control"], 0, self.masks - 1)
        self.reserved = number(data["reserved"], 0, self.masks - 1)
        require(not self.owned & self.reserved)
        self.delay = min(number(data["delay"], 0, 12), self.depth - 1)
        require(vector(data["designs"], 0, 1, 1, 2) in ([0], [1], [0, 1]))
        for flag in ("verified", "paired"):
            number(data[flag], 0, 1)
        number(data["overlap"], 0, self.size)
        self.choices = vector(data["selected"], 0, self.size - 1, 0, self.size)
        number(data["change"], 0, UNIT)
        number(data["extraLoad"], 0, UNIT)
        number(data["budget"], -1, TOTAL)
        number(data["switches"], -1, 11)
        number(data["capacity"], -1, TOTAL)
        n = self.base if data["capacity"] >= 0 else 0
        vector(data["loads"], 0, UNIT, n, n)
        require(n or data["extraLoad"] == 0)
        self.prices = []
        self.loads = []
        self.changes = []
        for digits in self.digits:
            word = tuple(fixed) + digits
            switches = sum(a != b for a, b in zip(word, word[1:]))
            charge = sum(data["prices"][k] for k in word) + switches * data["change"]
            load = sum(data["loads"][k] for k in word) + switches * data["extraLoad"] if n else 0
            allowed = ((data["capacity"] == -1 or load <= data["capacity"]) and
                       (data["budget"] == -1 or charge <= data["budget"]) and
                       (data["switches"] == -1 or switches <= data["switches"]))
            self.prices.append(charge if allowed else inf)
            self.loads.append(load)
            self.changes.append(switches)
        self.confirmed = [cost if verdict == 1 else inf for cost, verdict in zip(self.prices, self.outcomes)]
        self.hopeful = [cost if verdict else inf for cost, verdict in zip(self.prices, self.outcomes)]

    def outside(self, i, mask):
        return sum(power * lane for k, (power, lane) in enumerate(zip(self.powers, self.digits[i]))
                   if not (mask >> k) & 1)

    def worlds(self, mask):
        return [i for i in range(self.size) if self.outside(i, mask) == i]

    def value(self, mask, delay, costs):
        # Independent minimax recursion on a set of still possible outside
        # words. A delivery partitions the set before this turn's action.
        # Taking the maximum over partitions allows a different decision in
        # each. An owned turn minimizes over one shared lane for the set.
        def visit(tick, words, prefix):
            if tick == self.depth:
                return max(costs[prefix + word] for word in words)
            source = tick - delay - 1
            blocks = defaultdict(list)
            for word in words:
                signal = self.digits[word][source] if source >= 0 else -1
                blocks[signal].append(word)
            offsets = [self.powers[tick] * k for k in range(self.base)] if mask & (1 << tick) else [0]
            return max(min(visit(tick + 1, block, prefix + offset) for offset in offsets)
                       for block in blocks.values())

        return visit(0, self.worlds(mask), 0)

    def check_policy(self, optimum):
        worlds = self.worlds(self.owned)
        if optimum == inf:
            require(not self.choices)
            return
        require(len(self.choices) == len(worlds))
        require(max(self.confirmed[i] for i in self.choices) == optimum)
        actions = {}
        for world, index in zip(worlds, self.choices, strict=True):
            require(self.outside(index, self.owned) == world)
            for k, lane in enumerate(self.digits[index]):
                if self.owned & (1 << k):
                    # A real response may not use the rest of this row.
                    key = (k, self.digits[world][:max(0, k - self.delay)])
                    require(actions.setdefault(key, lane) == lane)

    def diagnose(self, optimum):
        floor = 0
        for world in self.worlds(self.owned):
            domain = [i for i in range(self.size)
                      if self.outside(i, self.owned) == world and self.outcomes[i] == 1]
            if not domain:
                return 1, inf
            price = min(self.confirmed[i] for i in domain)
            if price == inf:
                return 2, inf
            floor = max(floor, price)
        return (3 if optimum == inf else 0), floor

    def compare(self):
        rows, feasible = [], []
        curves = {}
        for mask in range(self.masks):
            if mask & self.reserved:
                continue
            curve = [self.value(mask, t, self.confirmed) for t in range(self.depth)]
            require(curve == sorted(curve))
            curves[mask] = curve
            for t, price in enumerate(curve):
                if price != inf and (t == self.depth - 1 or curve[t + 1] != price):
                    rows.append([mask, price, t])
            current = curve[self.delay]
            if current != inf:
                through = max(i for i, cost in enumerate(curve) if cost == current)
                latest = max(i for i, cost in enumerate(curve) if cost != inf)
                feasible.append((mask.bit_count(), current, -through, -latest, mask))

        def beats(b, a):
            x, y = (b[0].bit_count(), b[1], -b[2]), (a[0].bit_count(), a[1], -a[2])
            return x != y and all(left <= right for left, right in zip(x, y, strict=True))

        frontier = [a for a in rows if not any(beats(b, a) for b in rows)]
        frontier.sort(key=lambda v: (v[0].bit_count(), v[1], -v[2], v[0]))
        recommendation = []
        if feasible:
            _, cost, back, _, mask = min(feasible)
            recommendation = [mask, cost, -back]
        data = self.data
        curve = curves[self.owned]
        optimum = curve[self.delay]
        reason, floor = self.diagnose(optimum)
        hopeful = self.value(self.owned, self.delay, self.hopeful)
        self.check_policy(optimum)
        for field, actual in {
            "delays": list(map(encode, curve)), "cost": encode(optimum), "perfect": encode(floor),
            "optimistic": encode(hopeful), "reason": reason, "recommendation": recommendation,
            "frontier": frontier,
        }.items():
            match(data[field], actual)
        return curves, frontier, recommendation, reason, floor, hopeful


def analyze(packet):
    keys(packet, "format status externalActionAuthorized ledger")
    require(packet["format"] == FORMAT and packet["status"] == "hold"
            and packet["externalActionAuthorized"] is False)
    data = packet["ledger"]
    game = Game(data)
    curves, frontier, best, reason, floor, hopeful = game.compare()
    chosen = curves[game.owned][game.delay]
    metrics = {
        "orders": game.size, "passing": game.outcomes.count(1), "unknown": game.outcomes.count(2),
        "overlap": data["overlap"], "verified": data["verified"], "paired": data["paired"],
        "assignments": len(curves), "comparisons": len(curves) * game.depth, "frontier": len(frontier),
        "controls": game.owned.bit_count(), "reservations": game.reserved.bit_count(),
        "outside_histories": len(game.worlds(game.owned)), "covered": int(chosen != inf),
        "unresolved": int(chosen == inf and hopeful != inf),
        "choices_at_delay": sum(c[game.delay] != inf for c in curves.values()),
    }
    if floor != inf:
        metrics["perfect"] = floor
    if hopeful != inf:
        metrics["optimistic"] = hopeful
    if chosen != inf:
        metrics.update(cost=chosen, foresight_gap=chosen - floor,
                       delay_penalty=chosen - curves[game.owned][0],
                       worst_switches=max(game.changes[i] for i in game.choices))
        if data["capacity"] >= 0:
            metrics["peak_load"] = max(game.loads[i] for i in game.choices)
            metrics["load_margin"] = data["capacity"] - metrics["peak_load"]
        if data["budget"] >= 0:
            metrics["spend_margin"] = data["budget"] - chosen
    if best:
        metrics.update(recommended_controls=best[0].bit_count(), recommended_cost=best[1],
                       recommended_through=best[2])
    params = {k: data[k] for k in ("slots", "delay", "control", "reserved", "change", "budget",
                                  "switches", "capacity", "extraLoad", "reason")}
    params.update(streams=game.base, fixed_turns=len(data["fixed"]), design_count=len(data["designs"]))
    for label in ("prices", "loads"):
        for i, n in enumerate(data[label]):
            params[f"{label}.{i}"] = n

    def history(curve):
        cost = [price for price in curve if price != inf]
        return {"delay.covered": [int(value != inf) for value in curve],
                **({"delay.cost": cost} if cost else {})}

    # Attach one child per non-dominated assignment. A changing price
    # plateau is another point on that child's history, not another run.
    children = []
    for mask in dict.fromkeys(row[0] for row in frontier):
        curve = curves[mask]
        valid = [x for x in curve if x != inf]
        stats = {"controlled_turns": mask.bit_count(), "worst_immediate": valid[0],
                 "last_covered": len(valid) - 1, "through_at_first_cost": curve.count(valid[0]) - 1,
                 "independent": int(len(valid) == game.depth),
                 "outside_histories": len(game.worlds(mask)), "covered": int(curve[game.delay] != inf)}
        if curve[game.delay] != inf:
            stats["cost"] = curve[game.delay]
        children.append(Reading(f"Assignment {len(children) + 1}", {"control": mask}, stats, history(curve)))
    root = Reading("Reporting delay", params, metrics, history(curves[game.owned]))
    digest = hashlib.sha256(json.dumps(data, sort_keys=True, separators=(",", ":"),
                                       allow_nan=False).encode("ascii")).hexdigest()
    report = {"orders": game.size, "histories": metrics["outside_histories"], "reason": reason,
              "covered": chosen != inf, "cost": None if chosen == inf else chosen,
              "comparisons": metrics["comparisons"], "frontier": len(frontier), "held": True}
    return Study(root, children, report), digest


def load(path):
    with path.open("rb") as source:
        raw = source.read(LIMIT + 1)
    require(len(raw) <= LIMIT)
    return analyze(json.loads(raw.decode("utf-8"), object_pairs_hook=unique))


def push(mlflow, study, digest, name, audit_only=False):
    return store(mlflow, study, digest, name, audit_only, FORMAT, "reporting_v1")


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
        parser.exit(2, "Expected a consistent numeric dispatch ledger up to 32 KiB.\n")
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
            result = push(mlflow, study, digest, "Fabric1 reporting delay", args.audit)
        print(json.dumps({**result, **summary}, allow_nan=False))
    except Exception as error:
        print("Reporting study tracking failed. Check the local database and recorded histories.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
