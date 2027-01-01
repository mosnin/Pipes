"""Import numeric Fabric1 evidence. This process never loads or runs a system."""

import argparse
from collections import defaultdict
from contextlib import contextmanager
from hashlib import sha256
import fcntl
import json
import math
import os
from pathlib import Path
import re
import sys
import time
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, ValidationError

Ordinal = Annotated[int, Field(ge=0, le=100_000)]
Scalar = Annotated[float, Field(allow_inf_nan=False)]
Setting = tuple[Ordinal, Scalar]
Scope = tuple[int, Ordinal, Ordinal, Ordinal, int]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Model(Record):
    revision: str | None = Field(pattern=r"^fs_[0-9a-f]{64}$")
    parameters: list[Setting] = Field(max_length=6)
    response: tuple[Ordinal, Scalar, Scalar] | None
    scopes: list[Scope] = Field(max_length=1601)


class Check(Record):
    scope: Ordinal
    reading: int = Field(ge=0, le=5)
    min: Scalar | None
    max: Scalar | None
    start: Scalar
    stop: Scalar


class Verification(Record):
    ok: bool
    complete: bool
    states: Ordinal
    rules: Ordinal
    passed: Ordinal
    deadlocks: Ordinal
    sameSequence: bool | None = None
    maxShift: Scalar | None = Field(None, ge=0)
    tolerance: Scalar = Field(ge=0)


class Controller(Record):
    scenario: Ordinal
    period: Scalar | None = Field(None, gt=0)
    start: Scalar
    stop: Scalar
    expected: list[Literal[-1, 0, 1]] = Field(max_length=128)
    verification: Verification | None


class EventLog(Record):
    steps: list[tuple[Ordinal, Literal[-1, 0, 1], Scalar]] = Field(max_length=2048)
    misses: list[Ordinal] = Field(max_length=128)
    violations: Ordinal


Scale = Annotated[float, Field(ge=1e-12, le=1e15)]
Amplitude = Annotated[float, Field(ge=-1e15, le=1e15)]
Vector = Annotated[list[Amplitude], Field(min_length=1, max_length=8)]
Alert = Literal["negative", "protocol", "events", "resources", "resolution", "probe", "joint", "precision", "threshold"]


class Stress(Record):
    peak: Scalar = Field(ge=0, le=1e100)
    peakAt: Scalar
    tail: Scalar = Field(ge=0)
    tailAt: Scalar
    last: Scalar = Field(ge=0)
    signal: Ordinal
    change: Scalar
    returned: Scalar | None = None
    inside: bool
    within: bool


class Replay(Record):
    sign: Literal[-1, 1]
    coarse: Stress
    stress: Stress
    criteria: bool
    ok: bool
    drift: Scalar = Field(ge=0, le=2)
    reading: Ordinal
    step: Ordinal | None = None
    shift: Scalar | None = Field(default=None, ge=0)


class Round(Record):
    candidate: Ordinal
    peak: Scalar = Field(ge=0)
    estimated: Scalar = Field(ge=0, le=1e100)
    delta: Vector
    counterexample: bool
    warnings: list[Alert] = Field(max_length=9)
    replays: tuple[Replay, Replay]
    added: list[Ordinal] = Field(max_length=2)


class Challenge(Record):
    condition: int = Field(ge=0, le=31)
    rounds: int = Field(ge=1, le=6)
    probe: Scalar = Field(ge=.0001, le=1)
    tolerance: Scalar = Field(ge=.000001, le=.25)


class Resilience(Record):
    start: Scalar
    stop: Scalar
    at: Scalar
    recoverBy: Scalar
    dwell: Scalar = Field(gt=0)
    limit: Scale
    band: Scale
    priority: Literal["change", "peak", "tail"]
    sources: list[tuple[Ordinal, Scale]] = Field(min_length=1, max_length=8)
    outputs: list[tuple[Ordinal, Scale, Amplitude]] = Field(min_length=1, max_length=16)
    vectors: list[Vector] = Field(min_length=1, max_length=64)
    initial: int = Field(ge=1, le=32)
    challenge: Challenge | None = None
    history: list[Round] = Field(max_length=6)
    simulations: int = Field(ge=1, le=128)
    perRound: int = Field(ge=0, le=54)
    status: Literal["fixed", "clear", "review", "exhausted", "repeated", "infeasible"]


Bound = Scalar | Literal["-0"] | None
ActivationCount = Annotated[int, Field(ge=0, le=4_000_000)]
TimingRecord = tuple[Literal["pass", "fail", "open", "untested"], Ordinal | None, ActivationCount,
                     ActivationCount, Bound, Bound, Ordinal, Annotated[list[Ordinal], Field(max_length=39)]]


class Timing(Record):
    base: Literal["fabric1.evidence.v1", "fabric1.evidence.v2", "fabric1.evidence.v3", "fabric1.evidence.v4", "fabric1.evidence.v5", "fabric1.evidence.v6", "fabric1.evidence.v8", "fabric1.evidence.v9"]
    rules: list[tuple[Ordinal, Ordinal, Ordinal]] = Field(min_length=1, max_length=128)


class Case(Record):
    timing: list[TimingRecord] | None = Field(default=None, min_length=1, max_length=128)
    stress: Stress | None = None
    predicted: list[Scalar] | None = Field(default=None, min_length=1, max_length=2048)
    events: EventLog | None = None
    model: Ordinal
    phase: Literal["design", "validation", "finer"]
    condition: Ordinal
    ok: bool
    error: bool
    negativeStocks: Ordinal
    samples: Ordinal
    values: list[Scalar] = Field(max_length=1600)
    breaches: list[Ordinal] = Field(max_length=1600)
    incomplete: Ordinal
    capacity: list[tuple[int, int, Ordinal, int]] = Field(max_length=16)


class Paired(Record):
    driftLimit: Scalar = Field(ge=0, le=2)
    eventLimit: Scalar = Field(ge=0)
    regressions: list[Ordinal] = Field(max_length=32)
    uncertain: list[Ordinal] = Field(max_length=32)
    baseline: list[Setting] = Field(max_length=6)
    objective: tuple[Ordinal, Literal[-1, 1]] | None


BigCount = Annotated[str, Field(pattern=r"^(0|[1-9][0-9]{0,40})$")]
Cost = Annotated[int, Field(ge=0, le=32_000_000_000)]


class Position(Record):
    scope: Ordinal
    options: list[Ordinal] = Field(min_length=1, max_length=16)


class Design(Record):
    choices: list[Ordinal] = Field(min_length=1, max_length=38)
    cost: Cost
    rank: BigCount
    method: Literal["base", "exact", "single", "common", "sample", "mutation", "crossover"]
    parents: list[Ordinal] = Field(max_length=2)


Levels = Annotated[list[Scalar], Field(min_length=2, max_length=65)]


class Architecture(Record):
    axes: list[tuple[Ordinal, Levels]] | None = Field(default=None, min_length=1, max_length=6)
    total: BigCount
    affordable: BigCount
    budget: Cost
    complete: bool
    trials: int = Field(ge=2, le=60)
    seed: int = Field(ge=0, le=0xffffffff)
    priority: Literal["cost", "risk", "performance"]
    prices: list[Annotated[int, Field(ge=0, le=1_000_000_000)]] = Field(min_length=1, max_length=16)
    slots: list[Position] = Field(min_length=1, max_length=32)
    designs: list[Design] = Field(min_length=2, max_length=60)
    frontier: list[Ordinal] = Field(max_length=60)
    riskIndex: Ordinal | None


class Calibration(Record):
    start: Scalar
    stop: Scalar
    traces: list[Annotated[list[Annotated[list[Scalar], Field(min_length=2, max_length=9)]],
                           Field(min_length=1, max_length=256)]] = Field(min_length=1, max_length=64)
    channels: list[Setting] = Field(min_length=1, max_length=8)


Slot = Annotated[int, Field(ge=1, le=12)]
Tick = Annotated[int, Field(ge=0, le=9007199254740991)]
Batch = Annotated[list[tuple[Ordinal, Literal[-1, 0, 1], Tick]], Field(min_length=1, max_length=64)]
Orders = Annotated[list[Ordinal], Field(max_length=64)]


class Stream(Record):
    width: int = Field(ge=1, le=64)
    batches: list[Batch] = Field(max_length=12)


class ScheduleDesign(Record):
    verified: bool
    complete: bool
    states: Ordinal
    rules: Ordinal
    passed: Ordinal
    deadlocks: Ordinal
    first: Ordinal | None = None
    returnWithin: Ordinal | None = None
    longestGap: Ordinal | None = None
    guards: Ordinal | None = None
    passes: Ordinal
    misses: Ordinal


class Schedules(Record):
    start: Scalar
    stop: Scalar
    period: Scalar | None = Field(None, gt=0)
    slots: Slot
    prefix: list[Ordinal] = Field(max_length=12)
    spacing: Tick
    finer: bool
    eventLimit: Scalar = Field(ge=0)
    driftLimit: Scalar = Field(ge=0, le=2)
    lead: list[tuple[Ordinal, Literal[-1, 0, 1], Scalar | None]] = Field(max_length=128)
    streams: list[Stream] = Field(min_length=2, max_length=4)
    designs: list[ScheduleDesign] = Field(min_length=1, max_length=2)
    actions: Ordinal
    orders: int = Field(ge=1, le=64)
    overlap: Orders
    gains: Orders
    regressions: Orders
    uncertain: Orders


class Packet(Record):
    schedules: Schedules | None = None
    resilience: Resilience | None = None
    calibration: Calibration | None = None
    architecture: Architecture | None = None
    timing: Timing | None = None
    format: Literal["fabric1.evidence.v1", "fabric1.evidence.v2", "fabric1.evidence.v3", "fabric1.evidence.v4", "fabric1.evidence.v5", "fabric1.evidence.v6", "fabric1.evidence.v7", "fabric1.evidence.v8", "fabric1.evidence.v9"]
    paired: Paired | None = None
    protocol: Controller | None = None
    sampledForcing: bool = False
    source: Literal["simulation"]
    method: Literal["rk4", "euler"]
    dt: Scalar = Field(gt=0)
    seed: int = Field(ge=0, le=9007199254740991)
    kernel: str | None = Field(pattern=r"^[0-9a-f]{64}$")
    selected: Ordinal
    confirmed: bool
    largestDrift: Scalar | None
    models: list[Model] = Field(min_length=1, max_length=128)
    conditions: list[Annotated[list[Setting], Field(max_length=16)]] = Field(min_length=1, max_length=64)
    checks: list[Check] = Field(max_length=1600)
    cases: list[Case] = Field(min_length=1, max_length=128)


def require(valid):
    if not valid:
        raise ValueError("Inconsistent Fabric1 evidence")


def check_traces(data):
    """Observed values share the original grid. Never treat observations as extra independent runs."""
    fit = data.calibration
    if not fit:
        require(all(c.predicted is None for c in data.cases))
        return
    require(data.paired.baseline and not data.paired.objective)
    require(len(data.models) >= 2 and not any(m.response for m in data.models))
    require(fit.start < fit.stop and len(fit.traces) == len(data.conditions))
    require(len({i for i, _ in fit.channels}) == len(fit.channels))
    require(all(1e-12 <= tolerance <= 1e15 for _, tolerance in fit.channels))
    steps = (fit.stop - fit.start) / data.dt
    require(math.isfinite(steps) and abs(steps - round(steps)) < 1e-6)
    if data.protocol:
        require(fit.start == data.protocol.start and fit.stop == data.protocol.stop)
    n = len(fit.channels)
    require(sum(len(trace) * n for trace in fit.traces) <= 2048)
    require(sum(len(fit.traces[c.condition]) * n for c in data.cases) <= 12000)
    for trace in fit.traces:
        last = -1
        for row in trace:
            require(len(row) == n + 1 and all(abs(x) <= 1e15 for x in row))
            step = (row[0] - fit.start) / data.dt
            require(math.isfinite(step) and abs(step - round(step)) <= 1e-7)
            require(last < round(step) <= round(steps))
            last = round(step)
    for case in data.cases:
        if case.error:
            require(case.predicted is None)
        else:
            require(case.samples == round(steps) * (2 if case.phase == "finer" else 1) + 1)
            require(case.predicted and len(case.predicted) == n * len(fit.traces[case.condition]))


def repeated_traces(data, reserved):
    if not data.calibration:
        return 0
    fit = data.calibration
    keys = [tuple((round((row[0] - fit.start) / data.dt), *row[1:]) for row in trace)
            for trace in fit.traces]
    return sum(keys.count(keys[i]) > 1 for i in reserved)


def channel_metrics(fit, case):
    """Summaries in the original signal unit. No readings, timestamps or user labels."""
    if not fit or case.error:
        return {}
    result = {}
    n = len(fit.channels)
    trace = fit.traces[case.condition]
    for k, (number, limit) in enumerate(fit.channels):
        delta = [row[k+1] - case.predicted[i*n + k] for i, row in enumerate(trace)]
        prefix = f"signal{number}."
        result.update({
            prefix+"rmse": math.sqrt(math.fsum(e*e for e in delta) / len(delta)),
            prefix+"mae": math.fsum(abs(e) for e in delta) / len(delta),
            prefix+"bias": math.fsum(delta) / len(delta),
            prefix+"max_error": max(abs(e) for e in delta),
            prefix+"outside": sum(abs(e/limit) > 1 for e in delta),
            prefix+"tolerance": limit,
        })
    return result


def measurement_fit(fit, case):
    if case.error or not fit:
        return {}
    n = len(fit.channels)
    trace = fit.traces[case.condition]
    errors = [(sample - case.predicted[i*n + k]) / fit.channels[k][1]
              for i, row in enumerate(trace) for k, sample in enumerate(row[1:])]
    worst = max(abs(e) for e in errors)
    require(worst <= 1e50)
    total = 0.
    for err in errors:
        total += err * err
    return {"normalized_rmse": math.sqrt(total / len(errors)), "peak_residual": worst,
            "trace_readings": len(errors), "outside_tolerance": sum(abs(e) > 1 for e in errors)}


def sensor_drift(a, b, fit):
    n = len(fit.channels)
    return max(abs(x - y) / fit.channels[i % n][1]
               for i, (x, y) in enumerate(zip(a.predicted, b.predicted, strict=True)))


def discrepancy(old, fine):
    """Return numeric fields suitable for a case run. Empty implies a failed calculation."""
    if old.error or fine.error:
        return {}
    require(fine.samples == old.samples * 2 - 1)
    result = {}
    if old.values:
        drift = 0.
        for x, y in zip(old.values, fine.values, strict=True):
            scale = max(1e-12, abs(x), abs(y))
            drift = max(drift, abs(x/scale - y/scale))
        result["relative_drift"] = drift
    if old.events:
        xs, ys = old.events.steps, fine.events.steps
        same = len(xs) == len(ys) and all(x[:2] == y[:2] for x, y in zip(xs, ys, strict=True))
        result["same_sequence"] = same
        if same:
            result["event_shift"] = max((abs(x[2] - y[2]) for x, y in zip(xs, ys, strict=True)), default=0.)
    return result


def compare_steps(old, fine, limits, calibration=None):
    result = discrepancy(old, fine)
    if calibration and not (old.error or fine.error):
        result["signal_drift"] = sensor_drift(old, fine, calibration)
    stable = (not (old.error or fine.error) and result.get("same_sequence", True) and
              result.get("event_shift", 0.) <= limits.eventLimit + 1e-10 and
              max(result.get("relative_drift", 0.), result.get("signal_drift", 0.)) <= limits.driftLimit)
    return dict(result, repeatable=stable, pair_passed=stable and old.ok and fine.ok)


def rank(data, rows):
    failures = worst = count = 0
    cost = 0.
    for case in rows:
        if case.error:
            failures += 1
            continue
        n = len(case.breaches) + case.negativeStocks + case.incomplete
        penalty = 0.
        for i in case.breaches:
            x, check = case.values[i], data.checks[i]
            bound = check.min if check.min is not None and x < check.min else check.max
            penalty += min(1e12, abs(x - bound) / (abs(bound) or 1))
        for peak, cap, _, _ in case.capacity:
            if peak > cap:
                n += 1
                penalty += (peak - cap) / (cap or 1)
        for state, _, _, _, _, high, _, _ in case.timing or ():
            if state != "pass":
                n += 1
                penalty += min(1e12, abs(float(high))) if state == "fail" else 1
        if data.calibration:
            peak = measurement_fit(data.calibration, case)["peak_residual"]
            if peak > 1:
                penalty += min(1e12, peak - 1)
                n += 1
        cost += penalty
        if case.events:
            n += len(case.events.misses) + case.events.violations
        worst = max(worst, n)
        count += n
    objective = 0.
    if data.paired.objective and not failures:
        k, direction = data.paired.objective
        objective = max(c.values[k] * direction for c in rows)
    if data.calibration and not failures:
        objective = max(measurement_fit(data.calibration, c)["normalized_rmse"] for c in rows)
    return failures, worst, count, cost, objective


def validate_library(data, size):
    """Recount feasible placements from prices and reconstruct each index."""
    a = data.architecture
    require(not any(m.response for m in data.models))
    if a.axes:
        require(not data.models[0].parameters)
        require(len({k for k, _ in a.axes}) == len(a.axes))
        require(all(len(set(values)) == len(values) for _, values in a.axes))
        require(data.paired.baseline == [(key, values[0]) for key, values in a.axes])
        require(not ({k for k, _ in a.axes} & {k for condition in data.conditions for k, _ in condition}))
    else:
        require(not data.paired.baseline and not any(m.parameters for m in data.models))
    require(len(a.designs) == len(data.models))
    require(a.priority != "performance" or data.paired.objective)
    require(a.priority != "risk" or a.riskIndex is not None)
    if a.riskIndex is not None:
        require(a.riskIndex == len(data.checks) - 1)
        check = data.checks[a.riskIndex]
        require(check.scope == 0 and check.min is None and (check.max is None or 0 <= check.max <= 1))
        require(not data.paired.objective or data.paired.objective[0] < a.riskIndex)
    require(len({s.scope for s in a.slots}) == len(a.slots))
    require(sum(len(s.options) for s in a.slots) <= 128)
    # Scope ordinals refer to the original assembly in traversal order.
    # A single installation cannot replace a part and its parent at once.
    targets = {s.scope for s in a.slots}
    occupied = set()
    for i, (parent, _, _, _, index) in enumerate(data.models[0].scopes):
        require(index == i)
        if parent in occupied:
            require(i not in targets)
            occupied.add(i)
        elif i in targets:
            occupied.add(i)
    prices = []
    for s in a.slots:
        require(0 < s.scope < size and len(set(s.options)) == len(s.options))
        require(all(j < len(a.prices) for j in s.options))
        prices.append([0] + [a.prices[j] for j in s.options])
    prices.extend([0] * len(values) for _, values in a.axes or [])
    require(math.prod(map(len, prices)) == int(a.total))
    suffix = [0] * (len(prices) + 1)
    for k in reversed(range(len(prices))):
        suffix[k] = suffix[k + 1] + max(prices[k])
    require(a.budget <= suffix[0])
    cache = {}

    def count(i, left):
        if left < 0:
            return 0
        if i == len(prices):
            return 1
        left = min(left, suffix[i])
        key = i, left
        if key not in cache:
            require(len(cache) < 50_000)
            cache[key] = sum(count(i + 1, left - price) for price in prices[i])
        return cache[key]

    affordable = count(0, a.budget)
    require(affordable == int(a.affordable) and a.complete == (affordable <= a.trials))
    require(len(a.designs) == min(affordable, a.trials))
    require(len({v.rank for v in a.designs}) == len(a.designs))
    for n, v in enumerate(a.designs):
        require(len(v.choices) == len(prices))
        require((n == 0) == (v.method == "base") == (not any(v.choices)))
        require(not n or (v.method == "exact") == a.complete)
        require(len(v.parents) == {"mutation": 1, "crossover": 2}.get(v.method, 0))
        require(all(i < n for i in v.parents) and len(set(v.parents)) == len(v.parents))
        cost = ordinal = 0
        for i, selected in enumerate(v.choices):
            require(selected < len(prices[i]))
            for j in range(selected):
                ordinal += count(i + 1, a.budget - cost - prices[i][j])
            cost += prices[i][selected]
        require(cost == v.cost <= a.budget and int(v.rank) == ordinal)
        if n and a.axes:
            levels = v.choices[len(a.slots):]
            require(data.models[n].parameters == [
                (key, values[index]) for (key, values), index in zip(a.axes, levels, strict=True)])
        if a.complete:
            require(n == ordinal)


def intervention_metrics(data, number):
    """Reconstruct the matched change sets from numeric screening cases only."""
    arch = data.architecture
    if not arch or not arch.axes:
        return {}
    target = arch.designs[number].choices
    changed = [i for i, value in enumerate(target) if value]
    count = len(changed)
    full = (1 << count) - 1
    fine = {(c.model, c.condition): c for c in data.cases if c.phase == "finer"}
    observed = usable = 0
    passed, readings = {}, {}
    for model, candidate in enumerate(arch.designs):
        if any(x and x != y for x, y in zip(candidate.choices, target, strict=True)):
            continue
        mask = sum(1 << i for i, key in enumerate(changed) if candidate.choices[key])
        observed += 1
        normal = [c for c in data.cases if c.model == model and c.phase == "design"]
        refined = [fine[model, c.condition] for c in normal]
        checks = [compare_steps(c, r, data.paired) for c, r in zip(normal, refined, strict=True)]
        if not checks or any(not check["repeatable"] for check in checks):
            continue
        usable += 1
        passed[mask] = all(check["pair_passed"] for check in checks)
        if data.paired.objective:
            k, sign = data.paired.objective
            readings[mask] = sign * max(c.values[k] * sign for c in normal + refined)
    complete = usable == full + 1
    result = {"combinations_expected": full + 1, "combinations_observed": observed,
              "combinations_usable": usable, "attribution_complete": int(complete)}
    if 0 in readings and full in readings:
        result["joint_delta"] = readings[full] - readings[0]
    for i, key in enumerate(changed):
        bit = 1 << i
        neighbor = full ^ bit
        if passed.get(full) and neighbor in passed:
            result[f"change{key}.required"] = int(not passed[neighbor])
        if complete and readings:
            # Sum the contributions in every ordering by the number of
            # predecessors. The evidence format permits at most 60 designs.
            result[f"change{key}.mean"] = sum(
                (readings[mask | bit] - value) / (count * math.comb(count - 1, mask.bit_count()))
                for mask, value in readings.items() if not mask & bit)
    if complete and readings:
        result["interaction"] = result["joint_delta"] - sum(
            readings[1 << i] - readings[0] for i in range(count))
    return {k: v for k, v in result.items() if math.isfinite(v)}


def retained_indices(data, number):
    # Only descendants of replaced slots may disappear from the source map.
    arch = data.architecture
    changed = {s.scope for i, s in enumerate(arch.slots) if arch.designs[number].choices[i]}
    omit = set()
    for i, row in enumerate(data.models[0].scopes):
        if row[0] in omit or row[0] in changed:
            omit.add(i)
    return set(range(len(data.models[0].scopes))) - omit


def verify_frontier(arch, points):
    def order(i):
        return sum(map(bool, arch.designs[i].choices)), i

    front = []
    for index, metrics in points:
        dominated = any(other != index and all(a <= b for a, b in zip(values, metrics)) and
                        (order(other) < order(index) or any(a < b for a, b in zip(values, metrics)))
                        for other, values in points)
        if not dominated:
            front.append((metrics, index))
    require(arch.frontier == [i for _, i in sorted(front)])


def metric(value):
    return float(format(value, ".13g"))


def sample_index(test, value, dt):
    tick = (value - test.start) / dt
    require(math.isfinite(tick) and 0 <= round(tick) <= 20000 and abs(tick - round(tick)) <= 1e-6)
    return round(tick)


def check_stress(test, s, dt):
    require(s.signal < len(test.outputs) and s.last <= s.tail <= s.peak)
    require(s.within == (s.peak <= test.limit and s.tail <= test.band))
    require(s.inside == (s.peak <= test.band))
    require(abs(s.change) / test.outputs[s.signal][1] <= s.peak * (1 + 1e-10))
    require(abs(s.change) / test.outputs[s.signal][1] * math.sqrt(len(test.outputs)) >= s.peak * (1 - 1e-10))
    first, peak, deadline, tail, end = [sample_index(test, t, dt) for t in
                                       [test.at, s.peakAt, test.recoverBy, s.tailAt, test.stop]]
    require(first <= peak <= end and deadline <= tail <= end)
    require(peak < deadline or (s.peak == s.tail and peak == tail))
    require(tail != end or s.tail == s.last)
    require((s.returned is None) == (s.last > test.band))
    if s.returned is not None:
        back = sample_index(test, s.returned, dt)
        require(first <= back <= end and s.inside == (back == first))
        require((back <= deadline) == (s.tail <= test.band))
        require(s.inside or back > peak)
        require(s.tail <= test.band or back > tail)


def family(row, vector):
    # Rescaled and reversed vectors share one direction. Match the engine's
    # rounding at 1e-9 of the largest nonzero component.
    largest = max(vector, key=abs)
    return row, tuple(math.floor(x / largest * 1e9 + .5) for x in vector) if largest else ()


def verify_challenges(data, design, reserved, base, refined, distances, rows):
    t, p = data.resilience, data.paired
    n, count = len(t.sources), len(data.models)
    require(len(t.vectors) == len(rows) and all(len(row) == n for row in t.vectors))
    require(len({(r, tuple(v)) for r, v in zip(rows, t.vectors, strict=True)}) == len(rows))
    learned = {family(rows[i], t.vectors[i]) for i in design}
    require(t.simulations == len(data.cases) + len(t.history) * t.perRound)
    require(not data.confirmed or t.status in ("clear", "fixed"))
    seen = t.initial
    require(seen <= len(design))
    if not t.challenge:
        require(t.status == "fixed" and not t.history and not t.perRound and seen == len(design))
    else:
        control = t.challenge
        require(control.condition < seen and len(t.history) <= control.rounds)
        origin = rows[control.condition]
        require(t.perRound == (8 if n == 1 and control.probe == 1 else 6 + 6*n))
        limit = seen + 2*(control.rounds-1)
        require(limit <= 32 and 2*(limit*count + min(2, count)*len(reserved)) + control.rounds*t.perRound <= 128)
        learned.add((origin, ()))
        for i in range(n):
            learned.add(family(origin, [int(i == j) for j in range(n)]))

        def winning_pair():
            scores = []
            for i in range(count):
                left, right = ([grid[i, j] for j in range(seen)] for grid in (base, refined))
                losses = sum(not compare_steps(x, y, p)["pair_passed"] for x, y in zip(left, right, strict=True))
                scores.append((losses, *rank(data, left+right), distances[i], i))
            best = min(scores)
            return best[0], best[-1]

        status = None
        for k, trial in enumerate(t.history):
            require(status is None)
            losses, winner = winning_pair()
            require(losses == 0 and winner == trial.candidate)
            require(len(trial.delta) == n and len(set(trial.warnings)) == len(trial.warnings))
            length = math.hypot(*(x / t.sources[i][1] for i, x in enumerate(trial.delta)))
            require(math.isclose(length, 1., abs_tol=1e-10))
            learned.add(family(origin, trial.delta))
            require([x.sign for x in trial.replays] == [1, -1])
            require(trial.peak == max(x.stress.peak for x in trial.replays))
            require(trial.counterexample == any(not x.ok for x in trial.replays))
            new = []
            for x in trial.replays:
                check_replay(data, x)
                vector = [v*x.sign for v in trial.delta]
                prior = next((j for j in range(seen) if rows[j] == origin and t.vectors[j] == vector), None)
                if prior is None:
                    new.append((x, vector))
                else:
                    check_pair(base[winner, prior], refined[winner, prior], x, p)
            if not trial.counterexample:
                status = "review" if trial.warnings else "clear"
            elif k+1 == control.rounds:
                status = "exhausted"
            elif not new:
                status = "repeated"
            if status:
                require(not trial.added)
            else:
                require(trial.added == list(range(seen, seen+len(new))) and seen+len(new) <= len(design))
                for j, (x, vector) in zip(trial.added, new, strict=True):
                    require(rows[j] == origin and t.vectors[j] == vector)
                    check_pair(base[winner, j], refined[winner, j], x, p)
                seen += len(new)
        if status is None:
            require(len(t.history) < control.rounds and winning_pair()[0] > 0)
            status = "infeasible"
        require(t.status == status and len(design) == seen)
    require(not any(family(rows[i], t.vectors[i]) in learned for i in reserved))


def check_replay(data, x):
    t, p = data.resilience, data.paired
    check_stress(t, x.coarse, data.dt)
    check_stress(t, x.stress, data.dt / 2)
    require(not x.criteria or (x.stress.within and x.coarse.within))
    require(x.reading < len(data.checks))
    for j, key in enumerate(("peak", "tail"), start=len(data.checks)-2):
        a, b = getattr(x.coarse, key), getattr(x.stress, key)
        scale = max(1e-12, a, b)
        drift = abs(a/scale - b/scale)
        require(drift <= x.drift and (x.reading != j or drift == x.drift))
    require(int(x.shift is not None) + int(x.step is not None) == int(bool(data.protocol)))
    require(x.ok == (x.criteria and x.drift <= p.driftLimit and x.step is None and
                     (x.shift or 0.) <= p.eventLimit + 1e-10))


def check_pair(original, fine, x, limits):
    require(not (original.error or fine.error))
    require(x.coarse == original.stress and x.stress == fine.stress)
    pair = compare_steps(original, fine, limits)
    require(x.criteria == (original.ok and fine.ok) and x.ok == pair["pair_passed"])
    require(x.drift == pair["relative_drift"] and x.shift == pair.get("event_shift"))


def validate_resilience(data, design, reserved, base, refined, distances):
    t = data.resilience
    require(data.dt / 2 > 0 and t.start <= t.at < t.recoverBy < t.stop and t.band < t.limit)
    require(t.recoverBy + t.dwell <= t.stop + data.dt*1e-7 and not any(m.response for m in data.models))
    require(len(data.checks) >= 2)
    require(all(len({x[0] for x in axis}) == len(axis) for axis in (t.sources, t.outputs)))
    for k, value, start in zip(data.checks[-2:], (t.limit, t.band), (t.at, t.recoverBy), strict=True):
        require(k == Check(scope=0, reading=2, min=None, max=value, start=start, stop=t.stop))
    require(data.paired.objective == (None if t.priority == "change" else
                                      (len(data.checks)-2+int(t.priority == "tail"), 1)))
    require(not data.protocol or (data.protocol.start, data.protocol.stop) == (t.start, t.stop))
    ticks = sample_index(t, t.stop, data.dt)
    require(sample_index(t, t.at, data.dt) < sample_index(t, t.recoverBy, data.dt) < ticks <= 10000)
    for c in data.cases:
        if c.error:
            continue
        fine = c.phase == "finer"
        require(c.samples == ticks * (2 if fine else 1) + 1)
        require(c.values[-2:] == [c.stress.peak, c.stress.tail])
        check_stress(t, c.stress, data.dt / (2 if fine else 1))
    rows = [tuple(sorted(row)) for row in data.conditions]
    verify_challenges(data, design, reserved, base, refined, distances, rows)


def validate_comparison(data, design, reserved, base, refined):
    """Reconstruct the design-only ranking, then hold that choice fixed on validation."""
    p = data.paired
    require(len(design) <= 32 and len(reserved) <= 32 and design == set(range(len(design))))
    require(not p.objective or p.objective[0] < len(data.checks))
    start = dict(p.baseline)
    require(len(start) == len(p.baseline))
    require(all(not set(start).intersection(dict(row)) for row in data.conditions))
    require(not data.models[0].parameters and not data.models[0].response)
    if data.protocol:
        require(data.protocol.verification and data.protocol.verification.tolerance == p.eventLimit)
    else:
        require(data.dt == p.eventLimit)
    if data.confirmed:
        require(data.calibration or any(k.min is not None or k.max is not None for k in data.checks) or
                any(c.capacity for c in data.cases if c.model == data.selected) or
                (data.protocol and any(k != -1 for k in data.protocol.expected)))
    scores, points, distances = [], [], []
    for i, model in enumerate(data.models):
        require(len(model.parameters) == len(dict(model.parameters)))
        require(not i or set(dict(model.parameters)) == set(start))
        distance = 1. if model.response else 0.
        for key, value in model.parameters:
            scale = max(abs(value), abs(start[key]))
            if scale:
                distance += abs(value/scale - start[key]/scale)
        distances.append(distance)
        normal = [base[i, k] for k in sorted(design)]
        fine = [refined[i, k] for k in sorted(design)]
        failed = sum(not compare_steps(x, y, p, data.calibration)["pair_passed"] for x, y in zip(normal, fine, strict=True))
        if data.architecture:
            a = data.architecture
            change = a.designs[i]
            risk = 0.
            if a.riskIndex is not None:
                probabilities = {c.values[a.riskIndex] for c in data.cases if c.model == i and not c.error}
                require(len(probabilities) <= 1 and all(0 <= value <= 1 for value in probabilities))
                risk = next(iter(probabilities), 1.)
            invalid, worst, count, penalty, objective = rank(data, normal + fine)
            target = {"risk": risk, "performance": objective, "cost": change.cost}[a.priority]
            scores.append((int(invalid > 0), failed, invalid, worst, count, metric(penalty), metric(target),
                           change.cost, metric(risk), metric(objective), sum(map(bool, change.choices)), i))
            if not (failed or invalid or count):
                points.append((i, (change.cost, metric(risk), metric(objective))))
        else:
            scores.append((failed, *rank(data, normal + fine), distance, i))
    if data.architecture:
        verify_frontier(data.architecture, points)
    require(data.selected == min(scores)[-1])
    if data.resilience:
        validate_resilience(data, design, reserved, base, refined, distances)
    uncertain, regressions = [], []
    for n, key in enumerate(sorted(reserved)):
        if not compare_steps(base[0, key], refined[0, key], p, data.calibration)["repeatable"]:
            uncertain.append(n)
        for grid in (base, refined):
            candidate, original = grid[data.selected, key], grid[0, key]
            selected_score, baseline_score = rank(data, [candidate]), rank(data, [original])
            if selected_score > baseline_score or (data.calibration and not (candidate.error or original.error)
                                                   and selected_score[-1] > baseline_score[-1]):
                regressions.append(n)
                break
    require(uncertain == p.uncertain and regressions == p.regressions)
    if data.confirmed:
        require(not (uncertain or regressions or repeated_traces(data, reserved)))
        require(all(compare_steps(base[pair], c, p, data.calibration)["pair_passed"]
                    for pair, c in refined.items() if c.model == data.selected))


def timing_status(row):
    state, _, _, _, low, high, inactive, _ = row
    # Signed zero encodes whether an inclusive boundary was negated. JSON
    # numbers lose this information, so failed zero has a separate spelling.
    def order(x, fallback):
        return (fallback, 0) if x is None else (float(x), -1 if x == "-0" else 0)
    lower, upper = order(low, -math.inf), order(high, math.inf)
    require(lower <= upper)
    status = "fail" if upper < (0, 0) else "open" if lower < (0, 0) else "untested" if inactive else "pass"
    require(state == status)
    return status


def verify_timing(data):
    timing = data.timing
    require(bool(timing) == (data.format == "fabric1.evidence.v7"))
    if timing:
        require(sum(n for _, n, _ in timing.rules) <= 1600)
        require(all(scope < len(data.models[0].scopes) and 0 <= k < n <= 40 for scope, n, k in timing.rules))
    for c in data.cases:
        require((c.timing is not None) == bool(timing and not c.error))
        if c.timing is None:
            continue
        require(len(c.timing) == len(timing.rules) and c.model < len(data.models))
        indices = {scope[4] for scope in data.models[c.model].scopes}
        require(all(scope in indices for scope, _, _ in timing.rules))
        for (_, _, length), row in zip(timing.rules, c.timing, strict=True):
            _, tick, total, failures, _, _, inactive, counts = row
            require(len(counts) == length and all(n <= c.samples for n in counts))
            require(failures <= total == sum(counts) and inactive == counts.count(0))
            require(tick is None or tick < c.samples)
            timing_status(row)
    if timing and data.confirmed:
        require(not lost_conditions(data))


def lost_conditions(data):
    references = {(c.phase, c.condition): c.timing for c in data.cases if c.model == 0}
    dropped = 0
    for case in data.cases:
        old = references.get((case.phase, case.condition))
        if case.model == data.selected and case.timing and old:
            for x, y in zip(old, case.timing, strict=True):
                dropped += sum(a > b for a, b in zip(x[7], y[7], strict=True))
    return dropped


def timing_metrics(case):
    if not case.timing:
        return {}
    result = {"timing_passed": sum(r[0] == "pass" for r in case.timing),
              "timing_activations": sum(r[2] for r in case.timing),
              "timing_failures": sum(r[3] for r in case.timing),
              "timing_inactive": sum(r[6] for r in case.timing)}
    for i, (state, tick, total, missed, low, high, inactive, counts) in enumerate(case.timing):
        readings = {"passed": state == "pass", "failed": state == "fail", "open": state == "open",
                    "untested": state == "untested", "critical_tick": tick, "activations": total,
                    "misses": missed, "inactive": inactive, "low": low, "high": high,
                    **{f"condition{j}": n for j, n in enumerate(counts)}}
        result.update({f"timing{i}.{name}": float(v) for name, v in readings.items() if v is not None})
    return result


def schedule_word(s, index):
    """First free turn is the least significant digit."""
    word = list(s.prefix)
    while len(word) < s.slots:
        index, k = divmod(index, len(s.streams))
        word.append(k)
    return word


def schedule_programs(data):
    s = data.schedules
    if not s:
        return None
    n = len(s.streams)
    open_slots = s.slots - len(s.prefix)
    require(0 <= open_slots and s.orders == n**open_slots == len(data.conditions))
    require(s.spacing > 0 and s.stop > s.start and all(k < n for k in s.prefix))
    require(len(data.models) == len(s.designs) == data.selected + 1)
    require(all(m.scopes and not m.parameters and not m.response for m in data.models))
    require(not any(data.conditions) and not data.protocol)
    require(sum(len(c.events.steps) for c in data.cases if c.events) <= 12000)
    require(s.overlap == sorted(set(s.overlap)) and all(k < s.orders for k in s.overlap))
    require(all(a < s.actions and (t is None or s.start <= t <= s.stop) for a, _, t in s.lead))
    for d in s.designs:
        require(d.states > 0 and d.passed <= d.rules)
        require(d.verified == (d.complete and d.passed == d.rules and not d.deadlocks))
    for i, stream in enumerate(s.streams):
        require(len(stream.batches) == open_slots + s.prefix.count(i))
        for batch in stream.batches:
            require(len(batch) == stream.width and any(expect != -1 for _, expect, _ in batch))
            offsets = [tick for _, _, tick in batch]
            require(all(a < s.actions and tick < s.spacing for a, _, tick in batch))
            require(offsets == sorted(offsets) and offsets[0] == stream.batches[0][0][2])
    period = s.period or data.dt
    programs, seen = [], set()
    for i in range(s.orders):
        code = schedule_word(s, i)
        visits = [0] * n
        sequence = list(s.lead)
        for j, k in enumerate(code):
            for a, expected, offset in s.streams[k].batches[visits[k]]:
                at = s.start + (j*s.spacing + offset) * period
                require(math.isfinite(at) and at <= s.stop + 1e-8 * period)
                sequence.append((a, expected, min(s.stop, at)))
            visits[k] += 1
        key = tuple((a, t) for a, _, t in sequence)
        require(len(sequence) <= 128 and key not in seen)
        seen.add(key)
        programs.append(sequence)
    return programs


def verify_schedule_outcomes(data, refined):
    s = data.schedules
    require(s.finer == refined)
    by_cell = {(c.model, c.condition, c.phase): c for c in data.cases}
    gains, losses, unstable = [], [], []
    passes = [0] * len(data.models)
    misses = [0] * len(data.models)
    for i in range(s.orders):
        flags, uncertain = [], False
        for j in range(len(data.models)):
            case = by_cell[j, i, "validation"]
            misses[j] += len(case.events.misses) if case.events else 0
            if refined:
                pair = compare_steps(case, by_cell[j, i, "finer"], s)
                ok = pair["pair_passed"]
                uncertain |= not pair["repeatable"]
            else:
                ok = case.ok
                uncertain |= case.error
            passes[j] += int(ok)
            flags.append(ok)
        if uncertain:
            unstable.append(i)
        elif flags[0] and not flags[-1]:
            losses.append(i)
        elif flags[-1] and not flags[0]:
            gains.append(i)
    require(gains == s.gains and losses == s.regressions and unstable == s.uncertain)
    require(passes == [d.passes for d in s.designs] and misses == [d.misses for d in s.designs])
    supported = bool(refined and gains and not (losses or unstable or s.overlap or lost_conditions(data))
                     and passes[-1] == s.orders and s.designs[-1].verified)
    require(supported == data.confirmed)


def load(path):
    with path.open("rb") as src:
        raw = src.read(2_000_001)
    require(len(raw) <= 2_000_000)
    data = Packet.model_validate_json(raw)
    verify_timing(data)
    edition = data.timing.base if data.timing else data.format
    require((data.schedules is not None) == (edition == "fabric1.evidence.v8"))
    programs = schedule_programs(data)
    require((data.paired is not None) == (edition in ("fabric1.evidence.v3", "fabric1.evidence.v4", "fabric1.evidence.v5", "fabric1.evidence.v6", "fabric1.evidence.v9")))
    require((data.architecture is not None) == (edition in ("fabric1.evidence.v4", "fabric1.evidence.v9")))
    require(bool(data.architecture and data.architecture.axes) == (edition == "fabric1.evidence.v9"))
    require((data.calibration is not None) == (edition == "fabric1.evidence.v5"))
    require((data.resilience is not None) == (edition == "fabric1.evidence.v6"))
    require(all(bool(c.stress) == bool(data.resilience and not c.error) for c in data.cases))
    if not data.paired:
        require((data.protocol is not None) == (edition == "fabric1.evidence.v2"))
    require(data.selected < len(data.models) and data.models[0].scopes)
    require(data.largestDrift is None or 0 <= data.largestDrift <= 2)
    if data.protocol:
        require(data.protocol.scenario < 24 and data.protocol.stop > data.protocol.start)
        require(sum(len(c.events.steps) for c in data.cases if c.events) <= 12000)
        verify = data.protocol.verification
        if verify:
            require(verify.states > 0 and verify.passed <= verify.rules)
            require(verify.ok == (verify.complete and verify.passed == verify.rules and verify.deadlocks == 0))
        if data.confirmed:
            require(verify and verify.ok and verify.sameSequence and verify.maxShift is not None)
            require(verify.maxShift <= verify.tolerance + 1e-10)
    size = len(data.models[0].scopes)
    require(sum(len(m.scopes) for m in data.models) <= 12000)
    if data.architecture:
        validate_library(data, size)
    for position, m in enumerate(data.models):
        require(bool(m.revision) == bool(m.scopes))
        depth = []
        for i, (parent, _, _, _, index) in enumerate(m.scopes):
            require((parent == -1 if i == 0 else 0 <= parent < i) and -1 <= index < size)
            depth.append(depth[parent] + 1 if i else 0)
            require(depth[i] <= 32)
        if m.scopes:
            indices = [row[4] for row in m.scopes if row[4] >= 0]
            if data.architecture and position:
                keep = retained_indices(data, position)
                require(len(set(indices)) == len(indices) and keep.issubset(indices) and m.scopes[0][4] == 0)
            else:
                require(sorted(indices) == list(range(size)))
    require(all(c.scope < size and c.start <= c.stop and (c.min is None or c.max is None or c.min <= c.max) for c in data.checks))
    require(sum(len(data.models[c.model].scopes) for c in data.cases if c.model < len(data.models)) <= 24000)
    require({c.model for c in data.cases} == set(range(len(data.models))))
    # Claims about a comparison require a complete, disjoint trial matrix.
    # Validation only runs for the baseline and the selected candidate.
    require(all(len(dict(row)) == len(row) for row in data.conditions))
    if not data.resilience and not data.schedules:
        require(len({tuple(sorted(row)) for row in data.conditions}) == len(data.conditions))
    design = {c.condition for c in data.cases if c.model == 0 and c.phase == "design"}
    reserved = {c.condition for c in data.cases if c.model == 0 and c.phase == "validation"}
    require(bool(design) != bool(data.schedules) and not (design & reserved)
            and design | reserved == set(range(len(data.conditions))))
    cells = {(i, "design", k) for k in design for i in range(len(data.models))}
    cells.update((i, "validation", k) for k in reserved for i in {0, data.selected})
    refined = any(c.phase == "finer" for c in data.cases)
    if data.paired or (data.schedules and refined):
        cells.update((i, "finer", k) for i, _, k in list(cells))
    elif refined:
        cells.update((data.selected, "finer", k) for k in design | reserved)
    require(len(cells) == len(data.cases) and cells == {(c.model, c.phase, c.condition) for c in data.cases})
    check_traces(data)
    if data.protocol and not data.protocol.verification:
        require(len(data.cases) == 1 and len(data.models) == 1)
    for c in data.cases:
        require(c.condition < len(data.conditions))
        if c.error:
            require(not (c.ok or c.values or c.samples or c.capacity or c.breaches or c.events))
            continue
        m = data.models[c.model]
        require(m.scopes and c.samples and len(c.values) == len(data.checks))
        failed = [
            i for i, (x, k) in enumerate(zip(c.values, data.checks, strict=True))
            if (k.min is not None and x < k.min) or (k.max is not None and x > k.max)
        ]
        require(c.breaches == failed)
        require(all(0 <= n <= 1601 * 2147483647 and 0 <= lim <= 2147483647
                    and declared <= len(m.scopes) and wasm in (0, 1)
                    for n, lim, declared, wasm in c.capacity))
        require(c.incomplete == sum(declared < len(m.scopes) for _, _, declared, _ in c.capacity))
        exceeds = any(n > limit for n, limit, _, _ in c.capacity)
        require(bool(c.events) == bool(data.protocol or data.schedules))
        event_failure = False
        if c.events:
            clock = data.protocol or data.schedules
            script = programs[c.condition] if programs else None
            expected = [x[1] for x in script] if script else data.protocol.expected
            dt = data.dt / (2 if c.phase == "finer" else 1)
            require(dt > 0)
            steps = (clock.stop - clock.start) / dt
            require(math.isfinite(steps) and abs(steps - (c.samples - 1)) <= 1e-6)
            stride = 1
            if clock.period is not None:
                ratio = clock.period / dt
                require(math.isfinite(ratio))
                stride = round(ratio)
                require(stride >= 1 and abs(stride-ratio) <= 1e-8 and (c.samples - 1) % stride == 0)
            outcomes = defaultdict(list)
            prev = -math.inf
            arrivals = defaultdict(list)
            prior_row = (-1, -1)
            for command, result, stamp in c.events.steps:
                require(command < len(expected) and stamp >= prev)
                step = (stamp - clock.start) / dt
                require(math.isfinite(step) and 0 <= round(step) < c.samples and abs(step - round(step)) <= 1e-6)
                require(round(step) % stride == 0)
                outcomes[command].append(result)
                if script:
                    key = (round(step), command)
                    require(prior_row < key)
                    prior_row = key
                    arrivals[command].append(round(step))
                prev = stamp
            if script:
                for i, (_, _, at) in enumerate(script):
                    if at is not None:
                        tick = stride * math.ceil((at - clock.start) / (dt * stride) - 1e-8)
                        require(arrivals[i] == [tick])
            missed = [i for i, target in enumerate(expected)
                      if target != -1 and (not outcomes[i] or any(r != target for r in outcomes[i]))]
            require(missed == c.events.misses)
            event_failure = bool(missed or c.events.violations)
        missed = measurement_fit(data.calibration, c).get("outside_tolerance", 0)
        timing_failure = any(r[0] != "pass" for r in c.timing or ())
        require(c.ok == (not (failed or missed or c.negativeStocks or exceeds or c.incomplete or event_failure or timing_failure)))
    if data.protocol and data.protocol.verification:
        selected = [c for c in data.cases if c.model == data.selected]
        base = {c.condition: c for c in selected if c.phase != "finer"}
        finer = [c for c in selected if c.phase == "finer"]
        v = data.protocol.verification
        require(len(base) + len(finer) == len(selected))
        if finer:
            require(len(finer) == len(base) and set(base) == {c.condition for c in finer})
            same, shift = True, 0.0
            for c in finer:
                original = base[c.condition]
                if original.error or c.error:
                    same = False
                    continue
                xs, ys = original.events.steps, c.events.steps
                if len(xs) != len(ys):
                    same = False
                    continue
                for x, y in zip(xs, ys, strict=True):
                    same = same and x[:2] == y[:2]
                    shift = max(shift, abs(x[2] - y[2]))
            require(same == v.sameSequence)
            require((same and v.maxShift is not None and math.isclose(shift, v.maxShift, abs_tol=1e-10)) or
                    (not same and v.maxShift is None))
        else:
            require(v.sameSequence is None and v.maxShift is None)
    coarse = {c.condition: c for c in data.cases if c.model == data.selected and c.phase != "finer"}
    drift = None
    for c in data.cases:
        if c.model == data.selected and c.phase == "finer" and not (c.error or coarse[c.condition].error):
            old = coarse[c.condition]
            require(c.samples == old.samples * 2 - 1)
            for x, y in zip(c.values, old.values, strict=True):
                scale = max(1e-12, abs(x), abs(y))
                drift = max(drift or 0, abs(x / scale - y / scale))
    require((drift is None and data.largestDrift is None) or
            (drift is not None and data.largestDrift is not None and math.isclose(drift, data.largestDrift, abs_tol=1e-12)))
    if data.confirmed:
        require(refined and data.selected != 0)
        require(any(c.phase == "validation" and c.model == data.selected for c in data.cases))
        require(all(c.ok for c in data.cases if c.model == data.selected))
    if data.schedules:
        verify_schedule_outcomes(data, refined)
    if data.paired:
        validate_comparison(data, design, reserved,
                            {(c.model, c.condition): c for c in data.cases if c.phase != "finer"},
                            {(c.model, c.condition): c for c in data.cases if c.phase == "finer"})
    return data, sha256(raw).hexdigest()


def configure(home, remote):
    # Import the SDK only after explicitly choosing the destination. The
    # packet cannot select a host, an MLflow experiment, an artifact or code.
    for key in list(os.environ):
        if key.startswith("OTEL_") or key in {
            "MLFLOW_TRACING_DESTINATION", "MLFLOW_RUN_ID", "MLFLOW_EXPERIMENT_ID",
            "MLFLOW_EXPERIMENT_NAME", "MLFLOW_ACTIVE_MODEL_ID", "MLFLOW_REGISTRY_URI"
        }:
            os.environ.pop(key)
    os.environ.update({
        "MLFLOW_DISABLE_TELEMETRY": "true",
        "MLFLOW_ENABLE_ASYNC_TRACE_LOGGING": "false",
        "MLFLOW_ENABLE_ASYNC_LOGGING": "false",
        "MLFLOW_ENABLE_SYSTEM_METRICS_LOGGING": "false",
        "MLFLOW_ALLOW_MODEL_CODE_EXECUTION": "false",
        "MLFLOW_TRACE_SAMPLING_RATIO": "1",
    })
    if remote:
        uri = os.environ.get("MLFLOW_TRACKING_URI", "")
        address = urlsplit(uri)
        require(address.scheme == "https" and address.hostname and not address.username
                and not address.password and not address.query and not address.fragment
                and os.environ.get("MLFLOW_TRACKING_INSECURE_TLS", "").lower() not in ("true", "1"))
    else:
        uri = "sqlite:///" + str(home / "fabric1.db")
    os.environ["MLFLOW_TRACKING_URI"] = uri
    os.chdir(home)
    import mlflow

    require(mlflow.__version__ == "3.19.0")
    mlflow.set_tracking_uri(uri)
    return mlflow


@contextmanager
def run(client, experiment, name, parent, tags):
    labels = {"mlflow.user": "fabric1", **tags}
    if parent:
        labels["mlflow.parentRunId"] = parent
    job = client.create_run(experiment, tags=labels, run_name=name)
    try:
        yield job.info.run_id
    except BaseException:
        client.set_terminated(job.info.run_id, status="FAILED")
        raise
    client.set_terminated(job.info.run_id, status="FINISHED")


def log(client, job, metrics, params=None):
    from mlflow.entities import Metric, Param

    stamp = time.time_ns() // 1_000_000
    values = [Metric(k, float(v), stamp, 0) for k, v in metrics.items() if math.isfinite(v)]
    for i in range(0, len(values), 500):
        client.log_batch(job, metrics=values[i:i+500])
    if params:
        client.log_batch(job, params=[Param(k, str(v)) for k, v in params.items()])


def log_events(client, job, history):
    from mlflow.entities import Metric

    log(client, job, {
        "events": len(history.steps), "missed_commands": len(history.misses),
        "safety_violations": history.violations,
        "blocked": sum(outcome == 0 for _, outcome, _ in history.steps),
        "unavailable": sum(outcome == -1 for _, outcome, _ in history.steps),
    })
    stamp = time.time_ns() // 1_000_000
    metrics = [Metric(name, float(value), stamp, i)
               for i, step in enumerate(history.steps)
               for name, value in zip(("event.command", "event.result", "event.simulated_time"), step, strict=True)]
    for i in range(0, len(metrics), 498):
        client.log_batch(job, metrics=metrics[i:i+498])


def trace_case(mlflow, data, case, job):
    from mlflow.entities import AssessmentSource
    from mlflow.tracing.utils.environment import resolve_env_metadata

    # In 3.19 MLflow adds the host user, source path, and Git context to
    # reconstructed traces. Replace these in memory before the root ends.
    redact = {k: "fabric1" for k in resolve_env_metadata()}

    model = data.models[case.model]
    children, metrics = defaultdict(list), defaultdict(list)
    for i, (parent, _, _, _, _) in enumerate(model.scopes):
        children[parent].append(i)
    for i, check in enumerate(data.checks):
        metrics[check.scope].append(i)

    def visit(i):
        _, parts, ports, links, index = model.scopes[i]
        name = f"system.s{index}" if index >= 0 else f"response.r{i}"
        with mlflow.start_span(name, span_type="CHAIN") as part:
            part.set_inputs({"elements": parts, "ports": ports, "connections": links})
            for child in children[i]:
                visit(child)
            part.set_outputs({f"m{k}": case.values[k] for k in metrics[index] if k < len(case.values)})
            part.set_attribute("fabric1.breaches", sum(k in failed for k in metrics[index]))
            if data.timing and case.timing:
                for k, (scope, length, triggers) in enumerate(data.timing.rules):
                    if scope != index:
                        continue
                    state, tick, total, missed, _, _, inactive, _ = case.timing[k]
                    with mlflow.start_span(f"timing.t{k}", span_type="EVALUATOR") as check:
                        check.set_inputs({"rows": length, "conditions": triggers})
                        check.set_outputs({"state": state, "critical_tick": tick, "activations": total,
                                           "missed": missed, "inactive": inactive})

    failed = set(case.breaches)
    with mlflow.start_span("fabric1.simulation_summary", span_type="CHAIN", run_id=job) as root:
        mlflow.update_current_trace(metadata=redact)
        trace = root.trace_id
        root.set_inputs({"model": case.model, "condition": case.condition, "phase": case.phase})
        if model.scopes:
            visit(0)
        if case.events:
            root.set_attribute("fabric1.event_count", len(case.events.steps))
            root.set_attribute("fabric1.unmet_events", len(case.events.misses))
            root.set_attribute("fabric1.safety_violations", case.events.violations)
        root.set_outputs({"meets_checks": case.ok, "simulation_error": case.error})
        mlflow.update_current_trace(tags={"fabric1.phase": case.phase, "fabric1.kind": "reconstructed"})
    saved = mlflow.get_trace(trace)
    require(saved and len(saved.data.spans) == len(model.scopes) + 1 + len(case.timing or ()))
    require(all(saved.info.trace_metadata.get(k) == "fabric1" for k in redact))
    if case.timing or case.events or case.capacity or case.error or any(k.min is not None or k.max is not None for k in data.checks):
        mlflow.log_feedback(trace_id=trace, name="fabric1_checks", value=case.ok,
                            source=AssessmentSource(source_type="CODE", source_id=data.format))
    return trace


def push(mlflow, data, digest, experiment_name, traces):
    experiment = mlflow.set_experiment(experiment_name).experiment_id
    client = mlflow.MlflowClient()
    flavor = "spans_v2" if traces else "runs"
    lookup = (f"tags.\x60fabric1.key\x60 = '{digest}.{flavor}' AND "
              "attributes.status = 'FINISHED'")
    prior = client.search_runs([experiment], filter_string=lookup, max_results=1)
    if prior:
        return {"study": prior[0].info.run_id, "replayed": True}
    tags = {"fabric1.key": digest + "." + flavor, "fabric1.format": data.format,
            "fabric1.kind": "simulation", "fabric1.reported_confirmation": str(data.confirmed).lower()}
    if data.resilience:
        tags["fabric1.search"] = data.resilience.status
        tags["fabric1.priority"] = data.resilience.priority
    if data.kernel:
        tags["fabric1.capacity_kernel"] = data.kernel
    tested = sum(k.min is not None or k.max is not None for k in data.checks)
    with run(client, experiment, "System study " + digest[:8], None, tags) as root:
        totals = {"models": len(data.models), "cases": len(data.cases), "checked_metrics": tested}
        if data.timing:
            rows = [r for c in data.cases for r in c.timing or ()]
            totals.update({"timing_contracts": len(data.timing.rules), "timing_verdicts": len(rows),
                           "timing_passed": sum(r[0] == "pass" for r in rows),
                           "timing_reduced_conditions": lost_conditions(data),
                           "timing_activations": sum(r[2] for r in rows),
                           "timing_failures": sum(r[3] for r in rows)})
        if data.calibration:
            fit = data.calibration
            validation = {c.condition for c in data.cases if c.phase == "validation"}
            totals.update({"signals": len(fit.channels),
                           "repeated_reserved_traces": repeated_traces(data, validation),
                           "design_readings": sum(len(r)*len(fit.channels)
                                                  for i, r in enumerate(fit.traces) if i not in validation),
                           "reserved_readings": sum(len(fit.traces[i])*len(fit.channels) for i in validation)})
        if data.schedules:
            s = data.schedules
            totals.update({"orders": s.orders, "streams": len(s.streams), "turns": s.slots,
                           "gains": len(s.gains), "regressions": len(s.regressions),
                           "unstable_orders": len(s.uncertain), "repeated_requirements": len(s.overlap)})
        if data.protocol:
            totals["scenario"] = data.protocol.scenario
            if data.protocol.period is not None:
                totals["controller_period"] = data.protocol.period
            v = data.protocol.verification
            if v:
                totals.update({"states": v.states, "passed_rules": v.passed, "rules": v.rules, "deadlocks": v.deadlocks})
                if v.maxShift is not None:
                    totals["max_event_shift"] = v.maxShift
        pairs = {}
        if data.paired:
            coarse = {(c.model, c.condition): c for c in data.cases if c.phase != "finer"}
            pairs = {(c.model, c.condition): compare_steps(coarse[c.model, c.condition], c, data.paired, data.calibration)
                     for c in data.cases if c.phase == "finer"}
            totals.update({"pairs": len(pairs), "unstable_baselines": len(data.paired.uncertain),
                           "regressions": len(data.paired.regressions), "drift_limit": data.paired.driftLimit,
                           "event_limit": data.paired.eventLimit})
        if data.architecture:
            arch = data.architecture
            totals.update({"budget": arch.budget, "frontier_size": len(arch.frontier),
                           "search_complete": int(arch.complete), "positions": len(arch.slots)})
            if arch.axes:
                totals["joint_settings"] = len(arch.axes)
                totals.update(intervention_metrics(data, data.selected))
        if data.resilience:
            t = data.resilience
            totals.update({"simulations": t.simulations, "challenge_rounds": len(t.history),
                           "counterexamples": sum(r.counterexample for r in t.history),
                           "generated_cases": sum(len(r.added) for r in t.history),
                           "peak_limit": t.limit, "recovery_band": t.band, "deadline": t.recoverBy})
            for i, trial in enumerate(t.history, 1):
                totals.update({f"round{i}.peak": trial.peak, f"round{i}.design": trial.candidate,
                               f"round{i}.estimated_gain": trial.estimated,
                               f"round{i}.counterexample": int(trial.counterexample)})
        if data.largestDrift is not None:
            totals["largest_relative_drift"] = data.largestDrift
        log(client, root, totals, {"method": data.method, "step": data.dt, "seed": data.seed, "selected": data.selected,
                                   "forcing": "sampled" if data.sampledForcing else "stage"})
        for number, model in enumerate(data.models):
            role = "Baseline" if number == 0 else f"Candidate {number}"
            members = [c for c in data.cases if c.model == number]
            with run(client, experiment, role, root, {
                "fabric1.revision": model.revision or "invalid",
                "fabric1.selected": str(data.selected == number).lower(),
            }) as variant:
                params = {f"p{k}": x for k, x in model.parameters}
                if model.response:
                    params.update(dict(zip(("link", "tau", "initial"), model.response, strict=True)))
                design = [pairs[number, c.condition] for c in members if data.paired and c.phase == "design"]
                layout = {}
                if data.architecture:
                    a = data.architecture
                    v = a.designs[number]
                    params.update({"method": v.method, "rank": v.rank, "priority": a.priority,
                                   "placements": ",".join(str(i) for i in v.choices[:len(a.slots)])})
                    layout = {"installation_cost": v.cost, "replacements": sum(map(bool, v.choices[:len(a.slots)])),
                              "on_frontier": int(number in a.frontier)}
                    if a.axes:
                        layout["settings_changed"] = sum(map(bool, v.choices[len(a.slots):]))
                        layout.update(intervention_metrics(data, number))
                    if a.riskIndex is not None:
                        target = next((c for c in members if not c.error), None)
                        if target:
                            layout["mission_risk"] = target.values[a.riskIndex]
                if data.schedules:
                    d = data.schedules.designs[number]
                    layout.update({"orders_passed": d.passes, "missed_commands": d.misses,
                                   "state_count": d.states, "state_rules": d.rules,
                                   "rules_passed": d.passed, "state_checks_ok": int(d.verified)})
                    for k, value in (("first_visit", d.first), ("return_within", d.returnWithin),
                                     ("longest_gap", d.longestGap), ("guards", d.guards)):
                        if value is not None:
                            layout[k] = value
                log(client, variant, {
                    **layout,
                    **({"admissible": int(all(p["pair_passed"] for p in design))} if data.calibration else {}),
                    **({"design_pairs": len(design), "pairs_passed": sum(p["pair_passed"] for p in design),
                        "repeatable": sum(p["repeatable"] for p in design)} if design else {}),
                    "systems": len(model.scopes), "cases": len(members),
                    "satisfied": sum(c.ok for c in members), "errors": sum(c.error for c in members),
                }, params)
                for case in members:
                    with run(client, experiment, f"{case.phase} {case.condition}", variant, {
                        "fabric1.phase": case.phase, "fabric1.kind": "simulation"
                    }) as job:
                        stats = {
                            **(pairs.get((number, case.condition), {}) if case.phase == "finer" else {}),
                            **measurement_fit(data.calibration, case),
                            **channel_metrics(data.calibration, case),
                            **timing_metrics(case),
                            "satisfied": case.ok, "simulation_error": case.error,
                            "breaches": len(case.breaches), "negative_stocks": case.negativeStocks,
                            "incomplete_pools": case.incomplete, "samples": case.samples,
                            **{f"m{i}": x for i, x in enumerate(case.values)},
                        }
                        if data.schedules:
                            s = data.schedules
                            word = schedule_word(s, case.condition)
                            stats.update({"order": case.condition, "overlap": int(case.condition in s.overlap),
                                          **{f"stream_at_{i}": v for i, v in enumerate(word)}})
                            if case.phase == "finer":
                                base = next(c for c in members if c.condition == case.condition and c.phase == "validation")
                                stats.update(compare_steps(base, case, s))
                        for i, (need, cap, declared, wasm) in enumerate(case.capacity):
                            stats.update({f"reserve{i}.demand": need, f"reserve{i}.limit": cap,
                                          f"reserve{i}.declared": declared, f"reserve{i}.wasm": wasm,
                                          f"reserve{i}.margin": cap - need})
                        inputs = {f"p{k}": x for k, x in data.conditions[case.condition]}
                        if data.resilience:
                            inputs.update({f"delta{i}": v for i, v in enumerate(data.resilience.vectors[case.condition])})
                        if case.stress:
                            s = case.stress
                            stats.update({"peak": s.peak, "peak_time": s.peakAt, "tail_peak": s.tail,
                                          "tail_time": s.tailAt, "final_deviation": s.last, "within_limits": s.within,
                                          "dominant_output": s.signal, "change": s.change})
                            if s.returned is not None:
                                stats["returned"] = s.returned
                        log(client, job, stats, inputs)
                        if case.events:
                            log_events(client, job, case.events)
                        if traces:
                            trace = trace_case(mlflow, data, case, job)
                            client.set_tag(job, "fabric1.trace", trace)
    return {"study": root, "models": len(data.models), "cases": len(data.cases),
            "traces": len(data.cases) if traces else 0, "replayed": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packet", type=Path)
    parser.add_argument("--directory", default=Path(".fabric1-mlflow"), type=Path)
    parser.add_argument("--experiment", default="Fabric1")
    parser.add_argument("--remote", action="store_true", help="Use the operator's HTTPS MLFLOW_TRACKING_URI")
    parser.add_argument("--traces", action="store_true", help="Reconstruct the scope hierarchy as MLflow spans")
    parser.add_argument("--check", action="store_true", help="Validate and count only")
    args = parser.parse_args()
    try:
        require(re.fullmatch("[a-zA-Z0-9 _.-]{1,100}", args.experiment))
        data, digest = load(args.packet)
    except (OSError, ValidationError, ValueError, OverflowError):
        parser.exit(2, "Expected a complete Fabric1 numeric evidence export up to 2 MB.\n")
    if args.check:
        print(json.dumps({"valid": True, "models": len(data.models), "cases": len(data.cases)}))
        return
    home = args.directory.resolve()
    os.umask(0o077)
    home.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        mlflow = configure(home, args.remote)
        with (home / ".fabric1.lock").open("a") as guard:
            fcntl.flock(guard.fileno(), fcntl.LOCK_EX)
            result = push(mlflow, data, digest, args.experiment, args.traces)
        print(json.dumps(result))
    except Exception as error:
        print("MLflow export failed. Check the tracker settings and failed runs.",
              type(error).__name__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
