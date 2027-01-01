"""Independent causality checks and an opt-in local tracking round trip."""
from copy import deepcopy
from itertools import product
import json
from math import inf
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import import_reporting as r

EXAMPLES = Path(__file__).resolve().parent / "examples"
EARLY = EXAMPLES / "reporting-early.json"
LATE = EXAMPLES / "reporting-late.json"
ROBUST = EXAMPLES / "reporting-robust.json"


class Reports(unittest.TestCase):
    def test_computes_all_384_cases_and_checks_the_certificate(self):
        early, first = r.load(EARLY)
        late, blocked = r.load(LATE)
        robust, slower = r.load(ROBUST)
        self.assertEqual(len({first, blocked, slower}), 3)
        self.assertEqual(early.report, dict(orders=64, histories=4, reason=0, covered=True, cost=34,
                                            comparisons=384, frontier=4, held=True))
        self.assertEqual(early.root.history, {"delay.covered": [1, 1, 1, 1, 0, 0],
                                             "delay.cost": [34, 34, 34, 34]})
        self.assertEqual([child.params["control"] for child in early.children], [57, 31, 63])
        self.assertIsNone(late.report["cost"])
        self.assertEqual(late.report["reason"], 3)
        self.assertNotIn("cost", late.root.metrics)
        self.assertEqual(robust.root.history["delay.cost"], [28, 28, 28, 30, 30, 30])
        self.assertEqual(robust.root.metrics["cost"], 30)
        self.assertEqual(robust.root.metrics["foresight_gap"], 2)
        self.assertEqual(robust.root.metrics["spend_margin"], 3)
        self.assertEqual(early.root.metrics["recommended_through"], 2)

    def test_rejects_a_cheap_response_with_hidden_lookahead(self):
        raw = json.loads(ROBUST.read_text())
        # These choices still cover exactly the four outside histories.
        # Every chosen order passes the model and costs at most 30, but
        # one response now depends on a report that never arrives.
        ledger = raw["ledger"]
        ledger["selected"][0] = 0
        game = r.Game(ledger)
        self.assertEqual(max(game.confirmed[i] for i in game.choices), ledger["cost"])
        self.assertEqual([game.outside(i, game.owned) for i in game.choices], game.worlds(game.owned))
        with self.assertRaises(ValueError):
            r.analyze(raw)

    def test_enumerates_every_two_turn_table_with_direct_policy_pairs(self):
        data = json.loads(EARLY.read_text())["ledger"]
        data.update(slots=2, selected=[], control=2, fixed=[], delay=0)
        for outcomes in product(range(3), repeat=4):
            data["outcomes"] = list(outcomes)
            game = r.Game(data)
            for prices in (game.confirmed, game.hopeful):
                # The dispatcher chooses the second turn after the first
                # stream reports, or before it reports in the slow case.
                early = min(max(prices[2*a], prices[1+2*b]) for a, b in product(range(2), repeat=2))
                late = min(max(prices[2*a], prices[1+2*a]) for a in range(2))
                self.assertEqual(game.value(2, 0, prices), early)
                self.assertEqual(game.value(2, 1, prices), late)
                self.assertEqual(game.value(0, 0, prices), max(prices))
                self.assertEqual(game.value(3, 1, prices), min(prices))
                self.assertEqual(game.value(1, 0, prices),
                                 min(max(prices[a], prices[2+a]) for a in range(2)))

    def test_accounts_for_the_prefix_and_unknowns_without_granting_credit(self):
        raw = json.loads(EARLY.read_text())
        raw["ledger"].update(slots=3, fixed=[1], selected=[], outcomes=[2, 0, 0, 0], control=3,
                             delay=12, loads=[1, 2], extraLoad=3, capacity=7)
        g = r.Game(raw["ledger"])
        self.assertEqual((g.prices[0], g.changes[0], g.loads[0]), (13, 1, 7))
        self.assertEqual(g.value(3, 1, g.hopeful), 13)
        self.assertEqual(g.value(3, 1, g.confirmed), inf)
        self.assertEqual(g.diagnose(inf), (1, inf))
        raw["ledger"].update(outcomes=[1, 0, 0, 0], capacity=6)
        g = r.Game(raw["ledger"])
        self.assertEqual(g.value(3, 1, g.confirmed), inf)
        self.assertEqual(g.diagnose(inf), (2, inf))

    def test_refuses_changed_optima_leaks_ambiguous_input_and_oversized_packets(self):
        raw = json.loads(EARLY.read_text())
        for field, wrong in (("delay", 4), ("switches", 4), ("control", 61), ("reserved", 4),
                             ("outcomes", [2]*64), ("frontier", []), ("recommendation", [53, 28, 0]),
                             ("delays", [34]*6), ("reason", False), ("cost", 34.0), ("perfect", 32),
                             ("optimistic", 28), ("selected", [0, 21, 34]), ("prices", [3, 1_000_001]),
                             ("extraLoad", 1), ("loads", [1, 1]), ("designs", [0, 0]), ("slots", 12),
                             ("model", "private"), ("paired", True)):
            with self.subTest(field=field), self.assertRaises(ValueError):
                candidate = deepcopy(raw)
                candidate["ledger"][field] = wrong
                r.analyze(candidate)
        for edit in ({"status": "approved"}, {"externalActionAuthorized": True}, {"format": "unknown"},
                     {"uri": "https://invalid.example"}):
            with self.assertRaises(ValueError):
                r.analyze({**raw, **edit})
        with TemporaryDirectory() as folder:
            path = Path(folder) / "bad.json"
            for text in [EARLY.read_text().replace('"cost": 34', '"cost": 34, "cost": 34'),
                         EARLY.read_text() + " " * 32768]:
                path.write_text(text)
                with self.assertRaises(ValueError):
                    r.load(path)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "isolated local MLflow test")
class Tracker(unittest.TestCase):
    def test_audits_the_history_and_refuses_new_values(self):
        previous = os.getcwd()
        with TemporaryDirectory() as root, patch.dict(os.environ, MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml = r.configure(Path(root), False)
                name = "dispatch comparison"
                study, key = r.load(EARLY)
                with self.assertRaises(ValueError):
                    r.push(ml, study, key, name, True)
                run = r.push(ml, study, key, name)
                self.assertEqual(run["children"], 3)
                self.assertFalse(run["replayed"])
                retry = r.push(ml, study, key, name)
                self.assertEqual(retry["study"], run["study"])
                self.assertTrue(retry["replayed"])
                self.assertTrue(r.push(ml, study, key, name, True)["verified"])
                client = ml.MlflowClient()
                exp = client.get_experiment_by_name(name).experiment_id
                self.assertEqual(len(client.search_runs([exp])), 4)
                for record in client.search_runs([exp]):
                    self.assertEqual(client.list_artifacts(record.info.run_id), [])
                    self.assertFalse({"outcomes", "selected", "fixed", "streams_by_name"} & record.data.params.keys())
                client.log_metric(run["study"], "delay.cost", 777, step=1)
                with self.assertRaises(ValueError):
                    r.push(ml, study, key, name, True)
                with self.assertRaises(ValueError):
                    r.push(ml, study, key, name)
                self.assertEqual(len(client.search_runs([exp])), 4)
            finally:
                os.chdir(previous)


if __name__ == "__main__":
    unittest.main()
