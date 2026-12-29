# Choose experiments

[Try Dispatch handoff](https://docs.admetos.si/pipes/lab#/studio?example=handoff&view=stability&panel=experiments) · [Agent skill](../../src/skills/choose-experiments/SKILL.md) · [Compare responses](response-match.md) · [Plan measurements](decisions.md)

A slow desk and a lower staffing gain can produce very similar changes in backlog. Before buying an extra measurement, ask which competing explanations it will rule out. Several readings from a faulty station may agree with one another and still be wrong.

## Start from the decision

1. In System studio open **Checks → Stability → Compare responses**. Select a timed example, then **Plan experiments**. This transfers one pulse, the observed stock, the proposed changes and the sequence of regimes. Confirm the pulse, minimum holds and tolerance. A small mathematical difference may be too small to measure.
2. The [expanded example](https://docs.admetos.si/pipes/lab#/studio?example=handoff&view=stability&panel=experiments) has five designs. Keep the original and its metered replacement in the standard group. The others have a lower gain, a slower nested pool, or both. A decision between these four groups requires nine pairwise checks.
3. Open **Designs**. Review the registered replacement at `east.pool`, the value of `east.gain` and the stock addresses after installation. Repeated installations elsewhere keep their own settings. A channel may use a different stock path after replacement, with the same declared unit. Confirm that it measures the same physical quantity.
4. Use **Tests** to edit the stimulus, final reading, observation error, visit sequence, station, test cost and shared setup fee. Reuse one station ID for all tests susceptible to the same failure. A reset returns the system to the same experimental condition before each test. Approve the operating envelope separately.
5. Select **Apply tests**. **Plan** looks for a fixed set within budget. **Station key and setup fees** shows which stations participate. Select a pair and expand an observation for its pulse, time, measurement and units. Inspect **All tests** to see whether buying more observations can possibly help.

## Read the dispatch result

| Missing stations | Faulty stations | Separating stations required per pair | Minimum cost in the example |
| ---: | ---: | ---: | ---: |
| 0 | 0 | 1 | 3 credits |
| 1 | 0 | 2 | 7 credits |
| 0 | 1 | 3 | 12 credits |
| 1 | 1 | 4 | No complete plan in the menu |

For one faulty station, the selected tests are **recovery**, **response**, **staffing**, **settle** and **remote**. They cost nine credits. Three setup fees bring the total to twelve. Recovery and response share North. Either may separate a given pair, but together they still count once. Setting the budget to ten covers eight of the nine pairs. Choose **Use 12 credits** to recover full coverage.

Now allow one missing station as well. Compare **reduced / combined** with **All tests**. Three stations separate the two. North can be absent. South can report as reduced and Central as combined. Each explanation then requires just one faulty station. The remaining stations admit common readings. Even an unlimited budget for this menu cannot remove the ambiguity. Try a new station with a different failure mode or change the experiment.

Return to one faulty and zero missing. In **Check readings**, simulate the original. Replace both North readings with 99. The standard group remains the only possible decision. Blank one North reading. The result now uses three of five readings and reports a provisional group because the absent station exceeds the plan's limit. Change the source or reopen a plan to clear the observations. In manual mode, enter final **displacement from the unperturbed baseline**, in the specified units.

## Scope and guarantees

- Use two to eight fixed candidate designs and one to sixteen tests, with up to eight distinct pulse inputs. Each test has one signed stock pulse, one final observed stock and one to twelve permitted visits. Fixed dynamics use one visit called `fixed`. The continuous affine model is the one used by [response comparison](response-match.md). Only displacements are compared. Absolute levels, resets at a handoff and nonlinear feedback require separate evidence.
- For every candidate, compute outward enclosures of the ordered matrix exponentials on the physical and internal state. Widen the final displacement by the declared absolute tolerance. Include both baseline and reading error. Two designs are separated by a test only when the two outer intervals are disjoint. Touching intervals admit a shared reading. Rounding near that threshold can leave the relation unresolved.
- Every separating station must either be missing or contradict at least one of two explanations of a common report. A plan tolerating **f** bad and **m** absent stations therefore needs at least **2f + m + 1** separating stations per cross-group pair. When there are fewer, distribute the differences over missing stations and the two fault allowances. This converse assumes that all modeled station outcomes and errors can be combined independently. Shared infrastructure may invalidate that assumption. Represent shared failure as a single station or use another model.
- The complete subset search includes the empty choice, charges each setup once and checks all combinations, up to 65,536. It maximizes the count of covered pairs, then the sum of each pair's station count capped at the requirement. Ties prefer lower cost, then fewer tests, then the smallest test bit mask in source order. The cost curve shows the cheapest verified way to reach each undominated coverage level. Extra credits may improve partial coverage without changing that level.
- Optimistic treatment of unresolved comparisons gives a lower cost bound. Proved separation gives a feasible price. **Minimum verified** requires equal bounds and a feasible price within budget. **Covered** guarantees separation while a lower price remains possible. **Over budget** means even the lower bound exceeds the budget. **No complete plan** means even the optimistic full menu fails. **Precision limit** calls for better scaling, timing or measurements.
- A single missing reading discards its whole station. Each remaining station contributes at most one conflict per candidate. **Group identified** requires complete coverage and losses within the allowance. It depends on the true design being listed, unchanged across tests, and the error and failure budgets holding. **No design fits** calls for a review of those assumptions. A reading can rule out a listed model without identifying the real cause.

## Save and reproduce

**Export plan** records a `fabric1.diagnosis.v1` file with the system revision, normalized plan, integer interval endpoints, denominator, station masks, budget curve and price bounds. The file excludes observations. **Open plan** recomputes from the exact source, compares every field and independently recounts the search. References detect drift. They confer no access or authority. Treat designs, identifiers, stock names and fees as potentially confidential.

For an agent with `systems:read` and access to `simulate_assembly`, start with the short example.

```json
{"source":"handoff","switching":{"diagnose":"dispatch"}}
```

Retain the returned `expected`. Copy it to `switching.expected` with the original input. Use `switching.show` set to `tests`, `pairs`, `designs` or `curve`. Page with top-level `offset` and `limit`. For a specific gap set `show` to `pair` with its zero-based `pair` number. Add `whole` set to true to inspect the complete menu. Use `audit` for the independent search and `file` for a small record. For a saved system, copy the request from **Assumptions and agent request** and check workspace access.

Use `classify` with an approved `observations` object keyed by selected test ID. Omit missing readings. Agent inputs travel to the server. Keep private measurements in the local browser when transmission is prohibited. No request here actuates equipment, deploys software or changes a project.

## Engineering checks and sources

- `python3 scripts/verify-experiments.py` uses mpmath and an independent closed-form desk model. With the fixed seed it checks 168 menus, 70,556 subsets, 5,195 bounds, 785 ambiguities and 2,526 reports. The TypeScript audit also enumerates subsets independently with per-station counters.
- `lean -DwarningAsError=true kernels/structure/Diagnosis.lean` with Lean 4.37.1 checks the station argument in both directions, a common-band condition and matching price bounds. The proofs cover the stated abstract hypotheses. Testing still has to check the simulator, instrument model, fees, data handling and search implementation.
- [Golovin, Krause and Ray, Near–Optimal Bayesian Active Learning with Noisy Observations](https://arxiv.org/abs/1010.3091) motivates grouping explanations by decision. The experiment planner searches fixed menus with deterministic error bounds. The paper's Bayesian adaptive performance guarantee does not apply.
- [Dietterich and Bakiri, Solving Multiclass Learning Problems via Error-Correcting Output Codes](https://arxiv.org/abs/cs/9501101) motivates the distance criterion. Here a coordinate is an entire station and compatible outcomes can be intervals.
