# Dispatch under uncertain durations

[Try Shift transfer](https://docs.admetos.si/pipes/lab#/studio?example=transfer&view=transition) · [Agent procedure](../../src/skills/test-dispatch-windows/SKILL.md) · [Plan the rounds](transitions.md)

A team can agree on the right changes and still choose the wrong launch times. Start with a checked round order and staffing plan. **Dispatch windows** tests that order on a single clock. Storage, delayed transfers and controller state carry through the handoff.

## Read a timed failure

Two buildings share a store that opens at 40 kWh and must stay between 20 and 60 kWh. The supply is 16 kW. Before the shift change, each building draws 6 kW before hour four and 10 kW after. A completed change swaps those rates. All four static configurations respect the charge limits. The evening team also needs exactly 56 kWh at hour eight.

1. Open **Timeline**. The east job starts at tick 0 and can take one, two or three hours. The west job takes one hour. Start it at tick 4, 5 or 6 after allowing one hour for review. Both jobs must finish by tick 7.
2. Select the third duration set and the first calendar. East finishes at 3 and west at 5. The store gains 12 kWh before the first completion. The buildings then balance the supply until hour five. The next three hours add another 12 kWh. Select **View final target** to read 64 kWh, four above the limit.
3. The responsive rule waits until tick 6 to launch west. It finishes at tick 7. One hour of charging adds 4 kWh to the 52 already stored. Both checks pass with 4 kWh of reserve. Drag the time slider or use the arrow keys to inspect individual half steps.
4. In **Cases**, the blue outline follows the diagonal. Of nine combinations, only three pass. Each column has a solution, but no row passes for every column.
5. In **Decisions**, report the east job taking three ticks. The reviewer finishes at tick 4. The rule recommends a launch at 6. Try **Miss dispatch**. The team must stop and plan again. **Restart** clears the local rehearsal.

| East finishes | Earliest launch after review | Required west launch | West finishes | Stored at hour eight |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 2 | 4 | 5 | 56 kWh |
| 2 | 3 | 5 | 6 | 56 kWh |
| 3 | 4 | 6 | 7 | 56 kWh |

**Try a different information boundary.** In **Windows**, choose **Vary both jobs** and **Check windows**. West can now start as early as 3 and can take one or two hours. Six of 24 cases pass. For the same east duration of three hours, west would have to start at 6 for a one-hour job and at 5 for a two-hour job. The team cannot know that duration at launch. Only hindsight passes. **Remove final target** restores the original windows without the evening requirement. A fixed timetable then passes with a worst finish at 6 and zero spare margin at the limit.

For independent job records, choose **Project**. [Draft a handoff system](handoff-projects.md) from a saved source. Verify the team, published version and workspace before launch. Choose Replay history to check the exported project record and compare the reported endpoint to its modeled value. A simulated history only describes the timing sequence.

## Test your own model

1. Open **System studio → Behavior → Plan changes**. Choose installed parameter paths, a measurement, a direction, a required result and the staffing and dependency rules. Review the chosen grouping, including the weakest partial completion. Open **Dispatch windows** from the result.
2. Tick zero means the model start. Each tick lasts one original integration step. Enter an inclusive range of absolute launch ticks per round. Every job in that round starts together. Give each job a positive, whole number of ticks or an inclusive duration range. Unspecified durations default to one. Durations vary independently.
3. Set the minimum review delay between rounds and the last allowed completion tick. The clock continues after the jobs finish until the end of the model. You can require an additional final value or interval at that time. For measured quantities with uncertainty, use a justified interval. The checks use the entered limits at both resolutions.
4. Check the quoted work before running. The number of cases is the product of all launch and duration range widths. The limit is 4,096 cases and the model study budget still applies. A missed review or deadline rules out a case without a simulation. Every other case attempts the original clock and half step. The displayed run count includes attempted replays. The preliminary round check is separate.
5. Choose **Save windows** to share the clock with the same model and plan. **Load windows** replaces the timing inputs. Check the grouping and source before relying on them. **Export study** includes the evidence and decisions. **Check file** recomputes the current study and compares every field. It cannot establish the identity of whoever sent the file.

A changed setting takes effect on completion. Completions at the same tick apply together before scenario sensors sample. Settings persist at intermediate half steps. The engine rejects shared ownership of a changed parameter and a scenario control. Measurements cover both simulations. A missed system requirement, out-of-limit measurement, missed command or violated final condition rules out a case. A failed calculation, changed event order or excessive relative drift leaves evidence unresolved. The default drift limit is 0.5% for the selected measurement and aligned samples of that path and any final target.

## Decide which information the team may use

| Rule | Information available at launch | Certificate |
| --- | --- | --- |
| Fixed times | The original request | One calendar covers every duration combination |
| After observation | The original request and durations of all earlier completed rounds | Every pair of identical histories makes the same next choice |
| Hindsight only | All durations, including future jobs | A diagnostic upper bound on feasibility |

The solver first finds the earliest guaranteed last completion. It then optimizes the weakest measurement at that common deadline. Minimizing each branch's time in isolation can cost margin elsewhere. When the requirement is a maximum, smaller readings are stronger. When it is a minimum, larger readings are stronger.

A pass needs a complete rule supported by measured cases. A failure needs a counterexample strategy that still wins if all unresolved cases went well. Other results stay open. The engine independently checks the choices for consistent observations in both directions. A rule can pass while unresolved alternatives leave room for a better finish. A failed responsive rule can require a different answering delay for each calendar. Those delays cannot depend on future launches.

**Limits of the analysis.** The grouping, within-round staffing, scenario, installed paths and model seed stay fixed. The solver does not explore different groupings or learn a distribution of delays. It assumes every earlier job duration is reported accurately by review time. The evidence applies to modeled samples. It cannot establish behavior between ticks or certify a physical installation. Check sensor reliability, safe failure, correlated delays and an independent operating procedure before any field use. A chart connects samples for inspection. Long traces preserve the low and high points in each bucket.

## Use a read-only agent

Give the agent only `systems:read` and `check_transition`. The [fleet access guide](fleet-access.md) covers restricted grants. First request the parent plan with `{"source":"transfer","query":{"show":"summary","preset":"transfer"}}`. Pin its `ftr_` result in the outer `expected` field when following a reviewed plan. The sample supplies its own clock.

```json
{
  "source": "transfer",
  "query": {
    "preset": "transfer",
    "show": "timed",
    "timing": {
      "show": "quote",
      "clock": {
        "dispatch": [[0, 0], [4, 6]],
        "duration": {"east.moved": [1, 3], "west.moved": [1, 1]},
        "review": 1,
        "deadline": 7,
        "handoff": {"target": "store", "min": 56, "max": 56}
      }
    }
  }
}
```

For a custom model, keep the same source, specification and round rules throughout. Pass the same clock on every call. The quote includes the budget, the parent digest and the `faq_` request reference. Stop when `runnable` is false. The timing quote computes the parent plan and omits the timed simulations.

- Set `timing.show` to `summary` and `timing.expected` to the request reference. Preserve the returned `fag_` evidence digest for further reads. Each request rechecks its inputs. Ask for only the fields needed.
- For `certificate`, set `game` to `fixed`, `responsive` or `hindsight`. A passing policy maps a duration index to a calendar. A counterpolicy maps a calendar to an answering duration. API indices start at zero. The interface counts calendars and duration sets from one.
- Read `cells`, `calendar` with a `plan` index or `world` with a `world` index. For the failing trace use `{"show":"trace","plan":0,"world":2}` inside timing. Use the outer pagination fields and advance only when `next` appears.
- For `follow`, provide `history` with the evidence digest, `now`, `policy` and `completed`. Start with no completed groups. For each completed group record the issued tick, arrival tick per installed path, review tick and the original [round receipts](transitions.md). **Save simulated history** exports a worked example. Never submit a rehearsal as a real job receipt.
- Stop on a hold. A missed dispatch, different digest, missing observation, unexpected duration, early review or unsuitable reviewer invalidates the recommendation. A due tick is advice. The interface and tool have no dispatch authority. A completed journal says the rounds were reported and reviewed. It does not independently measure the final physical state.

## Sources and verification

- Morris, Muscettola and Vidal, [Dynamic Control of Plans with Temporal Uncertainty](https://ntrs.nasa.gov/citations/20010091013). The distinction between fixed, observation-dependent and fully informed decisions motivates the three games. Fabric1 uses a finite enumeration with a simulation predicate.
- Fox and Long, [PDDL2.1](https://arxiv.org/abs/1106.4561). The separation of starts, ends and simultaneous events informs the completion batches. This engine does not parse PDDL.
- Maler and Nickovic, [Monitoring Temporal Properties of Continuous Signals](https://www-verimag.imag.fr/~maler/Papers/monitor.pdf). The distinction between a sampled trace and a statement about a continuous signal matters for the safety boundary.
- [Nine Lean results](../../kernels/arrival/Dispatch.lean) cover a two-round abstraction, including strict differences between the information rules, observation-consistent certificates, unresolved evidence and an optimization counterexample. They do not certify the numerical solver or the TypeScript implementation.
- Run `node scripts/timing-games.mjs | python3 scripts/challenge-timing.py` to compare the planner with direct policy enumeration. The [independent audit](../../scripts/challenge-timing.py) examines 20,454 finite games and 627,727 policies. It includes 155 cases where responding to earlier observations helps and 353 where only future information suffices.
- [Domain tests](../../tests/unit/studio-arrival.test.ts) and [browser tests](../../tests/e2e/arrival.spec.ts) cover the clock, carryover, diagnostics, report replay and decisions.
