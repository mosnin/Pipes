"""Run with python3 -B kernels/origins/test_verify.py."""
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from verify import FORMAT, check


def digest(text):
    return hashlib.sha256(text.encode("ascii")).hexdigest()


class Replay(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.cert = Path(tmp.name, "proof.txt")
        self.trace = Path(tmp.name, "trace.json")
        self.record = {"format": FORMAT, "balance": "fb_" + "1" * 64,
                       "from": {"first": 0, "last": 1, "keys": ["open/store"]},
                       "to": {"first": 0, "last": 1, "keys": ["direct/delivery"]},
                       "supply": 2, "demand": 2, "minimum": 0, "maximum": 2}
        cap = digest("0 2 2\n0 2 2\n2 1 2\n2 1 2\n")
        self.record["ledger"] = "fl_" + digest(FORMAT + "\n3 4 0\n" + cap)
        claim = [FORMAT, self.record["balance"], self.record["ledger"],
                 self.record["from"], self.record["to"], "1020"]
        self.ref = "fo_" + digest(json.dumps(claim, sort_keys=True, separators=(",", ":")))
        self.record["id"] = self.ref
        self.body = (FORMAT + "\n" + self.ref + "\n3 4 0\n300\n0 2 2 1 0 2 2\n0 2 2 0 0 0 0\n"
                     "2 1 2 0 1 0 2\n2 1 2 0 0 2 0\n")
        self.cert.write_bytes(self.body.encode("ascii"))
        self.save()

    def save(self):
        self.trace.write_text(json.dumps(self.record), encoding="utf8")

    def test_two_exits(self):
        self.assertEqual(check(self.cert, self.trace, self.ref)["maximum"], "2")
        self.assertFalse(check(self.cert, self.trace)["pinned"])
        with self.assertRaisesRegex(ValueError, "Unexpected query"):
            check(self.cert, self.trace, "fo_" + "2" * 64)

    def test_browser_shape(self):
        self.record["result"] = {"input": self.record.pop("from"), "output": self.record.pop("to")}
        for field in ("supply", "demand", "minimum", "maximum"):
            self.record["result"][field] = self.record.pop(field)
        self.save()
        self.assertEqual(check(self.cert, self.trace, self.ref)["minimum"], "0")

    def test_redistribution_preserves_both_bounds_but_changes_outlet(self):
        # Both extremal assignments are still feasible and both cuts are tight.
        a, b = "2 1 2 0 1 0 2", "2 1 2 0 0 2 0"
        changed = self.body.replace(a + "\n" + b, b + "\n" + a)
        self.cert.write_bytes(changed.encode("ascii"))
        with self.assertRaisesRegex(ValueError, "masks differ"):
            check(self.cert, self.trace, self.ref)

    def test_changed_inputs_and_values(self):
        for field, value in [("minimum", 1), ("maximum", True), ("ledger", "fl_" + "0" * 64),
                             ("from", {"first": 0, "last": 2, "keys": ["open/store"]})]:
            with self.subTest(field=field):
                old = self.record[field]
                self.record[field] = value
                self.save()
                with self.assertRaises(ValueError):
                    check(self.cert, self.trace, self.ref)
                self.record[field] = old

    def test_bad_matrix(self):
        for change in [self.body + "\n", self.body[:-1], self.body.replace("300\n", "030\n"),
                       self.body.replace("3 4 0", "3 4 -1075"), self.body.replace("2 1 2 0 1 0 2", "2 1 2 0 1 2 2"),
                       self.body.replace("0 2 2 1", "0 2 1 1"), self.body.replace("0 2 2 0", "0 2 0 0")]:
            self.cert.write_bytes(change.encode("ascii"))
            with self.assertRaises(ValueError):
                check(self.cert, self.trace, self.ref)


if __name__ == "__main__":
    unittest.main()
