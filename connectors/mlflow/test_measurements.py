"""Numerical and local tracker checks for nested measurement studies."""
from itertools import permutations
import json
import os
from pathlib import Path
import random
import tempfile
import unittest
from unittest.mock import patch

import import_measurements as m

EXAMPLE = Path(__file__).resolve().parent / "examples" / "measurement-panel.json"
BLIND = EXAMPLE.with_name("measurement-overlap.json")


def read():
    return json.loads(EXAMPLE.read_text())


class Arithmetic(unittest.TestCase):
    def test_exact_counts_order_and_overlap(self):
        study, digest = m.load(EXAMPLE)
        self.assertEqual(len(digest), 64)
        self.assertEqual(study.report["order"], [1, 19, 37, 55])
        self.assertEqual(study.report["exposure"], str(3*(65**4+65**3-1+65**2-1+65-1)))
        self.assertEqual(study.root.params["passing_starts"], str(65**4))
        self.assertEqual(study.report["minimum_cost"], 12)
        self.assertIs(study.report["source_verified"], False)
        self.assertIs(study.report["external_action_authorized"], False)
        self.assertEqual([r.params["after"] for r in study.children], ["274624", "4224", "64", "0"])
        self.assertTrue(all(r.params["without"] == "64" for r in study.children))
        self.assertEqual(study.root.history["prefix.cost"], [0, 3, 6, 9, 12])
        other, _ = m.load(BLIND)
        self.assertEqual(other.report["common_starts"], "15")
        self.assertEqual(other.root.metrics["all.ambiguous_fraction"], 15/65**4)
        self.assertFalse(other.children)
        self.assertNotIn("minimum_cost", other.report)

    def test_malformed_and_inconsistent_proofs(self):
        for path, value in [
            (("organizer",), "do not send this"), (("external_action_authorized",), True),
            (("expected",), "fx_"+"0"*64), (("draft_only",), False),
            (("ledger", "optimum", "cost"), 11), (("ledger", "optimum", "chosen"), [1, 19, 37]),
            (("ledger", "optimum", "chosen"), [1, 1, 37, 55]),
            (("ledger", "optimum", "required"), [[1], [19], [37], [55]]),
            (("ledger", "optimum", "required"), [[1, 19, 37, 55]]),
            (("ledger", "nodes", 0), [1, 0, 0]), (("ledger", "nodes", 0), [0, -1]),
            (("ledger", "prices", 1), False), (("ledger", "prices", 1), 2),
            (("ledger", "root"), 0), (("ledger", "passes"), "1"),
            (("claim",), "indistinguishable"), (("ledger", "nodes", 0), [0, 999]),
            (("target",), 4738381338321616895), (("bytes",), 12.5),
        ]:
            with self.subTest(path=path, value=value):
                data = read()
                obj = data
                for k in path[:-1]:
                    obj = obj[k]
                obj[path[-1]] = value
                with self.assertRaises(ValueError):
                    m.analyze(data)
        packet = read()
        packet["draft_only"] = True
        self.assertEqual(m.analyze(packet)[1], m.load(EXAMPLE)[1])

    def test_duplicate_fields_and_oversize(self):
        with tempfile.TemporaryDirectory() as parent:
            path = Path(parent)/"measurement.json"
            for bad in (b'{"format":"wrong",'+EXAMPLE.read_bytes()[1:], b' '*m.LIMIT + EXAMPLE.read_bytes()):
                path.write_bytes(bad)
                with self.assertRaises(ValueError):
                    m.load(path)

    def test_count_is_never_rounded_to_a_float(self):
        nodes = [[0], [1, 0, 0], [1, 1, 0]]
        # 3^32 distinct starts followed by a Cartesian product with a further 3^8.
        for i in range(2, 7):
            nodes.append([2, i, i])
        nodes.append([2, 7, 5])
        count = m.circuit(nodes, 8, 0)
        self.assertEqual(count(0), 3**40)
        self.assertNotEqual(int(float(count(0))), count(0))
        with self.assertRaises(ValueError):
            m.circuit(nodes+[[2, 8, 8]], 9, 0)

    def test_cheapest_panel_and_best_prefix_can_have_different_order(self):
        prices = [5, 2, 1]
        weights = [2, 3, 7]

        def remaining(selected):
            return sum(w for j, w in enumerate(weights) if not selected & 1 << j)
        self.assertEqual(m.acquisition(prices, [0, 1, 2], remaining, 3),
                         ([2, 1, 0], 32, 87, "exact_order"))
        large = list(range(13))
        self.assertEqual(m.acquisition([1]*13, large, lambda used: 13-used.bit_count(), 25),
                         (large, 91, 91, "declared_only"))

    def test_matches_every_order_on_random_overlapping_measurements(self):
        rng = random.Random(11237)
        for n in (2, 3, 4, 5, 6):
            for _ in range(3):
                prices = [rng.randrange(6) for _ in range(n)]
                masks = [1 << i for i in range(n)]+[rng.randrange(1, 1 << n) for _ in range(10)]

                def count(used):
                    return sum(1 for msk in masks if not msk & used)

                def area(steps):
                    return sum(prices[j]*count(sum(1 << k for k in steps[:i])) for i, j in enumerate(steps))
                best = min((area(v), v) for v in permutations(range(n)))
                actual = m.acquisition(prices, list(range(n)), count, len(masks))
                self.assertEqual((actual[1], tuple(actual[0])), best)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "isolated local MLflow test")
class Tracker(unittest.TestCase):
    def test_round_trip_order_omissions_and_no_artifacts(self):
        previous = os.getcwd()
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = m.configure(Path(root), False)
                study, digest = m.load(EXAMPLE)
                name = "measurement combinations"
                with self.assertRaises(ValueError):
                    m.push(ml, study, digest, name, True)
                sent = m.push(ml, study, digest, name)
                self.assertFalse(sent["replayed"])
                self.assertEqual(sent["children"], 4)
                self.assertTrue(m.push(ml, study, digest, name, True)["verified"])
                self.assertEqual(m.push(ml, study, digest, name)["study"], sent["study"])
                other, key = m.load(BLIND)
                self.assertTrue(m.push(ml, other, key, name)["verified"])
                self.assertTrue(m.push(ml, other, key, name, True)["replayed"])
                client = ml.MlflowClient()
                exp = client.get_experiment_by_name(name).experiment_id
                rows = client.search_runs([exp])
                self.assertEqual(len(rows), 6)
                for row in rows:
                    self.assertEqual(client.list_artifacts(row.info.run_id), [])
                    for private in ("zone1", read()["target"], read()["source"], read()["expected"]):
                        self.assertNotIn(private, str(row.data))
                client.log_metric(sent["study"], "prefix.cost", 5, step=2)
                with self.assertRaises(ValueError):
                    m.push(ml, study, digest, name, True)
                with self.assertRaises(ValueError):
                    m.push(ml, study, digest, name)
                self.assertEqual(len(client.search_runs([exp])), 6)
            finally:
                os.chdir(previous)


if __name__ == "__main__":
    unittest.main()
