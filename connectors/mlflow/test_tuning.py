import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import import_tuning as c

ROOT = Path(__file__).parent / "examples"
CRANE = ROOT / "tuning-crane.json"
HELD = ROOT / "tuning-held.json"


class Tuning(unittest.TestCase):
    def test_frozen_cases(self):
        study, digest = c.load(CRANE)
        self.assertEqual(len(digest), 64)
        self.assertEqual(len(study.children), 3)
        self.assertTrue(study.report["held"])
        self.assertTrue(study.report["eligible_draft"])
        self.assertEqual(study.root.metrics["spent"], 66)
        self.assertEqual(study.root.metrics["gradients"], 40)
        self.assertEqual(len(study.root.history["gap"]), 4)
        self.assertEqual(study.children[-1].metrics["half_passed"], 5)
        other, key = c.load(HELD)
        self.assertNotEqual(key, digest)
        self.assertFalse(other.report["eligible_draft"])
        self.assertEqual(other.root.metrics["outside_search_held"], 2)
        self.assertEqual(other.children[-1].metrics["initial_passed"], 4)

    def test_examples(self):
        paths = sorted(ROOT.glob("tuning-*.json"))
        self.assertEqual(len(paths), 5)
        for path in paths:
            study, _ = c.load(path)
            self.assertTrue(study.report["held"])
            self.assertLessEqual(study.root.metrics["spent"], study.root.metrics["limit"])
            self.assertNotIn("payload", str(study))
            self.assertNotIn("gain", str(study))
            self.assertNotIn("ftn_", str(study))

    def test_incomplete_or_protected(self):
        data = json.loads(CRANE.read_text())
        data["cases"][-1][-1] = 1
        data["eligible"] = False
        study, _ = c.analyze(data)
        self.assertEqual(study.root.metrics["held_grids"], 1)
        self.assertEqual(study.root.metrics["incomplete"], 0)
        data["cases"][-1][2:7] = [None] * 5
        study, _ = c.analyze(data)
        self.assertEqual(study.root.metrics["incomplete"], 1)
        self.assertNotIn("half_passed", study.children[-1].metrics)
        data["cases"][-1][-1] = 0
        with self.assertRaises(ValueError):
            c.analyze(data)

    def test_empty_trace_and_no_model(self):
        data = json.loads(CRANE.read_text())
        data.update(rounds=[], original=data["final"], proposals=0, selection=2, eligible=False)
        for row in data["cases"]:
            row[2] = row[3]
            row[4:6] = [0, 0]
        study, _ = c.analyze(data)
        self.assertFalse(study.root.history)
        data = json.loads(CRANE.read_text())
        data["rounds"][0][5:8] = [None] * 3
        data["rounds"][0][9] = None
        study, _ = c.analyze(data)
        self.assertEqual(study.root.history["has_model"], [0, 1, 1, 1])

    def test_reject_bad_accounting_order_text_and_unearned_clearance(self):
        bad = [
            lambda p: p.update(label="unsafe"),
            lambda p: p.update(axes=False),
            lambda p: p.update(selection=p["selection"]+1),
            lambda p: p.update(limit=2),
            lambda p: p.update(reserved=12),
            lambda p: p.update(proposals=99),
            lambda p: p.update(original=float("inf")),
            lambda p: p.update(status="eligible"),
            lambda p: p.update(external_action_authorized=True),
            lambda p: p.update(eligible=1),
            lambda p: p["rounds"][1].__setitem__(0, 0),
            lambda p: p["rounds"][1].__setitem__(4, 0.01),
            lambda p: p["rounds"][0].__setitem__(8, 0),
            lambda p: p["rounds"][0].__setitem__(9, 0),
            lambda p: p["rounds"][0].__setitem__(6, None),
            lambda p: p["rounds"][0].__setitem__(7, 1),
            lambda p: p["rounds"][0].__setitem__(5, 1),
            lambda p: p["cases"].pop(),
            lambda p: p["cases"][0].__setitem__(0, "task"),
            lambda p: p["cases"][1].__setitem__(1, 0),
            lambda p: p["cases"][-1].__setitem__(3, True),
            lambda p: p["cases"][-1].__setitem__(4, -1),
            lambda p: p["cases"][-1].__setitem__(5, 0),
            lambda p: p["cases"][-1].__setitem__(6, float("nan")),
            lambda p: p["cases"][-1].__setitem__(7, 1),
        ]
        for i, change in enumerate(bad):
            with self.subTest(i=i):
                data = json.loads(CRANE.read_text())
                change(data)
                with self.assertRaises(ValueError):
                    c.analyze(data)
        data = json.loads(HELD.read_text())
        data["eligible"] = True
        with self.assertRaises(ValueError):
            c.analyze(data)

    def test_size_and_duplicate_names(self):
        with TemporaryDirectory() as root:
            path = Path(root) / "input.json"
            for data in [CRANE.read_text().replace("{", '{"axes":4,', 1), CRANE.read_text() + " " * c.LIMIT]:
                path.write_text(data)
                with self.assertRaises(ValueError):
                    c.load(path)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "isolated local MLflow test")
class Tracker(unittest.TestCase):
    def test_local_idempotency_and_detection_of_extra_history(self):
        before = os.getcwd()
        with TemporaryDirectory() as root, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = c.configure(Path(root), False)
                name = "tuning test"
                study, key = c.load(CRANE)
                with self.assertRaises(ValueError):
                    c.push(ml, study, key, name, True)
                first = c.push(ml, study, key, name)
                self.assertFalse(first["replayed"])
                self.assertEqual(first["children"], 3)
                for audit in (False, True):
                    retry = c.push(ml, study, key, name, audit)
                    self.assertEqual(retry["study"], first["study"])
                    self.assertTrue(retry["replayed"])
                client = ml.MlflowClient()
                exp = client.get_experiment_by_name(name).experiment_id
                self.assertEqual(len(client.search_runs([exp])), 4)
                for job in client.search_runs([exp]):
                    self.assertEqual(client.list_artifacts(job.info.run_id), [])
                    self.assertLessEqual(set(job.data.params), {"axes", "goals", "design", "held_out", "scenarios", "case", "role"})
                client.log_metric(first["study"], "gap", 0, step=1)
                for audit in (False, True):
                    with self.assertRaises(ValueError):
                        c.push(ml, study, key, name, audit)
                self.assertEqual(len(client.search_runs([exp])), 4)
            finally:
                os.chdir(before)


if __name__ == "__main__":
    unittest.main()
