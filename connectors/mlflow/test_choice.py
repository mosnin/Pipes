"""Run python3 -B -m unittest test_choice in this folder."""
from copy import deepcopy
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import import_choice as c

EXAMPLES = Path(__file__).resolve().parent / "examples"


def path(key):
    return EXAMPLES / ("choice-"+key+".json")


class Policy(unittest.TestCase):
    def test_recomputes_limits_and_preserves_an_unknown_minimum(self):
        cases = {"sensors": ("ready", 10, 5), "coarse": ("open", None, None),
                 "deadline": ("hold", 35, 5), "service": ("ready", 10, 5),
                 "blind": ("hold", 94, None)}
        for key, record in cases.items():
            study, pin = c.load(path(key))
            self.assertEqual(tuple(study.report[k] for k in ("status", "upper", "minimum_wait")), record)
            self.assertFalse(study.report["choices_checked"])
            self.assertEqual(len(pin), 64)
        s, _ = c.load(path("sensors"))
        self.assertEqual(s.root.history["minimax_upper"], [90, 35, 10])
        self.assertEqual([child.metrics["conditions"] for child in s.children], [2, 2])
        self.assertEqual(s.root.metrics["improvement"], 80)
        self.assertEqual(s.root.metrics["cases_at_worst"], 2)
        self.assertNotIn("name", s.root.params)

    def test_rejects_malformed_or_unaccounted_costs_and_excess_detail(self):
        data = json.loads(path("sensors").read_bytes())
        for key, val in (("extra", "model"), ("wait", False), ("limit", -1), ("checks", 11),
                         ("checks", True), ("open", 18), ("operations", 11), ("fixed", 7),
                         ("frontier", [[0, 90], [3, 35], [2, 10]]), ("frontier", [[0, 90], [3, 90]]),
                         ("frontier", [[0, 90], [3, 10], [5, 35]]), ("lower", 11),
                         ("ledger", []), ("states", 40001), ("conditions", 4097)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                c.analyze({**data, key: val})
        for index, value in enumerate([12,-1,9,0]):
            change = deepcopy(data)
            change["ledger"][1][index] = value
            with self.assertRaises(ValueError):
                c.analyze(change)
        with TemporaryDirectory() as root:
            file = Path(root) / "study.json"
            for raw in [b" "*(c.LIMIT+1), b'{"limit":10,'+path("sensors").read_bytes()[1:]]:
                file.write_bytes(raw)
                with self.assertRaises(ValueError):
                    c.load(file)

    def test_uses_no_world_weight_and_groups_by_read_count(self):
        data=json.loads(path("sensors").read_bytes())
        data.update({"conditions":4096,"checks":0,"operations":64000,
                     "ledger":[[0,5,5,2] for i in range(4096)]})
        study,_=c.analyze(data)
        self.assertEqual(len(study.children),1)
        self.assertEqual(study.children[0].metrics["conditions"],4096)
        self.assertEqual(study.root.metrics["cases_at_worst"],4096)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL")=="1","isolated local MLflow test")
class Local(unittest.TestCase):
    def test_checks_idempotence_and_corrupted_history(self):
        here=os.getcwd()
        with TemporaryDirectory() as home, patch.dict(os.environ,MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml=c.configure(Path(home),False)
                name="Operational choices"
                count=0
                for key in ("coarse", "deadline", "blind", "service", "sensors"):
                    study, pin=c.load(path(key))
                    with self.assertRaises(ValueError):
                        c.push(ml,study,pin,name,True)
                    first=c.push(ml,study,pin,name)
                    self.assertFalse(first["replayed"])
                    count+=len(study.children)+1
                    for audit_only in (False,True):
                        entry=c.push(ml,study,pin,name,audit_only)
                        self.assertEqual(entry["study"],first["study"])
                        self.assertTrue(entry["replayed"] and entry["verified"])
                client=ml.MlflowClient()
                exp=client.get_experiment_by_name(name).experiment_id
                self.assertEqual(len(client.search_runs([exp])),count)
                client.log_metric(first["study"],"minimax_upper",1,step=4)
                for audit_only in (False,True):
                    with self.assertRaises(ValueError):
                        c.push(ml,study,pin,name,audit_only)
                self.assertEqual(len(client.search_runs([exp])),count)
            finally:
                os.chdir(here)


if __name__=="__main__":
    unittest.main()
