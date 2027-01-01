"""Validate schedule telemetry and conditional writes. Tests use synthetic results only.

Run the arithmetic suite without installing an MLflow service. The optional
round trip runs in a disposable SQLite directory and a fresh Python process.
"""
from __future__ import annotations

from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from unittest import TestCase, main, skipUnless

from import_studies import load, observations, validate

ROOT = Path(__file__).resolve().parent


def example(case):
    return ROOT / "examples" / ("schedule-" + case + ".json")


def amend(packet, path, value):
    clone = deepcopy(packet)
    item = clone
    for k in path[:-1]:
        item = item[k]
    item[path[-1]] = value
    return clone


class ScheduleEvidence(TestCase):
    def test_nested_assembly_and_partial_family(self):
        full, totals, _ = load(example("assembly"))
        short, partial, _ = load(example("partial"))
        self.assertEqual([r["outcome"] for r in full], ["held"] + 4 * ["current"])
        self.assertEqual([r["outcome"] for r in short], ["held", "current"] + 3 * ["pending"])
        self.assertEqual([r["readings"] for r in short[:2]], [r["readings"] for r in full[:2]])
        self.assertEqual(totals["path_cases"], 6144)
        self.assertEqual(partial["path_cases"], 3072)
        self.assertEqual(totals["calls"], 5)
        self.assertEqual(partial["started"], 2)
        self.assertEqual(partial["comparisons"], 10)
        self.assertAlmostEqual(partial["latest_margin_pp"], -1.05954)
        self.assertEqual(partial["latest_margin_pp"], totals["latest_margin_pp"])
        self.assertEqual(observations(full)["calls.read"], 5)

    def test_retest_preserves_original_and_new_evidence(self):
        entries, summary, _ = load(example("retest"))
        self.assertEqual(summary["path_cases"], 3072)
        self.assertEqual(summary["assessments"], 2)
        a, b = entries[0]["readings"]
        self.assertEqual(a["policies"][1], b["policies"][0])
        self.assertEqual((a["verdict"], b["verdict"]), ("review", "unchanged"))
        self.assertEqual((a["cells"], b["cells"]), (12, 6))
        self.assertAlmostEqual(summary["latest_margin_pp"], 1.359)
        self.assertEqual(summary["latest_losses"], 0)

    def test_refuse_inconsistent_decisions_counts_coverage_and_steps(self):
        private = "private-desk-label"
        original = json.loads(example("assembly").read_text())
        reading = ["rows", 0, "readings", 0]
        cell = reading + ["rows", 0, 0]
        cases = [
            (["batch"], 0), (["shift"], 20), (["mix"], [100, 0, 0]),
            (["comparisons"], 1), (["comparisons"], 12), (["budget"], 4),
            (["peak"], 3), (["calls"], 4), (["endpoint"], private),
            (["rows", 0, "label"], private), (["rows", 0, "outcome"], "confirmed"),
            (["rows", 0, "steps", 0, 0], 4), (["rows", 0, "steps", 0, 1], False),
            (["rows", 1, "steps", 0, 2], 86400001),
            (reading + ["proposed", 0], 1), (reading + ["proposed", 1], .901),
            (reading + ["current", 2], 100), (reading + ["current", 3], 63),
            (reading + ["proposed", 1], float("nan")), (reading + ["verdict"], "review"),
            (reading + ["original"], 0), (reading + ["target"], .99), (reading + ["policies", 0, 0], 33),
            (reading + ["rows", 0], []), (reading + ["trials"], 95),
            (cell + [0], 1), (cell + [1], 1), (cell + [2], 0), (cell + [8], True),
            (cell + [9], -1), (cell + [13], 1 << 53), (cell + [6], private),
        ]
        for path, value in cases:
            with self.subTest(path=path):
                with self.assertRaises(ValueError):
                    validate(amend(original, path, value))
        copy = json.loads(example("retest").read_text())
        copy["rows"][0]["readings"][1]["policies"] = [[1, 1], [1, 1]]
        with self.assertRaises(ValueError):
            validate(copy)

    def test_charge_a_failed_send_and_keep_an_unstarted_row_out(self):
        raw = json.loads(example("partial").read_text())
        row = raw["rows"][1]
        row.update(outcome="stopped", steps=[[3, 0, 127]], readings=[])
        items, summary = validate(raw)
        self.assertEqual(summary["with_evidence"], 1)
        self.assertEqual(summary["status.pending"], 3)
        self.assertEqual(observations(items)["failed_calls"], 1)
        self.assertEqual(summary["calls"], 2)

    def test_file_limit_duplicate_names_and_replay_identity(self):
        with TemporaryDirectory() as home:
            p = Path(home) / "evidence.json"
            source = example("retest")
            raw = source.read_text()
            for text in [raw.replace('{"format"', '{"format":"extra","format"'), " " * 2000001]:
                p.write_text(text)
                with self.assertRaises(ValueError):
                    load(p)
            p.write_text(json.dumps(json.loads(raw), sort_keys=True, indent=2))
            self.assertEqual(load(source)[2], load(p)[2])

    @skipUnless(os.environ.get("FABRIC1_MLFLOW_LOCAL") == "1", "optional local MLflow readback")
    def test_mirrored_metrics_replay_and_feedback(self):
        with TemporaryDirectory() as home:
            script = ROOT / "test_studies.py"
            subprocess.run([sys.executable, "-B", str(script), "--local", home],
                           cwd=ROOT, check=True, timeout=210)


def local(home):
    from import_studies import CONDITIONS, configure, push

    ml = configure(Path(home).resolve(), False)
    client = ml.MlflowClient()
    count = spans = feedback = 0

    def children(job):
        experiment = client.get_run(job).info.experiment_id
        return client.search_runs([experiment], filter_string=f"tags.`mlflow.parentRunId` = '{job}'")

    for case in ("partial", "assembly", "retest"):
        entries, summary, digest = load(example(case))

        def send(traces):
            res = push(ml, entries, summary, digest, "Fabric1 local schedule checks", traces)
            return res["study"], res["replayed"]

        root, reused = send(True)
        assert not reused and (root, True) == send(True)
        plain, reused = send(False)
        assert not reused and plain != root and (plain, True) == send(False)
        assert all("fabric1.trace" not in row.data.tags for row in children(plain))
        assert len(children(root)) == len(children(plain)) == summary["started"]
        assert summary.items() <= client.get_run(root).data.metrics.items()
        for run in children(root):
            row = entries[int(run.data.metrics["assignment"])-1]
            assert run.data.tags["fabric1.outcome"] == row["outcome"]
            assert run.data.metrics["tool_time_ms"] == sum(s[2] for s in row["steps"])
            trace = ml.get_trace(run.data.tags["fabric1.trace"])
            spans += len(trace.data.spans)
            assert len(trace.data.spans) == 1 + len(row["readings"]) + len(row["steps"])
            assert len(trace.info.assessments) == 1
            supported = row["readings"][-1]["verdict"] in ("unchanged", "review")
            assert trace.info.assessments[0].value == supported
            feedback += 1
            assert len(children(run.info.run_id)) == len(row["readings"])
            for stage in children(run.info.run_id):
                phase = ["source", "confirmation"].index(stage.data.tags["fabric1.phase"])
                reading = row["readings"][phase]
                assert stage.data.tags["fabric1.verdict"] == reading["verdict"]
                labels = ("passed", "deadline", "budget", "failure", "p95_ms", "total_cost_micros")
                columns = ["gains", "losses"] + [s+"."+m for s in ("current", "proposed") for m in labels]
                for j, cond in enumerate(CONDITIONS):
                    for pos, label in enumerate(columns):
                        history = client.get_metric_history(stage.info.run_id, cond+"."+label)
                        expected = [(i+1, cell[j][pos]) for i, cell in enumerate(reading["counts"])]
                        assert sorted((m.step, m.value) for m in history) == expected
                        count += len(history)
    assert (count, spans, feedback) == (672, 27, 8)


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "--local":
        local(sys.argv[2])
    else:
        main()
