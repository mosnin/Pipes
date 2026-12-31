import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import import_sensitivity as c

ROOT = Path(__file__).parent / "examples"
DRIVE = ROOT / "sensitivity-drive.json"
TANKS = ROOT / "sensitivity-header.json"
POOL = ROOT / "sensitivity-pool.json"


class Sensitivity(unittest.TestCase):
    def test_gains_and_losses(self):
        study, digest = c.load(DRIVE)
        self.assertEqual(len(digest), 64)
        self.assertEqual(len(study.children), 4)
        self.assertEqual(study.report["held_cases"], 8)
        self.assertEqual(study.report["observed"], 8)
        self.assertEqual(study.root.params["probe"], "matched")
        self.assertEqual(study.root.history["lost"][:2], [1, 1])
        self.assertEqual(study.root.history["restored"][:2], [1, 1])
        self.assertEqual(study.root.metrics["agreement"], 1)
        self.assertGreater(study.root.metrics["error"], 1.0)
        self.assertLess(study.root.metrics["slope_drift"], -3)
        self.assertEqual(study.root.metrics["complete"], 0)
        self.assertTrue(study.report["held"])

    def test_tied_peak_and_initial_offset(self):
        study, _ = c.load(TANKS)
        self.assertEqual(study.root.metrics["ties"], 320)
        self.assertEqual(study.root.metrics["fine_ties"], 640)
        self.assertEqual(study.root.metrics["windows"], 0)
        self.assertEqual(study.root.metrics["left_0"], 0)
        self.assertGreater(study.root.metrics["right_0"], .5)
        self.assertEqual(study.root.metrics["agreement"], 0)
        self.assertEqual(study.root.metrics["complete"], 1)
        self.assertTrue(study.report["held"])

    def test_exact_linear_effect(self):
        study, _ = c.load(POOL)
        self.assertEqual(study.root.metrics["slope"], 7200)
        self.assertEqual(study.root.metrics["windows"], 32)
        self.assertAlmostEqual(sum(study.root.history["net"]), 7200)
        self.assertAlmostEqual(study.root.metrics["error"], 0)
        self.assertEqual(study.children[0].metrics["failed_grids"], 0)

    def test_no_change_and_incomplete_grid(self):
        data = json.loads(POOL.read_text())
        data.update(trial=None, half=None, probes=[], whole=True, probe_status="discrete")
        study, _ = c.analyze(data)
        self.assertEqual(len(study.children), 0)
        self.assertNotIn("error", study.root.metrics)
        data = json.loads(POOL.read_text())
        data["trial"]["cases"].pop()
        data["trial"]["complete"] = False
        study, _ = c.analyze(data)
        self.assertEqual(len(study.children), 0)
        self.assertIn("error", study.root.metrics)
        self.assertNotIn("error_half", study.root.metrics)

    def test_rejects_text_and_inconsistent_claims(self):
        for change in (
                lambda p: p.update(credential="private"),
                lambda p: p.update(copies=True),
                lambda p: p.update(probe_status="flat"),
                lambda p: p.update(dt=-1),
                lambda p: p.update(external_action_authorized=True),
                lambda p: p.update(status="run"),
                lambda p: p["half"].update(formula="private"),
                lambda p: p["half"].update(value=float("inf")),
                lambda p: p["initial"].__setitem__(0, -1),
                lambda p: p["bins"][0].__setitem__(1, 999),
                lambda p: p["bins"][0].__setitem__(2, 1e110),
                lambda p: p["bins"][0].__setitem__(3, float("nan")),
                lambda p: p["bins"].pop(),
                lambda p: p["probes"][1].__setitem__(0, .1),
                lambda p: p["probes"][0].__setitem__(1, 17),
                lambda p: p["probes"][1].__setitem__(3, 1),
                lambda p: p["trial"].update(complete=True),
                lambda p: p["trial"].update(estimate=0),
                lambda p: p["trial"].update(planned=7),
                lambda p: p["trial"]["cases"][0].__setitem__(0, 0),
                lambda p: p["trial"]["cases"][0].__setitem__(3, 99),
                lambda p: p["trial"]["cases"][0].__setitem__(5, 2),
                lambda p: p["trial"]["cases"][0].__setitem__(7, 0)):
            data = json.loads(DRIVE.read_text())
            change(data)
            with self.assertRaises(ValueError):
                c.analyze(data)

    def test_bounds_and_duplicate_keys(self):
        with TemporaryDirectory() as root:
            file = Path(root) / "attempt.json"
            for text in (" " * 32768 + DRIVE.read_text(), '{"copies":1,' + DRIVE.read_text()[1:]):
                file.write_text(text)
                with self.assertRaises(ValueError):
                    c.load(file)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "isolated local MLflow test")
class Tracker(unittest.TestCase):
    def test_local_idempotency_and_detection_of_extra_history(self):
        before = os.getcwd()
        with TemporaryDirectory() as root, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = c.configure(Path(root), False)
                name = "sensitivity test"
                study, key = c.load(DRIVE)
                with self.assertRaises(ValueError):
                    c.push(ml, study, key, name, True)
                first = c.push(ml, study, key, name)
                self.assertFalse(first["replayed"])
                self.assertEqual(first["children"], 4)
                for audit in (False, True):
                    retry = c.push(ml, study, key, name, audit)
                    self.assertEqual(retry["study"], first["study"])
                    self.assertTrue(retry["replayed"])
                client = ml.MlflowClient()
                exp = client.get_experiment_by_name(name).experiment_id
                self.assertEqual(len(client.search_runs([exp])), 5)
                for job in client.search_runs([exp]):
                    self.assertEqual(client.list_artifacts(job.info.run_id), [])
                    self.assertLessEqual(set(job.data.params), {"copies", "whole", "probe", "case"})
                client.log_metric(first["study"], "positive", 0, step=1)
                for audit in (False, True):
                    with self.assertRaises(ValueError):
                        c.push(ml, study, key, name, audit)
                self.assertEqual(len(client.search_runs([exp])), 5)
            finally:
                os.chdir(before)


if __name__ == "__main__":
    unittest.main()
