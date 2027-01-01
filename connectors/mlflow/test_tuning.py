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
        self.assertEqual(len(paths), 16)
        for path in paths:
            study, _ = c.load(path)
            self.assertTrue(study.report["held"])
            self.assertLessEqual(study.root.metrics["spent"], study.root.metrics["limit"])
            self.assertNotIn("payload", str(study))
            self.assertNotIn("gain", str(study))
            self.assertNotIn("ftn_", str(study))

    def test_challenge_replay_and_pass_cost(self):
        wide, _ = c.load(ROOT / "tuning-wide.json")
        self.assertEqual(wide.root.metrics["screening"], 15)
        self.assertEqual(wide.root.metrics["spent"], 124)
        self.assertEqual(wide.root.metrics["promotions"], 2)
        self.assertTrue(wide.report["eligible_draft"])
        self.assertEqual(len(wide.children), 13)
        a, b, last = wide.children[-3:]
        self.assertEqual([x.metrics["promoted"] for x in (a, b, last)], [7, 3, -1])
        self.assertEqual(b.history["slot"], list(range(7)))
        self.assertEqual(last.history, {})
        limited, _ = c.load(ROOT / "tuning-stopped.json")
        self.assertEqual(limited.root.metrics["held_grids"], 2)
        self.assertFalse(limited.report["eligible_draft"])
        self.assertEqual(limited.children[-1].params["decision"], "limit")

    def test_time_window_and_asymptotic_behavior(self):
        wide, _ = c.load(ROOT / "tuning-wide.json")
        stable, _ = c.load(ROOT / "tuning-decay.json")
        self.assertEqual(wide.root.metrics["nondecaying"], 10)
        self.assertEqual(stable.root.metrics["nondecaying"], 0)
        self.assertTrue(wide.report["eligible_draft"])
        self.assertTrue(stable.report["eligible_draft"])
        for child in stable.children[:10]:
            self.assertEqual(child.metrics["chosen_decaying"], 6)
            self.assertEqual(child.metrics["original_growing"], 2)
        axis, _ = c.load(ROOT / "tuning-axis.json")
        self.assertFalse(axis.report["decay_required"])
        self.assertEqual(axis.children[0].metrics["chosen_axis"], 2)
        recovered, _ = c.load(ROOT / "tuning-recover.json")
        self.assertTrue(recovered.report["eligible_draft"])
        self.assertEqual(recovered.root.metrics["original"], recovered.root.metrics["final"])
        self.assertEqual(recovered.children[0].metrics["chosen_axis"], 0)
        for f in ("persistent", "unsupported"):
            study, _ = c.load(ROOT / ("tuning-" + f + ".json"))
            self.assertFalse(study.report["eligible_draft"])
            self.assertTrue(study.report["decay_hold"])
        self.assertGreater(study.root.metrics["unavailable"], 0)
        self.assertEqual(study.root.metrics["nondecaying"], 0)

    def test_disallow_unearned_decay_claims(self):
        for n, change in enumerate([
            lambda s: s.update(required=1),
            lambda s: s.update(initial_issue=False),
            lambda s: s.update(checked=0),
            lambda s: s.update(blocks=0),
            lambda s: s.update(work=-1),
            lambda s: s.update(terms="1"),
            lambda s: s.update(code="private"),
            lambda s: s["counts"].pop(),
            lambda s: s["counts"][0].pop(),
            lambda s: s["counts"][0].__setitem__(1, None),
            lambda s: s["counts"][-1].__setitem__(1, [0, 1, 5]),
            lambda s: s["counts"][-1].__setitem__(1, [0, 0, 5]),
            lambda s: s["counts"][2][0].__setitem__(0, -1),
            lambda s: s["counts"][2][0].append(5),
        ]):
            packet = json.loads((ROOT / "tuning-decay.json").read_text())
            change(packet["stability"])
            with self.subTest(change=n), self.assertRaises(ValueError):
                c.analyze(packet)
        data = json.loads((ROOT / "tuning-recover.json").read_text())
        data.pop("stability")
        with self.assertRaises(ValueError):
            c.analyze(data)

    def test_reject_conflicting_grid_evidence(self):
        for n, change in enumerate([
            lambda r, p: r.update(selection=65),
            lambda r, p: r.update(design=2),
            lambda r, p: r["refinement"].update(retries=1),
            lambda r, p: r["refinement"].update(grid=7),
            lambda r, p: p[0].__setitem__(7, 3),
            lambda r, p: p[0][8].pop(),
            lambda r, p: p[0][8][1].__setitem__(0, 2),
            lambda r, p: p[0][8][3].__setitem__(2, 0.8),
            lambda r, p: p[1][8][1].__setitem__(2, 0.1),
            lambda r, p: p[1][8][4].__setitem__(0, 7),
            lambda r, p: p[1][8][0].append("private"),
            lambda r, p: p[1].__setitem__(7, 7),
            lambda r, p: p[2].__setitem__(3, 4),
            lambda r, p: p[2].__setitem__(6, "clear"),
            lambda r, p: p[2].__setitem__(5, -0.5),
            lambda r, p: r["cases"][6].__setitem__(0, "reserved"),
        ]):
            packet = json.loads((ROOT / "tuning-wide.json").read_text())
            change(packet, packet["refinement"]["passes"])
            with self.subTest(change=n), self.assertRaises(ValueError):
                c.analyze(packet)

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
    def test_challenge_pass_storage_and_audit(self):
        before = os.getcwd()
        with TemporaryDirectory() as root:
            try:
                ml = c.configure(Path(root), False)
                study, key = c.load(ROOT / "tuning-wide.json")
                name = "grid check"
                first = c.push(ml, study, key, name)
                self.assertEqual(first["children"], 13)
                second = c.push(ml, study, key, name, True)
                self.assertTrue(second["replayed"])
                self.assertEqual(first["study"], second["study"])
                client = ml.MlflowClient()
                record = client.get_run(first["study"])
                self.assertEqual(record.data.tags["fabric1.format"], c.REFINEMENT)
                runs = client.search_runs([record.info.experiment_id])
                child, = [e for e in runs if e.data.params.get("ordinal") == "2"]
                self.assertEqual(len(client.get_metric_history(child.info.run_id, "score")), 7)
                client.log_metric(child.info.run_id, "score", 0.1, step=3)
                with self.assertRaises(ValueError):
                    c.push(ml, study, key, name, True)
            finally:
                os.chdir(before)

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
