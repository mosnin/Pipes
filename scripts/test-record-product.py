"""Regression tests for release evidence. All fixtures stay in a temporary directory."""
import json
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


capture = runpy.run_path(str(Path(__file__).with_name("record-product.py")))["capture_evidence"]
MEMBER = ("guard-monitor", "monitoring", "limited-grant", "agent-grants", "audit-export", "role-grant", "mcp-catalog")
SESSION = "tests/unit/connected-browser.test.ts"
UNIT = "tests/unit/fixture.test.ts"
MERGE = "tests/e2e/merge-access.spec.ts"
REGION = "tests/e2e/region.spec.ts"


def browser_lines(rows, signed=False):
    """A small list-reporter fixture with stable file, location and title fields."""
    lines = []
    for i, (symbol, path, name) in enumerate(rows, 1):
        elapsed = "" if symbol == "-" else " (1s)"
        lines.append(f"  {symbol}  {i} {path}:3:5 › {name}{elapsed}")
    for symbol, label in [("✘", "failed"), ("-", "skipped"), ("✓", "passed (2.1s)")]:
        n = sum(s == symbol for s, _, _ in rows)
        if n:
            lines.append(f"  {n} {label}")
    if signed:
        lines.append("vitest-exit=0")
    return "\n".join(lines) + "\n"


class ReleaseEvidence(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.tracked = {UNIT, SESSION, REGION, MERGE, "tests/e2e/editor.spec.ts"}
        for path in (UNIT, SESSION):
            local = self.root / path
            local.parent.mkdir(parents=True, exist_ok=True)
            local.write_bytes(b"fixture")
        self.members = [("✓", f"tests/e2e/{name}.spec.ts", name) for name in MEMBER]
        self.members.append(("✓", MERGE, "parents"))
        self.operator = [("✓", "tests/e2e/installation-review.spec.ts", "operator")]
        self.tracked.update(path for _, path, _ in self.members + self.operator)
        self.main = self.report("main", {UNIT: ["passed", "failed"], SESSION: ["skipped"]})
        self.repeat = self.report("repeat", {UNIT: ["passed", "passed"]})
        self.signed = self.report("signed", {SESSION: ["passed"]})
        self.member_log = self.log("member", self.members, True)
        self.operator_log = self.log("operator", self.operator, True)
        self.dev = self.log("development", [("✓", "tests/e2e/editor.spec.ts", "editor")])
        self.cases = [("✓", REGION, "large"), ("✓", REGION, "small")]
        self.built = self.log("built", self.cases)
        self.live = self.log("live", list(reversed(self.cases)))
        self.stage = self.root / "staged"
        self.stage.mkdir()
        self.log("staged/a.log", [("✘", REGION, "large"), ("-", MERGE, "parents"), self.cases[1]])
        self.browser_repeat = self.log("staged/a.log.recheck", self.cases)
        self.probe = self.root / "public.json"
        checks = ["issuer", "identity", "registration", "auth", "events", "tools", "objects"]
        rows = [{"key": key, "status": "matched" if i < 2 else "different"} for i, key in enumerate(checks)]
        self.probe.write_text(json.dumps({"target": "public", "ok": False, "rows": rows}))

    def report(self, name, groups):
        suites, statuses = [], []
        for path, results in groups.items():
            statuses.extend(results)
            cases = [{"status": state, "fullName": f"example {i}"} for i, state in enumerate(results)]
            suites.append({"name": str(self.root / path), "assertionResults": cases,
                           "status": "failed" if "failed" in results else "passed"})
        failed = statuses.count("failed")
        file = self.root / (name + ".json")
        file.write_text(json.dumps({
            "success": not failed, "testResults": suites, "numTotalTests": len(statuses),
            "numFailedTests": failed, "numFailedTestSuites": sum(s["status"] == "failed" for s in suites),
            "numTodoTests": 0, "numPassedTests": statuses.count("passed"), "numPendingTests": statuses.count("skipped"),
        }))
        return file

    def log(self, name, cases, signed=False):
        path = self.root / name
        path.write_text(browser_lines(cases, signed))
        return path

    def read(self):
        with patch.dict(capture.__globals__, TRACKED=self.tracked, at=lambda *_: b"fixture"):
            return capture(self.main, self.signed, self.member_log, self.signed, self.operator_log, self.dev,
                           self.built, self.stage, self.live, self.probe, self.repeat)

    def test_preserves_initial_failures_and_counts_each_case_once(self):
        data = self.read()
        self.assertEqual(data["connected"]["passed"], 3)
        self.assertEqual(data["connected"]["initialFailures"], {UNIT: 1})
        self.assertEqual(data["connected"]["recheckedInFull"], {UNIT: 2})
        self.assertEqual(data["browsers"]["files"], {REGION: 2})
        self.assertEqual(data["browsers"]["rechecks"]["staged"][REGION],
                         {"initialFailures": 1, "recheckedInFull": 2})
        self.assertEqual(data["signed"]["files"][MERGE], 1)
        self.assertNotIn(MERGE, data["development"]["files"])
        self.assertNotIn(str(self.root), json.dumps(data))

    def test_rejects_partial_or_mismatched_browser_repeats(self):
        for rows in [self.cases[:1], self.cases * 2, [self.cases[0], ("✓", REGION, "renamed")],
                     [self.cases[0], ("✓", MERGE, "parents")], [self.cases[0], ("✘", REGION, "small")]]:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                self.browser_repeat.write_text(browser_lines(rows))
                self.read()
        self.browser_repeat.unlink()
        with self.assertRaises(ValueError):
            self.read()

    def test_requires_the_exact_disposable_case(self):
        self.member_log.write_text(browser_lines(self.members[:-1] + [("✓", MERGE, "different")], True))
        with self.assertRaises(ValueError):
            self.read()

    def test_rejects_partial_unit_repeat_and_changed_sources(self):
        self.report("repeat", {UNIT: ["passed"]})
        with self.assertRaises(ValueError):
            self.read()
        self.report("repeat", {UNIT: ["passed", "passed"]})
        (self.root / UNIT).write_bytes(b"changed")
        with self.assertRaises(ValueError):
            self.read()

    def test_rejects_unexpected_repeats_and_mismatched_targets(self):
        self.log("staged/orphan.log.recheck", self.cases)
        with self.assertRaises(ValueError):
            self.read()
        (self.stage / "orphan.log.recheck").unlink()
        self.live.write_text(browser_lines(self.cases[:1]))
        with self.assertRaises(ValueError):
            self.read()

    def test_rejects_duplicate_shards_and_missing_session_exit(self):
        self.log("staged/duplicate.log", self.cases)
        with self.assertRaises(ValueError):
            self.read()
        (self.stage / "duplicate.log").unlink()
        self.member_log.write_text(browser_lines(self.members))
        with self.assertRaises(ValueError):
            self.read()


if __name__ == "__main__":
    unittest.main()
