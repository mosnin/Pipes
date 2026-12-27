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


class Case(Record):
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


class Packet(Record):
    format: Literal["fabric1.evidence.v1", "fabric1.evidence.v2", "fabric1.evidence.v3"]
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


def compare_steps(old, fine, limits):
    result = discrepancy(old, fine)
    stable = (not (old.error or fine.error) and result.get("same_sequence", True) and
              result.get("event_shift", 0.) <= limits.eventLimit + 1e-10 and
              result.get("relative_drift", 0.) <= limits.driftLimit)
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
        cost += penalty
        if case.events:
            n += len(case.events.misses) + case.events.violations
        worst = max(worst, n)
        count += n
    objective = 0.
    if data.paired.objective and not failures:
        k, direction = data.paired.objective
        objective = max(c.values[k] * direction for c in rows)
    return failures, worst, count, cost, objective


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
        require(any(k.min is not None or k.max is not None for k in data.checks) or
                any(c.capacity for c in data.cases if c.model == data.selected) or
                (data.protocol and any(k != -1 for k in data.protocol.expected)))
    scores = []
    for i, model in enumerate(data.models):
        require(len(model.parameters) == len(dict(model.parameters)))
        require(not i or set(dict(model.parameters)) == set(start))
        distance = 1. if model.response else 0.
        for key, value in model.parameters:
            scale = max(abs(value), abs(start[key]))
            if scale:
                distance += abs(value/scale - start[key]/scale)
        normal = [base[i, k] for k in sorted(design)]
        fine = [refined[i, k] for k in sorted(design)]
        failed = sum(not compare_steps(x, y, p)["pair_passed"] for x, y in zip(normal, fine, strict=True))
        scores.append((failed, *rank(data, normal + fine), distance, i))
    require(data.selected == min(scores)[-1])
    uncertain, regressions = [], []
    for n, key in enumerate(sorted(reserved)):
        if not compare_steps(base[0, key], refined[0, key], p)["repeatable"]:
            uncertain.append(n)
        if any(rank(data, [grid[data.selected, key]]) > rank(data, [grid[0, key]]) for grid in (base, refined)):
            regressions.append(n)
    require(uncertain == p.uncertain and regressions == p.regressions)
    if data.confirmed:
        require(not (uncertain or regressions))
        require(all(compare_steps(base[pair], c, p)["pair_passed"]
                    for pair, c in refined.items() if c.model == data.selected))


def load(path):
    with path.open("rb") as src:
        raw = src.read(2_000_001)
    require(len(raw) <= 2_000_000)
    data = Packet.model_validate_json(raw)
    require((data.paired is not None) == (data.format == "fabric1.evidence.v3"))
    if not data.paired:
        require((data.protocol is not None) == (data.format == "fabric1.evidence.v2"))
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
    for m in data.models:
        require(bool(m.revision) == bool(m.scopes))
        depth = []
        for i, (parent, _, _, _, index) in enumerate(m.scopes):
            require((parent == -1 if i == 0 else 0 <= parent < i) and -1 <= index < size)
            depth.append(depth[parent] + 1 if i else 0)
            require(depth[i] <= 32)
        if m.scopes:
            require(sorted(row[4] for row in m.scopes if row[4] >= 0) == list(range(size)))
    require(all(c.scope < size and c.start <= c.stop and (c.min is None or c.max is None or c.min <= c.max) for c in data.checks))
    require(sum(len(data.models[c.model].scopes) for c in data.cases if c.model < len(data.models)) <= 24000)
    require({c.model for c in data.cases} == set(range(len(data.models))))
    # Claims about a comparison require a complete, disjoint trial matrix.
    # Validation only runs for the baseline and the selected candidate.
    require(all(len(dict(row)) == len(row) for row in data.conditions))
    require(len({tuple(sorted(row)) for row in data.conditions}) == len(data.conditions))
    design = {c.condition for c in data.cases if c.model == 0 and c.phase == "design"}
    reserved = {c.condition for c in data.cases if c.model == 0 and c.phase == "validation"}
    require(design and not (design & reserved) and design | reserved == set(range(len(data.conditions))))
    cells = {(i, "design", k) for k in design for i in range(len(data.models))}
    cells.update((i, "validation", k) for k in reserved for i in {0, data.selected})
    refined = any(c.phase == "finer" for c in data.cases)
    if data.paired:
        cells.update((i, "finer", k) for i, _, k in list(cells))
    elif refined:
        cells.update((data.selected, "finer", k) for k in design | reserved)
    require(len(cells) == len(data.cases) and cells == {(c.model, c.phase, c.condition) for c in data.cases})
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
        require(bool(c.events) == bool(data.protocol))
        event_failure = False
        if c.events:
            expected = data.protocol.expected
            dt = data.dt / (2 if c.phase == "finer" else 1)
            require(dt > 0)
            steps = (data.protocol.stop - data.protocol.start) / dt
            require(math.isfinite(steps) and abs(steps - (c.samples - 1)) <= 1e-6)
            stride = 1
            if data.protocol.period is not None:
                ratio = data.protocol.period / dt
                require(math.isfinite(ratio))
                stride = round(ratio)
                require(stride >= 1 and abs(stride-ratio) <= 1e-8 and (c.samples - 1) % stride == 0)
            outcomes = defaultdict(list)
            prev = -math.inf
            for command, result, stamp in c.events.steps:
                require(command < len(expected) and stamp >= prev)
                step = (stamp - data.protocol.start) / dt
                require(math.isfinite(step) and 0 <= round(step) < c.samples and abs(step - round(step)) <= 1e-6)
                require(round(step) % stride == 0)
                outcomes[command].append(result)
                prev = stamp
            missed = [i for i, target in enumerate(expected)
                      if target != -1 and (not outcomes[i] or any(r != target for r in outcomes[i]))]
            require(missed == c.events.misses)
            event_failure = bool(missed or c.events.violations)
        require(c.ok == (not (failed or c.negativeStocks or exceeds or c.incomplete or event_failure)))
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
    require(saved and len(saved.data.spans) == len(model.scopes) + 1)
    require(all(saved.info.trace_metadata.get(k) == "fabric1" for k in redact))
    if case.events or case.capacity or case.error or any(k.min is not None or k.max is not None for k in data.checks):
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
    if data.kernel:
        tags["fabric1.capacity_kernel"] = data.kernel
    tested = sum(k.min is not None or k.max is not None for k in data.checks)
    with run(client, experiment, "System study " + digest[:8], None, tags) as root:
        totals = {"models": len(data.models), "cases": len(data.cases), "checked_metrics": tested}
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
            pairs = {(c.model, c.condition): compare_steps(coarse[c.model, c.condition], c, data.paired)
                     for c in data.cases if c.phase == "finer"}
            totals.update({"pairs": len(pairs), "unstable_baselines": len(data.paired.uncertain),
                           "regressions": len(data.paired.regressions), "drift_limit": data.paired.driftLimit,
                           "event_limit": data.paired.eventLimit})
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
                log(client, variant, {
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
                            "satisfied": case.ok, "simulation_error": case.error,
                            "breaches": len(case.breaches), "negative_stocks": case.negativeStocks,
                            "incomplete_pools": case.incomplete, "samples": case.samples,
                            **{f"m{i}": x for i, x in enumerate(case.values)},
                        }
                        for i, (need, cap, declared, wasm) in enumerate(case.capacity):
                            stats.update({f"reserve{i}.demand": need, f"reserve{i}.limit": cap,
                                          f"reserve{i}.declared": declared, f"reserve{i}.wasm": wasm,
                                          f"reserve{i}.margin": cap - need})
                        log(client, job, stats, {f"p{k}": x for k, x in data.conditions[case.condition]})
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
