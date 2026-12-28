"""Offline replay contract. No MLflow account, SDK or tracker is needed."""

import copy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main

from import_evidence import load, channel_metrics, measurement_fit, timing_metrics, lost_conditions, intervention_metrics


def example():
    model = dict(revision="fs_" + "0"*64, parameters=[], response=None, scopes=[[-1, 2, 0, 0, 0]])
    other = dict(model, revision="fs_" + "1"*64, parameters=[[1, 6]])
    case = dict(model=0, phase="design", condition=0, ok=True, error=False,
                negativeStocks=0, samples=3, values=[4], breaches=[], incomplete=0, capacity=[],
                events=dict(steps=[[0, 1, 0], [1, 0, 2]], misses=[], violations=0))
    cells = [case, dict(case, model=1, values=[5])]
    cells.extend([dict(c, phase="validation", condition=1) for c in cells])
    cells.extend([dict(c, phase="finer", samples=5) for c in cells if c["model"] == 1])
    return json.loads(json.dumps(dict(
        format="fabric1.evidence.v2", source="simulation", method="rk4", dt=1, seed=0, kernel=None,
        selected=1, confirmed=True, largestDrift=0, models=[model, other], conditions=[[], [[0, 5]]],
        protocol=dict(scenario=0, start=0, stop=2, expected=[1, 0],
                      verification=dict(ok=True, complete=True, states=2, rules=1, passed=1, deadlocks=0,
                                        sameSequence=True, maxShift=0, tolerance=0.5)),
        checks=[dict(scope=0, reading=0, min=0, max=None, start=0, stop=2)], cases=cells
    )))


class Contract(TestCase):
    def test_schedule_product_and_controller_coverage(self):
        packet = example()
        source = packet.pop("protocol")
        one = packet["cases"][0]
        one["events"] = dict(steps=[[0, 1, 0], [1, 0, 1]], misses=[], violations=0)
        other = dict(one, values=[5], events=dict(steps=[[0, 1, 0], [1, 0, 1]], misses=[], violations=0))
        check = dict(verified=True, complete=True, states=2, passed=1, rules=1, deadlocks=0)
        packet["models"][1]["parameters"] = []
        packet.update(format="fabric1.evidence.v8", conditions=[[], []], cases=[], schedules=dict(
            start=source["start"], stop=2, slots=1, period=1, prefix=[], spacing=2,
            finer=True, driftLimit=.01, eventLimit=.01, lead=[], actions=3, orders=2,
            streams=[dict(width=2, batches=[[[x, 1, 0], [1, 0, 1]]]) for x in [0, 2]],
            overlap=[], gains=[1], regressions=[], uncertain=[],
            designs=[dict(check, passes=1, misses=1), dict(check, passes=2, misses=0)]))
        for model, raw in enumerate((one, other)):
            for index in range(2):
                row = dict(raw, model=model, phase="validation", condition=index)
                if not model and index:
                    row.update(ok=False, events=dict(steps=[[0, 0, 0], [1, 0, 1]], misses=[0], violations=0))
                packet["cases"].extend([row, dict(row, samples=5, phase="finer")])
        self.assertTrue(self.ingest(packet).confirmed)
        for key, value in (("prefix", [1]), ("slots", 2), ("spacing", 1), ("orders", 1),
                           ("gains", []), ("uncertain", [0]), ("regressions", [1]), ("actions", 2),
                           ("overlap", [1]), ("finer", False)):
            forged = copy.deepcopy(packet)
            forged["schedules"][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                self.ingest(forged)
        for patch in (
            lambda p: p["cases"].pop(),
            lambda p: p["schedules"]["designs"][0].update(passes=2),
            lambda p: p["schedules"]["streams"][0].update(batches=[[[2, 1, 0], [1, 0, 1]]]),
            lambda p: p["cases"][0]["events"].update(steps=[[0, 1, 0], [1, 0, 2]]),
            lambda p: p["cases"][0]["events"].update(steps=[[0, 1, 0], [0, 1, 0], [1, 0, 1]]),
            lambda p: p["schedules"]["designs"][1].update(verified=False, complete=False),
            lambda p: p["cases"][1].update(condition=1),
        ):
            forged = copy.deepcopy(packet)
            patch(forged)
            with self.assertRaises(ValueError):
                self.ingest(forged)

    @staticmethod
    def ingest(packet):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "evidence.json"
            path.write_text(json.dumps(packet))
            return load(path)[0]

    @staticmethod
    def paired():
        p = example()
        p.update(format="fabric1.evidence.v3", paired=dict(
            driftLimit=.01, eventLimit=.5, baseline=[[1, 4]], objective=[0, -1], regressions=[], uncertain=[]))
        p["cases"].extend([dict(copy.deepcopy(c), phase="finer", samples=5) for c in p["cases"] if c["model"] == 0])
        return p

    def timed(self):
        p = self.paired()
        p.update(format="fabric1.evidence.v7", timing=dict(base=p["format"], rules=[[0, 6, 1], [0, 3, 0]]))
        for case in p["cases"]:
            case["timing"] = [["pass", 2, 2, 0, 0, .3, 0, [2]], ["pass", 0, 0, 0, 1, 1, 0, []]]
        return p

    def test_timing_requires_valid_coverage_clock_and_model(self):
        d = self.ingest(self.timed())
        self.assertEqual(timing_metrics(d.cases[0])["timing0.critical_tick"], 2)
        self.assertEqual(timing_metrics(d.cases[0])["timing_passed"], 2)
        for change in [
            lambda p: p.update(format="fabric1.evidence.v3"),
            lambda p: p["timing"].update(base="fabric1.evidence.v7"),
            lambda p: p["timing"].update(base="fabric1.evidence.v2"),
            lambda p: p["timing"]["rules"][0].__setitem__(0, 1),
            lambda p: p["timing"]["rules"][0].__setitem__(2, 2),
            lambda p: p["cases"][0].pop("timing"),
            lambda p: p["cases"][0]["timing"][0].__setitem__(0, "open"),
            lambda p: p["cases"][0]["timing"][0].__setitem__(1, 3),
            lambda p: p["cases"][0]["timing"][0].__setitem__(2, 4),
            lambda p: p["cases"][0]["timing"][0].__setitem__(3, 3),
            lambda p: p["cases"][0]["timing"][0].__setitem__(4, "-0"),
            lambda p: p["cases"][0]["timing"][0].__setitem__(5, -1),
            lambda p: p["cases"][0]["timing"][0].__setitem__(6, 1),
            lambda p: p["cases"][0]["timing"][0].__setitem__(7, [1, 1]),
            lambda p: p["cases"][0]["timing"][0].__setitem__(7, [True]),
        ]:
            p = self.timed()
            change(p)
            with self.assertRaises(ValueError):
                self.ingest(p)
        old = self.paired()
        old["cases"][0]["timing"] = self.timed()["cases"][0]["timing"]
        with self.assertRaises(ValueError):
            self.ingest(old)

    def test_deny_confirmation_when_selected_model_drops_an_activation(self):
        for i, case in enumerate(self.timed()["cases"]):
            if case["model"] != 1:
                continue
            p = self.timed()
            p["cases"][i]["timing"][0] = ["pass", 2, 1, 0, 0, .3, 0, [1]]
            with self.assertRaises(ValueError):
                self.ingest(p)
            p["confirmed"] = False
            self.assertEqual(lost_conditions(self.ingest(p)), 1)

    def test_failed_boundary_unobserved_and_never_triggered_are_not_passes(self):
        for result in [["fail", 1, 2, 1, "-0", "-0", 0, [2]],
                       ["open", None, 2, 0, None, 0, 0, [2]],
                       ["untested", 0, 0, 0, 0, None, 1, [0]]]:
            p = self.timed()
            for case in p["cases"]:
                if case["model"] == 0:
                    case["timing"][0] = result
            with self.assertRaises(ValueError):
                self.ingest(p)
            for case in p["cases"]:
                if case["model"] == 0:
                    case["ok"] = False
            d = self.ingest(p)
            self.assertEqual(timing_metrics(d.cases[0])["timing_passed"], 1)

    def challenged(self):
        p = self.paired()
        p["paired"]["objective"] = [1, 1]
        p["checks"].extend([dict(scope=0, reading=2, min=None, max=v, start=i, stop=2)
                            for i, v in enumerate([2, .1])])
        p["conditions"] = [[], []]

        def stress(peak):
            return dict(peak=peak, peakAt=0, tail=.01, tailAt=1, last=.005, signal=0,
                        change=peak, returned=1, inside=False, within=True)

        for c in p["cases"]:
            c["stress"] = stress(2-c["model"])
            c["values"].extend([c["stress"]["peak"], .01])
        attempt = dict(candidate=1, delta=[.8, .6], peak=1, estimated=1, counterexample=False, added=[], warnings=[],
                       replays=[dict(sign=i, stress=stress(1), coarse=stress(1), criteria=True, ok=True,
                                     drift=0, reading=0, shift=0) for i in (1, -1)])
        p.update(format="fabric1.evidence.v6",
                 resilience=dict(start=0, stop=2, at=0, recoverBy=1, dwell=1, limit=2, band=.1, priority="peak",
                                 sources=[[1, 1], [2, 1]], outputs=[[1, 1, 0]], vectors=[[0, 0], [3, 4]],
                                 initial=1, history=[attempt], simulations=26, perRound=18, status="clear",
                                 challenge=dict(probe=.05, tolerance=.01, rounds=1, condition=0)))
        return p

    def test_rejects_resilience_tampering_and_reused_directions(self):
        p = self.challenged()
        self.assertTrue(self.ingest(p).confirmed)
        for change in [
            lambda t, r: t.update(status="exhausted"),
            lambda t, r: t.update(simulations=27),
            lambda t, r: t.update(limit=5),
            lambda t, r: t.update(priority="change"),
            lambda t, r: t.update(vectors=[[0, 0], [-4, -3]]),
            lambda t, r: t.update(vectors=[[0, 0], [0, -3]]),
            lambda t, r: r.update(delta=[.8, 1.]),
            lambda t, r: r.update(peak=.7),
            lambda t, r: r.update(added=[1]),
            lambda t, r: r.update(candidate=0),
            lambda t, r: r.update(counterexample=True),
            lambda t, r: r.update(warnings=["unexpected"]),
            lambda t, r: r.update(warnings=["joint"]),
            lambda t, r: r["replays"][0].update(ok=False),
            lambda t, r: r["replays"][1].update(sign=1),
            lambda t, r: r["replays"][0]["stress"].update(tailAt=.5),
            lambda t, r: r["replays"][0]["coarse"].update(returned=2),
        ]:
            packet = copy.deepcopy(p)
            t = packet["resilience"]
            change(t, t["history"][0])
            with self.assertRaises(ValueError):
                self.ingest(packet)

    def test_validates_stress_at_both_steps_and_never_upgrades_legacy_data(self):
        for change in [
            lambda c: c.update(peak=1),
            lambda c: c.update(peakAt=.5),
            lambda c: c.update(tail=.2),
            lambda c: c.update(inside=True),
            lambda c: c.update(signal=1),
            lambda c: c.update(path="not part of the protocol"),
        ]:
            p = self.challenged()
            change(p["cases"][0]["stress"])
            with self.assertRaises(ValueError):
                self.ingest(p)
        p = self.paired()
        p["cases"][0]["stress"] = self.challenged()["cases"][0]["stress"]
        with self.assertRaises(ValueError):
            self.ingest(p)

    def calibration(self):
        p = self.paired()
        p.update(format="fabric1.evidence.v5",
                 calibration=dict(start=0, stop=2, channels=[[2, 1]], traces=[[[0, 5], [2, 6]], [[0, 4], [2, 5]]]))
        p["paired"]["objective"] = None
        for c in p["cases"]:
            c["predicted"] = [r[1] + (0 if c["model"] else .8) for r in p["calibration"]["traces"][c["condition"]]]
        return p

    def test_calibration_recomputes_metrics_and_rejects_invalid_traces(self):
        p = self.calibration()
        d = self.ingest(p)
        ch = channel_metrics(d.calibration, d.cases[0])
        self.assertAlmostEqual(ch["signal2.bias"], -.8)
        self.assertAlmostEqual(ch["signal2.mae"], .8)
        self.assertAlmostEqual(ch["signal2.rmse"], .8)
        self.assertAlmostEqual(measurement_fit(d.calibration, d.cases[0])["normalized_rmse"], .8)
        for patch in (
            lambda p: p["cases"][0].pop("predicted"),
            lambda p: p["cases"][1].update(predicted=[6, 5, 0]),
            lambda p: p["cases"][1].update(predicted=[5.05, 6]),
            lambda p: p["cases"][1].update(predicted=[17, 6]),
            lambda p: p["calibration"]["traces"][0][1].__setitem__(0, 1.5),
            lambda p: p["calibration"]["traces"][0][1].__setitem__(0, 0),
            lambda p: p["calibration"]["traces"][0][1].append(5),
            lambda p: p["calibration"].update(channels=[[2, 0]]),
            lambda p: p["paired"].update(objective=[0, -1]),
            lambda p: p.update(selected=0),
        ):
            changed = copy.deepcopy(p)
            patch(changed)
            with self.assertRaises(ValueError):
                self.ingest(changed)

    def test_copied_trace_cannot_support_confirmation(self):
        p = self.calibration()
        p["calibration"]["traces"][1] = [[1e-12, 5], [2, 6]]
        for c in p["cases"]:
            if c["condition"]:
                c["predicted"] = [5, 6] if c["model"] else [5.8, 6.8]
        with self.assertRaises(ValueError):
            self.ingest(p)
        p["confirmed"] = False
        self.ingest(p)

    def configured(self):
        p = self.paired()
        p.update(format="fabric1.evidence.v4", architecture=dict(
            total="2", affordable="2", budget=1, complete=True, trials=2, seed=1, priority="performance",
            prices=[1], slots=[dict(scope=1, options=[0])], frontier=[0, 1], riskIndex=None,
            designs=[dict(choices=[0], cost=0, method="base", parents=[], rank="0"),
                     dict(choices=[1], cost=1, method="exact", parents=[], rank="1")]))
        p["paired"].update(baseline=[])
        for model in p["models"]:
            model.update(parameters=[], scopes=[[-1, 2, 0, 0, 0], [0, 1, 0, 0, 1]])
        return p

    def test_joint_choices_require_reproducible_levels_ranks_and_disjoint_conditions(self):
        packet = json.loads(Path(__file__).with_name("examples").joinpath("crane.json").read_text())
        data = self.ingest(packet)
        self.assertTrue(data.confirmed)
        self.assertEqual(data.selected, 17)
        self.assertEqual(data.architecture.frontier, [17, 26])
        for change in [
                lambda p: p.update(format="fabric1.evidence.v4"),
                lambda p: p["architecture"].pop("axes"),
                lambda p: p["architecture"]["axes"][0][1].reverse(),
                lambda p: p["architecture"]["axes"][0][1].append(85),
                lambda p: p["architecture"]["axes"].extend(p["architecture"]["axes"]),
                lambda p: p["architecture"]["designs"][17].update(choices=[1, 2, 1]),
                lambda p: p["architecture"]["designs"][17].update(choices=[1, 2]),
                lambda p: p["architecture"]["designs"][17].update(cost=5),
                lambda p: p["models"][17].update(parameters=[[3, 85]]),
                lambda p: p["models"][17].update(parameters=[]),
                lambda p: p["paired"].update(baseline=[[3, 130]]),
                lambda p: p["conditions"][0].append([3, 85]),
                lambda p: p["architecture"].update(total="9", affordable="9"),
                lambda p: p.update(selected=26)]:
            candidate = copy.deepcopy(packet)
            change(candidate)
            with self.assertRaises(ValueError):
                self.ingest(candidate)

    def test_interventions_exclude_reserved_outcomes_and_omit_unreliable_explanations(self):
        packet = json.loads(Path(__file__).with_name("examples").joinpath("crane.json").read_text())
        data = self.ingest(packet)
        effects = intervention_metrics(data, 17)
        self.assertEqual(effects["combinations_usable"], 8)
        self.assertEqual(effects["combinations_expected"], 8)
        self.assertEqual(effects["attribution_complete"], 1)
        self.assertAlmostEqual(effects["joint_delta"], -.335423, places=5)
        self.assertAlmostEqual(effects["interaction"], -.4343, places=4)
        self.assertAlmostEqual(effects["change1.mean"], .175052, places=5)
        self.assertAlmostEqual(sum(effects[f"change{i}.mean"] for i in range(3)), effects["joint_delta"])
        self.assertTrue(all(effects[f"change{i}.required"] == 1 for i in range(3)))
        for c in data.cases:
            if c.condition >= 2:
                c.values[0] = 100.
        self.assertEqual(intervention_metrics(data, 17), effects)
        next(c for c in data.cases if c.model == 15 and c.phase == "finer").values[0] += 20.
        partial = intervention_metrics(data, 17)
        self.assertEqual(partial["combinations_usable"], 7)
        self.assertNotIn("change2.required", partial)
        self.assertNotIn("change1.mean", partial)
        self.assertNotIn("interaction", partial)

    def test_architecture_recomputes_space_rank_and_frontier(self):
        source = self.configured()
        self.assertTrue(self.ingest(source).confirmed)
        for change in [
                lambda a: a.update(budget=0),
                lambda a: a.update(affordable="3"),
                lambda a: a.update(complete=False),
                lambda a: a.update(frontier=[1]),
                lambda a: a.update(priority="cost"),
                lambda a: a.update(riskIndex=0),
                lambda a: a["designs"][1].update(rank="2"),
                lambda a: a["designs"][1].update(cost=0),
                lambda a: a["designs"][1].update(method="mutation", parents=[0]),
                lambda a: a["designs"][1].update(parents=[0]),
                lambda a: a["designs"][1].update(choices=[0])]:
            p = copy.deepcopy(source)
            change(p["architecture"])
            with self.assertRaises(ValueError):
                self.ingest(p)

    def test_architecture_rejects_unknown_or_reordered_source(self):
        p = self.configured()
        p["models"][1]["scopes"].pop()
        with self.assertRaises(ValueError):
            self.ingest(p)
        p = self.configured()
        p["models"][0]["scopes"][1][4] = 0
        p["models"][0]["scopes"][0][4] = 1
        with self.assertRaises(ValueError):
            self.ingest(p)
        p = self.configured()
        p["models"][0]["scopes"].append([1, 1, 0, 0, 2])
        p["models"][1]["scopes"].append([1, 1, 0, 0, 2])
        p["architecture"].update(slots=[dict(scope=1, options=[0]), dict(scope=2, options=[0])],
                                  total="4", affordable="4", budget=2, complete=False)
        for i, d in enumerate(p["architecture"]["designs"]):
            d.update(choices=[0, i], method="single" if i else "base")
        with self.assertRaises(ValueError):
            self.ingest(p)

    def test_two_steps_rerank_with_held_out_cases(self):
        p = self.paired()
        self.assertTrue(self.ingest(p).confirmed)
        # A worse design baseline is valid. Only its held-out cases are the comparator.
        p["cases"][0].update(values=[8])
        self.assertTrue(self.ingest(p).confirmed)
        p["cases"][0].update(values=[4])
        p["cases"][-1]["events"]["steps"][-1][2] = 1
        with self.assertRaises(ValueError):
            self.ingest(p)
        p.update(confirmed=False)
        p["paired"]["uncertain"] = [0]
        self.assertFalse(self.ingest(p).confirmed)
        p["cases"][-1]["events"]["steps"][-1][2] = 2
        for c in p["cases"]:
            if c["model"] == 0 and c["condition"] == 1:
                c["values"][0] = 7
        p["paired"].update(uncertain=[], regressions=[0])
        self.assertFalse(self.ingest(p).confirmed)
        p["paired"].update(regressions=[])
        with self.assertRaises(ValueError):
            self.ingest(p)

    def test_two_steps_rejects_missing_baseline_unstable_or_wrong_winner(self):
        original = self.paired()
        for change in [
            lambda p: p.update(format="fabric1.evidence.v2"),
            lambda p: p["cases"].pop(),
            lambda p: p["cases"][-1].update(samples=6),
            lambda p: p["cases"][-1].update(values=[8]),
            lambda p: p["cases"][4].update(values=[8]),
            lambda p: p["paired"].update(objective=[0, 1]),
            lambda p: p["paired"].update(objective=[1, 1]),
            lambda p: p["paired"].update(baseline=[]),
            lambda p: p["paired"].update(eventLimit=0),
            lambda p: p["paired"].update(regressions=[0]),
            lambda p: p["paired"].update(uncertain=[0]),
            lambda p: p.update(selected=0, confirmed=False),
            lambda p: p["conditions"].__setitem__(1, [[1, 2]])
        ]:
            p = copy.deepcopy(original)
            change(p)
            with self.subTest(line=change.__code__.co_firstlineno), self.assertRaises(ValueError):
                self.ingest(p)

    def test_numeric_two_step_design(self):
        p = self.paired()
        p.pop("protocol")
        p["paired"].update(eventLimit=p["dt"])
        for case in p["cases"]:
            case.pop("events")
        self.assertTrue(self.ingest(p).confirmed)
        # Marked unstable, the selected design cannot outrank the stable alternative.
        p["cases"][4]["values"] = [5.2]
        p.update(largestDrift=.2/5.2, confirmed=False)
        with self.assertRaises(ValueError):
            self.ingest(p)
        p["paired"].update(driftLimit=.05)
        p.update(confirmed=True)
        self.assertTrue(self.ingest(p).confirmed)

    def test_export_formats(self):
        p = example()
        self.assertTrue(self.ingest(p).confirmed)
        self.assertEqual(len(self.ingest(p).cases), 6)
        p.pop("protocol")
        p["format"] = "fabric1.evidence.v1"
        for case in p["cases"]:
            case.pop("events")
        self.assertTrue(self.ingest(p).confirmed)

    def test_reports_time_drift_and_changed_sequence(self):
        p = example()
        p["cases"][-1]["events"]["steps"][-1][-1] = 1.5
        p["protocol"]["verification"]["maxShift"] = 0.5
        self.assertTrue(self.ingest(p).confirmed)
        p["protocol"]["verification"]["tolerance"] = 0
        with self.assertRaises(ValueError):
            self.ingest(p)
        p["confirmed"] = False
        p["cases"][-1]["events"]["steps"].pop()
        p["cases"][-1]["events"]["misses"] = [1]
        p["cases"][-1]["ok"] = False
        p["protocol"]["verification"].update(sameSequence=False, maxShift=None)
        self.assertFalse(self.ingest(p).confirmed)

    def test_recomputes_cell_outcomes_and_membership(self):
        original = example()
        for change in [
            lambda p: p.update(note="private"),
            lambda p: p.update(conditions=[[], []]),
            lambda p: p["cases"].pop(),
            lambda p: p["cases"].append(p["cases"][0]),
            lambda p: p["cases"][0].update(values=[-1]),
            lambda p: p["cases"][0].update(values=[float("inf")]),
            lambda p: p["cases"][0].update(negativeStocks=1),
            lambda p: p["cases"][0].update(capacity=[[6, 4, 2, 0]]),
            lambda p: p["cases"][0]["events"].update(misses=[1]),
            lambda p: p["cases"][0]["events"].update(violations=1),
            lambda p: p["cases"][0]["events"]["steps"].reverse(),
            lambda p: p["cases"][0]["events"]["steps"].append([2, 1, 2]),
            lambda p: p["cases"][0]["events"]["steps"].append([0, 1, 2.5]),
            lambda p: p["cases"][-1].update(samples=3),
            lambda p: p["cases"][-1].update(values=[6]),
            lambda p: p["cases"][-1]["events"]["steps"].append([0, 1, 2]),
            lambda p: p["cases"][-1]["events"]["steps"][0].__setitem__(2, .25),
            lambda p: p["protocol"].update(expected=[1, 1]),
            lambda p: p["protocol"]["verification"].update(maxShift=.25),
            lambda p: p["protocol"]["verification"].update(complete=False),
            lambda p: p["protocol"]["verification"].update(deadlocks=1),
            lambda p: p["models"][0].update(scopes=[[0, 0, 0, 0, 0]]),
            lambda p: p.update(format="fabric1.evidence.v1"),
        ]:
            p = copy.deepcopy(original)
            change(p)
            with self.subTest(line=change.__code__.co_firstlineno), self.assertRaises(ValueError):
                self.ingest(p)


if __name__ == "__main__":
    main()
