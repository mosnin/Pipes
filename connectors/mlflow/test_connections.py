import json
import math
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import import_connections as c

ROOT = Path(__file__).parent / "examples"
CASES = ROOT / "connection-cases.json"


class ConnectionTest(unittest.TestCase):
    def test_recovers_the_thermal_feedback_from_each_export(self):
        cases, key = c.load(CASES)
        rack, other = c.load(ROOT / "connection-temperature.json")
        self.assertNotEqual(key, other)
        self.assertEqual(cases.report["combinations"], 4)
        self.assertEqual(cases.root.metrics["simulations"], 8)
        self.assertAlmostEqual(cases.report["change"], -2629.56141, 5)
        self.assertAlmostEqual(cases.report["joint"], -2629.53416, 5)
        self.assertAlmostEqual(rack.report["change"], 1.84111, 5)
        self.assertAlmostEqual(rack.report["joint"], -.87198, 5)
        self.assertAlmostEqual(cases.root.metrics["max_drift"], .00092715, 8)
        self.assertEqual(cases.children[1].metrics["alone"], 0)
        self.assertAlmostEqual(cases.children[0].metrics["last"], cases.report["change"])
        self.assertAlmostEqual(sum(v.metrics["share"] for v in cases.children), cases.report["change"])

    def test_a_six_signal_unanimity_game_counts_the_held_cases(self):
        n, sets = 6, 64
        ledger = {"change": 1, "shares": [1/6] * n, "alone": [0] * n, "pairs": [1/15] * 15,
                  "runs": [[int(i == 63), int(i == 63), 1, 0, 0] for i in range(sets)]}
        payload = json.loads(CASES.read_text())
        payload.update(main=ledger, half=None, held=63, signals=n)
        study, _ = c.analyze(payload)
        self.assertEqual(study.root.metrics["held_sets"], 63)
        self.assertEqual(study.root.metrics["orders"], math.factorial(n))
        self.assertEqual(len(study.children), n)
        self.assertEqual(len(study.root.history["held"]), sets)
        self.assertNotIn("max_drift", study.root.metrics)

    def test_tests_every_three_input_boolean_system(self):
        for truth in range(256):
            values = [(truth >> i) & 1 for i in range(8)]
            effects = c.explain(values, 3)
            self.assertEqual(effects["change"], values[7] - values[0])
            self.assertAlmostEqual(sum(effects["shares"]), effects["change"])
            self.assertAlmostEqual(sum(effects["alone"]) + sum(effects["pairs"]), effects["change"])

    def test_rejects_extra_text_and_inconsistent_claims(self):
        for change in (
                lambda p: p.update(title="private"),
                lambda p: p.update(signals=True),
                lambda p: p.update(measure=64),
                lambda p: p.update(held=1),
                lambda p: p.update(changed_verdicts=1),
                lambda p: p.update(external_action_authorized=True),
                lambda p: p.update(status="run"),
                lambda p: p["main"].update(runs=[]),
                lambda p: p["main"].update(shares=[0, 0]),
                lambda p: p["main"].update(pairs=[1]),
                lambda p: p["half"].update(names=["id"]),
                lambda p: p["half"].update(change=0),
                lambda p: p["half"]["runs"][0].__setitem__(0, float("nan")),
                lambda p: p["half"]["runs"][0].__setitem__(0, 1e110),
                lambda p: p["main"]["runs"][1].__setitem__(1, 999),
                lambda p: p["main"]["runs"][1].__setitem__(1, 0),
                lambda p: p["main"]["runs"][1].__setitem__(3, -1)):
            data = json.loads(CASES.read_text())
            change(data)
            with self.assertRaises(ValueError):
                c.analyze(data)

    def test_file_bounds_and_duplicate_keys(self):
        with TemporaryDirectory() as root:
            path = Path(root) / "attempt.json"
            for text in [" " * 32768 + CASES.read_text(), '{"signals":2,' + CASES.read_text()[1:]]:
                path.write_text(text)
                with self.assertRaises(ValueError):
                    c.load(path)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "isolated local MLflow test")
class Tracker(unittest.TestCase):
    def test_local_idempotency_and_detection_of_extra_history(self):
        before = os.getcwd()
        with TemporaryDirectory() as root, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = c.configure(Path(root), False)
                name = "connection test"
                study, key = c.load(CASES)
                with self.assertRaises(ValueError):
                    c.push(ml, study, key, name, True)
                first = c.push(ml, study, key, name)
                self.assertFalse(first["replayed"])
                self.assertEqual(first["children"], 2)
                for audit in (False, True):
                    retry = c.push(ml, study, key, name, audit)
                    self.assertEqual(retry["study"], first["study"])
                    self.assertTrue(retry["replayed"])
                client = ml.MlflowClient()
                exp = client.get_experiment_by_name(name).experiment_id
                self.assertEqual(len(client.search_runs([exp])), 3)
                for job in client.search_runs([exp]):
                    self.assertEqual(client.list_artifacts(job.info.run_id), [])
                    self.assertLessEqual(set(job.data.params), {"signals", "refined", "measure", "index"})
                client.log_metric(first["study"], "outcomes", 0, step=1)
                for audit in (False, True):
                    with self.assertRaises(ValueError):
                        c.push(ml, study, key, name, audit)
                self.assertEqual(len(client.search_runs([exp])), 3)
            finally:
                os.chdir(before)


if __name__ == "__main__":
    unittest.main()
