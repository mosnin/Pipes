"""Regression checks for the offline repair tracker, including an actual MLflow database."""
from __future__ import annotations

from copy import deepcopy
import json
import math
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import import_repairs as r

ROOT = Path(__file__).resolve().parent/"examples"


def read(name):
    return json.loads((ROOT/f"repairs-{name}.json").read_text())


def study(name):
    return r.load(ROOT/f"repairs-{name}.json")


def single(values, **settings):
    p = read("outage")
    row = p["rows"][0]
    row.update(coefficients=[values], degree=len(values)-1,
               error=0, mean=sum(values)/len(values)*100)
    p.update(inspections=1, horizon=100, budget=50, rows=[row])
    p.update(settings)
    return r.outages(p).children[0].metrics


class Arithmetic(unittest.TestCase):
    def test_distribution(self):
        sample = study("outage")[0]
        a, b = sample.children
        self.assertAlmostEqual(a.metrics["chance"], .2506036525108701)
        self.assertAlmostEqual(b.metrics["quantile_min"], 104.4001946249)
        self.assertAlmostEqual(a.metrics["shortfall_min"], 239.9532420225)
        self.assertEqual(len(a.history["curve.exceedance"]), 101)
        self.assertEqual(a.history["curve.exceedance"][-1], 0)
        self.assertEqual(sample.root.metrics["fewest_crews_within_tested"], 2)
        p = read("outage")
        p["rows"].reverse()
        swap = r.outages(p).children[1]
        self.assertEqual(swap.metrics["delta.chance_low"], -b.metrics["delta.chance_high"])
        self.assertEqual(swap.metrics["delta.chance_high"], -b.metrics["delta.chance_low"])

    def test_atoms_and_high_degrees(self):
        all_up = single([0])
        self.assertEqual(all_up["shortfall_min"], 0)
        self.assertNotIn("conditional_min", all_up)
        self.assertEqual(single([1], budget=100)["chance_high"], 0)
        self.assertEqual(single([1])["shortfall_min"], 100)
        mixed = single([.25], level=.5)
        self.assertEqual(mixed["quantile_min"], 0)
        self.assertEqual(mixed["shortfall_min"], 50)
        for d in [1, 6, 8, 12, 64, 144]:
            m = single([1-i/d for i in range(d+1)])
            self.assertAlmostEqual(m["quantile_min"], 95, places=8)
            self.assertAlmostEqual(m["shortfall_min"], 97.5, places=8)
            self.assertAlmostEqual(m["conditional_min"], 75, places=8)

    def test_rates(self):
        stable, drift = (study(v)[0] for v in ("stable", "drift"))
        self.assertAlmostEqual(stable.report["gain_nats"], 128.8945811291)
        self.assertAlmostEqual(drift.report["gain_nats"], -160.879186603)
        self.assertEqual(stable.report["changed"], 12)
        self.assertEqual(stable.report["flagged"], 5)
        for one, two in zip(stable.children, drift.children, strict=True):
            for key in ("failure.low_per_hour", "failure.high_per_hour", "repair.estimate_per_hour"):
                self.assertEqual(one.metrics[key], two.metrics[key])
        self.assertAlmostEqual(stable.children[0].metrics["failure.low_per_hour"], .00453833993525044)
        self.assertEqual(r.band(0, 0, 2, .95), (0, None))
        self.assertTrue(r.band(0, 1, 2, .95)[1] > 0)
        for n, h in [(1, 1/3600000), (100000, 10), (5, 16000000)]:
            low, high = r.band(n, h, 48, .99)
            self.assertTrue(0 < low < n/h < high < math.inf)

    def test_impossible_and_missing(self):
        for n, held, base, label in [(10, 0, 1, "unobserved"), (0, 1000, 0, "both impossible"),
                                     (1, 1000, 0, "baseline impossible")]:
            stats, params = r.clock(n, 3600000, int(held > 0), held, base, 2, .95)
            self.assertNotIn("gain_nats", stats)
            self.assertEqual(params["held"], label)
        packet = read("stable")
        packet["test"] = [[0, 0, 0, (packet["duration"]-packet["split"])*n, 0, 0] for n in packet["sizes"]]
        self.assertEqual(r.rates(packet).report["result"], "incomplete")

    def test_structure_and_bounds(self):
        def corrupt(name, path, bad):
            packet = read(name)
            node = packet
            for part in path[:-1]:
                node = node[part]
            node[path[-1]] = bad
            with self.assertRaises(ValueError):
                (r.outages if name == "outage" else r.rates)(packet)
        for key, val in [("uri", "https://x"), ("payload", {}), ("budget", True), ("level", 1),
                         ("states", 0), ("basis", "observed"), ("rows", []), ("allowed", float("nan"))]:
            corrupt("outage", [key], val)
        for key, val in [("priority", 3), ("degree", 2), ("mean", 3), ("error", 2),
                         ("crews", 1), ("crews", False), ("labels", ["some name"])]:
            corrupt("outage", ["rows", 1, key], val)
        for j, k in [(0, 0), (0, 5), (1, 0)]:
            corrupt("outage", ["rows", 0, "coefficients", j, k], 1)
        for path, val in [(["crews"], 0), (["sizes"], [100]*6), (["fit", 0, 3], 1),
                          (["test", 0, 5], 999999), (["baseline", 0, 1], 0),
                          (["baseline", 0, 0], False), (["peak"], 0), (["log"], "abc"),
                          (["coincident"], 1), (["changes"], 100001), (["coverage"], .93)]:
            corrupt("stable", path, val)

    def test_file_limits(self):
        with tempfile.TemporaryDirectory() as home:
            path = Path(home)/"try.json"
            body = json.dumps(read("outage")).encode()
            for invalid in [body.replace(b"false", b"true"), body.replace(b"false", b"0"),
                            b'{"format":"other",'+body[1:], b" "*r.LIMIT+body, b"\xff", b"[]"]:
                path.write_bytes(invalid)
                with self.assertRaises(ValueError):
                    r.load(path)
            path.write_text(json.dumps(read("outage"), sort_keys=True, indent=2))
            self.assertEqual(study("outage")[1], r.load(path)[1])


class Tracker(unittest.TestCase):
    def test_local_record_audit_and_tampering(self):
        address = os.getcwd()
        with tempfile.TemporaryDirectory() as temp, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = r.configure(Path(temp), False)
                self.assertTrue(ml.get_tracking_uri().startswith("sqlite:///"))
                client = ml.MlflowClient()
                tree, key = study("outage")
                exp = "unit repair"
                with self.assertRaises(ValueError):
                    r.push(ml, tree, key, exp, True)
                self.assertIsNone(client.get_experiment_by_name(exp))
                first = r.push(ml, tree, key, exp)
                self.assertFalse(first["replayed"])
                self.assertEqual(r.push(ml, tree, key, exp, True)["study"], first["study"])
                self.assertTrue(r.push(ml, tree, key, exp)["replayed"])
                identity = client.get_experiment_by_name(exp).experiment_id
                jobs = client.search_runs([identity])
                self.assertEqual(len(jobs), 3)
                a, b = [v for v in jobs if "mlflow.parentRunId" in v.data.tags]
                self.assertEqual(len(client.get_metric_history(a.info.run_id, "curve.exceedance")), 101)
                self.assertEqual(client.list_artifacts(a.info.run_id), [])
                client.delete_run(b.info.run_id)
                with self.assertRaises(ValueError):
                    r.push(ml, tree, key, exp)
                client.restore_run(b.info.run_id)
                client.log_metric(a.info.run_id, "curve.exceedance", 1, step=58)
                with self.assertRaises(ValueError):
                    r.push(ml, tree, key, exp, True)
                self.assertEqual(len(client.search_runs([identity])), 3)
                stable, digest = study("stable")
                damaged = deepcopy(stable)
                damaged.children[1].metrics["failure.gain_nats"] = float("nan")
                with self.assertRaises(ValueError):
                    r.push(ml, damaged, digest, exp)
                failed = [j for j in client.search_runs([identity]) if j.info.status == "FAILED"]
                self.assertTrue(any("mlflow.parentRunId" not in j.data.tags for j in failed))
                recovered = r.push(ml, stable, digest, exp)
                self.assertFalse(recovered["replayed"])
                self.assertEqual(recovered["children"], 6)
            finally:
                os.chdir(address)


if __name__ == "__main__":
    unittest.main()
