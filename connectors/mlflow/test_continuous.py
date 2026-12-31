"""Run with python3 -B -m unittest test_continuous in this folder."""
from copy import deepcopy
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import import_continuous as c

EXAMPLES = Path(__file__).resolve().parent / "examples"


def path(key):
    return EXAMPLES / ("continuous-"+key+".json")


class Ledger(unittest.TestCase):
    def test_reconstructs_all_three_verdicts_without_conflating_horizons(self):
        cases = {"alias": (0, 0, 1, 0), "refined": (0, 1, 0, 0),
                 "rates": (3, 1, 0, 3), "short": (2, 0, 0, 0),
                 "long": (0, 2, 0, 0), "opposite": (1, 0, 0, 1)}
        for name, counts in cases.items():
            s, digest = c.load(path(name))
            self.assertEqual(tuple(s.report[k] for k in ("within", "violations", "unresolved", "all_time")), counts)
            self.assertFalse(s.report["equations_checked"])
            self.assertEqual(len(s.children), sum(counts[:3]))
            self.assertEqual(len(digest), 64)
            self.assertFalse({"path","name","source","workspace"} & s.root.params.keys())
        self.assertEqual(c.load(path("refined"))[0].root.history["resolution"], [4,8,16,32,64,128,256,512,1024])

    def test_rejects_false_hits_invalid_bounds_leaks_and_inconsistent_passes(self):
        data=json.loads(path("rates").read_bytes())
        for column, fake in [(0,"8"),(1,"-9"),(2,"5"),(3,"-999"),(4,"0"),(5,"1e999"),
                             (6,0.0),(7,None),(7,3),(8,0),(8,True),(9,None),(10,"not a reading"),(11,0)]:
            change=deepcopy(data)
            change["outputs"][0][column]=fake
            with self.subTest(column=column, fake=fake), self.assertRaises(ValueError):
                c.analyze(change)
        with self.assertRaises(ValueError):
            c.analyze({**data,"name":"case"})
        for i, bad in enumerate([3,9999,0,30000]):
            revised=deepcopy(data)
            revised["passes"][0][i]=bad
            with self.assertRaises(ValueError):
                c.analyze(revised)
        with TemporaryDirectory() as tmp:
            f=Path(tmp)/"ledger.json"
            for value in [b'{"format":"other",'+path("rates").read_bytes()[1:],b" "*32769]:
                f.write_bytes(value)
                with self.assertRaises(ValueError):
                    c.load(f)


@unittest.skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL")=="1","isolated local MLflow test")
class Local(unittest.TestCase):
    def test_replays_histories_without_creating_extra_runs_or_accepting_a_corrupt_log(self):
        here=os.getcwd()
        with TemporaryDirectory() as root, patch.dict(os.environ,MLFLOW_TRACKING_URI="https://invalid.example"):
            try:
                ml=c.configure(Path(root),False)
                name="time limits"
                for key in ["refined","rates","alias","short","long","opposite"]:
                    study,digest=c.load(path(key))
                    with self.assertRaises(ValueError):
                        c.push(ml,study,digest,name,True)
                    first=c.push(ml,study,digest,name)
                    self.assertFalse(first["replayed"])
                    for audit in [False,True]:
                        result=c.push(ml,study,digest,name,audit)
                        self.assertTrue(result["replayed"])
                        self.assertEqual(first["study"],result["study"])
                client=ml.MlflowClient()
                exp=client.get_experiment_by_name(name).experiment_id
                self.assertEqual(len(client.search_runs([exp])),17)
                client.log_metric(first["study"],"open_windows",0,step=2)
                for audit in [True,False]:
                    with self.assertRaises(ValueError):
                        c.push(ml,study,digest,name,audit)
                self.assertEqual(len(client.search_runs([exp])),17)
            finally:
                os.chdir(here)


if __name__ == "__main__":
    unittest.main()
