"""Tests for aggregate-only registration studies and local MLflow round trips."""
from copy import deepcopy
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import import_agreement as a

EXAMPLE = Path(__file__).resolve().parent / "examples" / "agreement.json"


def read():
    return json.loads(EXAMPLE.read_text())


class Arithmetic(unittest.TestCase):
    def test_sample(self):
        study, key = a.load(EXAMPLE)
        self.assertEqual(study.report["reason"], "regression")
        self.assertEqual(study.report["projects"], 96)
        self.assertEqual(study.root.params["repetitions"], 2)
        self.assertEqual(study.report["families"], 13)
        self.assertEqual(len(key), 64)
        self.assertEqual(len(study.children), 2)
        self.assertEqual(study.children[1].metrics["candidate.reliable"], 5)
        self.assertEqual(study.children[1].metrics["baseline.reliable"], 8)
        self.assertLess(study.root.metrics["families.change"], 0)
        self.assertGreater(study.root.metrics["cases.change"], 0)
        self.assertGreater(study.root.metrics["sensitivity.se"], 2*study.root.metrics["sensitivity.naiveSe"])

    def test_arithmetic(self):
        for path, value in [
            ("all.cases.change", 0), ("all.families.p", 0), ("reference", "validated"),
            ("all.candidate.reliable", 12), ("all.baseline.categories.balanced", True),
            ("all.candidate.categories.kappa", float("nan")), ("all.candidate.categories.classes", 0),
            ("development.cases.neither", 1), ("development.candidate.unstable", 2),
            ("all.candidate.interval.level", .99), ("holdout.candidate.interval.lower", .8),
            ("minimum", 101), ("all.sensitivity.naiveSe", .1), ("all.sensitivity.low", .9),
            ("holdout.sensitivity.se", 0), ("development.candidate.accuracy", 1),
            ("all.baseline.correct", 0), ("all.candidate.costMicros", 0),
            ("all.candidate.p95Ms", -1), ("all.costChangeMicros", 1),
            ("all.candidate.observations", 49), ("all.candidate.failures", 1),
            ("all", None), ("holdout", None), ("review", 0), ("reason", "ready"),
            ("all.candidate.meanFamilyAccuracy", float("inf")), ("all.candidate.interval.level", True),
            ("all.candidate.categories.kappa", None), ("development.candidate.categories.outside", 1)
        ]:
            with self.subTest(path=path):
                data = read()
                *parts, key = path.split(".")
                obj = data
                for k in parts:
                    obj = obj[k]
                obj[key] = value
                with self.assertRaises(ValueError):
                    a.validate(data)

    def test_private_material(self):
        for name in ("expected", "family", "labelId", "source", "trace", "url", "id", "artifact"):
            d = read()
            d["all"]["candidate"][name] = "private"
            with self.assertRaises(ValueError):
                a.validate(d)
        data = read()
        data.update(reason="ready", review=True)
        with self.assertRaises(ValueError):
            a.validate(data)

    def test_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            packet = Path(tmp)/"file.json"
            for raw in (b"{}\n", b" "*a.LIMIT + b"x", b"\xff", b'{"method":"duplicate",'+EXAMPLE.read_bytes()[1:]):
                packet.write_bytes(raw)
                with self.assertRaises(ValueError):
                    a.load(packet)
            packet.write_text(json.dumps(read(), sort_keys=True))
            self.assertEqual(a.load(packet)[1], a.load(EXAMPLE)[1])

    def test_split_vocabulary(self):
        # The split's only reference class is A. A valid response B can
        # belong to the complete vocabulary and be wrong here.
        x = {"classes": 1, "balanced": .5, "kappa": 0, "outside": 0}
        a.categories(x, 4, 2, 0, 2)
        a.categories(dict(x, kappa=None, balanced=1), 4, 4, 0, 2)
        with self.assertRaises(ValueError):
            a.categories(dict(x, kappa=None), 4, 2, 0, 2)

    def test_overlap_and_empty_split(self):
        data = read()
        data["reason"] = "overlap"
        self.assertEqual(a.validate(data), 2)
        data.update(development=None, holdout=deepcopy(data["all"]), reason="no_split")
        self.assertEqual(a.validate(data), 2)
        data["holdout"]["candidate"]["categories"]["balanced"] = .5
        with self.assertRaises(ValueError):
            a.validate(data)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "isolated local MLflow test")
class Tracker(unittest.TestCase):
    def test_repeat_and_audit(self):
        previous = os.getcwd()
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = a.configure(Path(root), False)
                self.assertTrue(ml.get_tracking_uri().startswith("sqlite:///"))
                study, digest = a.load(EXAMPLE)
                name = "unit agreement"
                client = ml.MlflowClient()
                with self.assertRaises(ValueError):
                    a.push(ml, study, digest, name, True)
                first = a.push(ml, study, digest, name)
                self.assertFalse(first["replayed"])
                self.assertEqual(a.push(ml, study, digest, name)["study"], first["study"])
                self.assertTrue(a.push(ml, study, digest, name, True)["verified"])
                exp = client.get_experiment_by_name(name).experiment_id
                rows = client.search_runs([exp])
                self.assertEqual(len(rows), 3)
                self.assertEqual({r.data.params["split"] for r in rows}, set(a.FOLDS))
                for r in rows:
                    self.assertEqual(client.list_artifacts(r.info.run_id), [])
                    self.assertEqual(r.data.tags["fabric1.format"], a.FORMAT)
                child = next(r for r in rows if r.data.params["split"] == "holdout")
                client.log_metric(child.info.run_id, "candidate.reliable", 6, step=1)
                with self.assertRaises(ValueError):
                    a.push(ml, study, digest, name, True)
                with self.assertRaises(ValueError):
                    a.push(ml, study, digest, name)
                self.assertEqual(len(client.search_runs([exp])), 3)
            finally:
                os.chdir(previous)


if __name__ == "__main__":
    unittest.main()
