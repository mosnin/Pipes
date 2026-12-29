"""Shared deterministic storage for validated, numeric Fabric1 studies."""
from __future__ import annotations

from dataclasses import dataclass, field
import math
import re
import time

from import_evidence import log, run


def require(value):
    if not value:
        raise ValueError("Inconsistent tracking record")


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


def audit(client, exp, key, study, root, finished, schema):
    parent = client.get_run(root)
    require(parent.info.experiment_id == exp and parent.data.tags.get("fabric1.key") == key and
            parent.data.tags.get("fabric1.format") == schema and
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
        require(item is not None and item.data.tags.get("fabric1.format") == schema)
        check_run(client, item, ref)


def store(mlflow, study, digest, name, audit_only, schema, suffix):
    require(re.fullmatch(r"[a-f0-9]{64}", digest) and re.fullmatch(r"[a-z0-9_]{1,32}", suffix))
    client = mlflow.MlflowClient()
    found = client.get_experiment_by_name(name)
    require(found or not audit_only)
    experiment = found.experiment_id if found else client.create_experiment(name)
    key = digest + "." + suffix
    query = f"tags.`fabric1.key` = '{key}' AND attributes.status = 'FINISHED'"
    previous = client.search_runs([experiment], filter_string=query, max_results=2)
    require(len(previous) <= 1 and not getattr(previous, "token", None))
    if previous:
        root = previous[0].info.run_id
        audit(client, experiment, key, study, root, True, schema)
    else:
        require(not audit_only)
        tags = {"fabric1.format": schema, "fabric1.key": key}
        with run(client, experiment, study.root.name+" "+digest[:8], None, tags) as root:
            record(client, root, study.root)
            for pos, row in enumerate(study.children, start=1):
                labels = {"fabric1.format": schema, "fabric1.position": str(pos)}
                with run(client, experiment, row.name, root, labels) as child:
                    record(client, child, row)
            audit(client, experiment, key, study, root, False, schema)
        require(client.get_run(root).info.status == "FINISHED")
    return {"study": root, "replayed": bool(previous), "children": len(study.children), "verified": True}
