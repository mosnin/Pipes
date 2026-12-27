# Choose a measurement before choosing an action

[Open the rack](https://docs.admetos.si/pipes/lab#/studio?example=cooling&view=decisions) · [Agent instructions](../../src/skills/plan-measurements/SKILL.md) · [Executable check](../../scripts/verify-decisions.mjs) · [Results](review/decisions.json)

A technician has four plausible cooling models. A power setting that works in one can miss the desired temperature in another. Taking every available measurement costs five credits. Measuring temperature first and selecting a heat measurement based on the result costs at most three. Sometimes one reading is enough.

These are synthetic trials. Credits express the relative cost of obtaining measurements. They do not estimate cash or service usage.

## Reproduce the example

The target is 300.95 to 301.35 K at 0.85 h with an initial temperature of 293.15 K. Each trial restarts the original system at time zero. Every diagnostic test uses 20 kW and a pump setting of 1. The final action is evaluated in a fresh simulation. Applying it to a live rack with residual heat would be a different model.

| Model | Thermal capacity in kWh/K | Transfer in kW/K | Eligible load in kW |
| --- | ---: | ---: | ---: |
| M1 | 0.6 | 2.4 | A1 · 19.9 |
| M2 | 0.8 | 1.6 | A2 · 15.7 |
| M3 | 1 | 1.6 | A3 · 17.2 |
| M4 | 1 | 2.4 | A4 · 22.1 |

| Test | Signal | Time in hours | Absolute tolerance | Credits |
| --- | --- | ---: | ---: | ---: |
| T1 | Outlet temperature | 2 | 1 K | 1 |
| T2 | Removed heat rate | 0.1 | 0.5 kW | 2 |
| T3 | Removed heat rate | 1.7 | 0.25 kW | 2 |

In **Checks → Decisions** inspect the intervals, the action matrix and the branches. Enter 301.5 for T1. Only M1 and M4 remain. A reading of 4.2 for T2 leaves M4 and A4. Reset and try 305 for T1. Now the useful measurement is T3. A reading of 18.68 leaves M3 and A3. A first reading of 303 leaves no model and places the decision on hold. Review the units, trial conditions, provenance and model coverage.

Use **Simulate reading** to rehearse one candidate consistently. Manual entry and synthetic observations are separate sessions. Export the plan before leaving the editor. The unsigned file contains a source digest, specification, readings and an optional synthetic trial index. Replay requires the same system, computes fresh simulations and reconstructs the surviving models from the readings. It checks simulated values against the selected model. A file can be edited. Independently establish the origin, timing and authority of imported measurements.

## Fit, then decide

From [Calibration](calibration.md) include all parameter sets that met the design limits. The planner does not use the independent validation traces to filter this set. The calibrated set may have one, many or no admissible choices. A weak fit, sparse grid or biased selection of candidate models can invalidate an apparent guarantee.

Choose permitted changes separately from unknowns. A world, action or test can override up to 16 constants by full path. Every other value remains as installed. The target and measurement times must fall on the base clock. The model may include nested instances and an optional event scenario. Uncertain constants cannot be controlled by an action or diagnostic test.

The planner checks two resolutions. A configuration must pass all applicable model and scenario checks, stay within the normalized drift and event-shift limits, and, for an action, be inside the target at both steps. An invalid test in any surviving world is unavailable until that world is excluded. A blocked or uncomputable measurement never counts as a way of distinguishing alternatives.

For predictions x and y at the full and half step, let d = |x − y|. The default drift cap is 0.01, relative to the sensor tolerance e or the target half-width. A measurement occupies the closed interval from min(x,y) − e − d to max(x,y) + e + d, padded outward for floating-point arithmetic. Including one additional step difference is an empirical margin. Neither the drift check nor this margin certifies a numerical error bound in an arbitrary system. Target comparisons use the two computed predictions directly.

## Why the policy is exact on its finite table

For a nonempty set S of possible models, let A(S) be the intersection of all their admissible actions. Stop with zero additional cost whenever A(S) is nonempty. This can happen even when the true model remains unknown. Pairwise compatibility does not establish a common action among three or more models.

For a test t, collect every interval endpoint. Sweep in sorted order, including starts before evaluating each endpoint and removing ends afterwards. This enumerates every distinct nonempty survivor set for both open spans and boundary values, including isolated shared points. No midpoint approximation or probability distribution is required.

If a measurement can leave S unchanged, nature can always choose that reading in the worst case. Skip this test at S. Every other usable test strictly reduces S. A test already used cannot distinguish all of its survivors because they share the earlier reading. Caching by S alone is sufficient under these reset and bounded-error assumptions.

```text
C(S) = 0                                                if A(S) is nonempty
C(S) = min over usable tests t of cost(t) + max C(R)    for every possible successor R
C(S) = infinity                                         if no test resolves every branch
```

Ties prefer fewer worst-case steps and then the first test. Priorities minimize guaranteed remaining measurement cost. A jointly chosen fixed panel must be executable in every initial world. It must separate each subset that lacks a common action on at least one selected test. The implementation enumerates all allowed panels by marking the unsuccessful ones and their subsets. The unresolved view removes dispensable models until the remaining obstruction is inclusion-minimal. Several such witnesses may exist.

Bounds are 12 models, 12 available actions and 12 tests. At most 4,095 nonempty model sets and 4,096 panels exist. The simulator separately caps 2 × models × (tests + actions) at 128 runs and enforces its work and sample limits. This solver assumes resettable tests and worst-case readings. For irreversible operations, path-dependent state, correlated errors, expected cost or unmodeled safety conditions, change the model and review process before using results.

## Independent checks

Run `node scripts/verify-decisions.mjs`. Set `INFORMATION_PRO_DIR` to a trusted checkout of Information Pro to repeat the independent checks recorded in the [result](review/decisions.json).

- For the rack, removed heat rate at time t is P × (1 − exp(−G × s × t / C)). Temperature is the initial temperature plus the rate divided by G × s. Here P is load, G transfer, s pump setting and C capacity. Both time steps differ from the exact solution by less than 0.000017 K and 0.000085 kW at the checked points. All 108 center and extreme error combinations across the four worlds reach the correct action within budget.
- A separate enumerator tried every test sequence and fixed panel in 2,048 generated tables with small integer intervals, including individual endpoints. It matched both optimum costs in all cases. Of those, 902 already shared an action, 446 lacked any guarantee, 47 needed adaptation to make the problem solvable, 11 had a lower adaptive cost and 642 had the same positive cost. This distribution describes the generator only.
- Information Pro independently checked 1,719 common-action intersections including all 15 nonempty subsets of the rack. The export groups surviving models in a single observation class, using anonymous indices and permitted actions. It omits settings and observations. This checks action compatibility only. It cannot verify simulated dynamics, the measurement history or permission to operate equipment.

## Research and implementation

[Golovin, Krause and Ray](https://arxiv.org/abs/1010.3091) study sequential selection of expensive noisy tests for a decision. [Braess and Dette](https://arxiv.org/abs/1306.1320) formulate discriminating designs for several competing regressions. These provide the motivation to compare complete decision sets and measure only when a measurement changes a choice. Fabric1 uses a finite minimax recurrence with bounded adversarial measurement error. It makes no claim to their Bayesian or regression-design guarantees.

The [implementation](../../src/domain/studio/decision) keeps the interval planner independent of the simulator, so its inputs, costs, branches and conflicts can be tested separately. The [MCP procedure](../../src/skills/plan-measurements/SKILL.md) requests one step at a time, pins a source and plan digest, and replays a stored calibration before using it. The tool is read-only. Every external decision requires separate authority.
