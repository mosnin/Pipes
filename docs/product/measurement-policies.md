# Adaptive control from imperfect readings

[Open Adaptive cooling](https://docs.admetos.si/pipes/lab#/studio?example=adaptive&view=adaptive) · [Operating limits](operating-limits.md) · [Agent instructions](../../src/skills/design-a-measurement-policy/SKILL.md)

Two racks reject heat into one coolant return. One pump controls both. When transfer is poor the racks need more flow. When it is good, the return cannot accept as much heat at once. Even perfect control of the pump cannot find a single setting to cover every combination. What information would let the two racks share it?

Use this check when the equations are known and the input is uncertain. To distinguish competing models or commission independent trials, use [Measurement planning](decisions.md) and [Measurement projects](measurement-projects.md).

## Inspect the policy

In System studio, choose **Checks** and **Adaptive**. Start with **Tree**. This view uses the same declarations as Operating limits. The solver composes them after resolving references, settings and shared quantities across the installed system. Each rack has its own efficiency input, even when both use the same reusable definition.

- Follow the first test. An east reading at or below 0.9 ends the search. Above it the policy needs the west reading too. Inspect a row to see the true inputs that remain possible, which stock or output limits determine the interval and how much tolerance is left.
- In **Readings** enter 0.91 for east, age 0.125 hour. Enter 0.9 for west, age zero. With a refresh horizon of 0.25 hour, just 0.125 hour remains. Requiring 0.126 hour withholds the result. Samples in this panel stay local. Ages must refer to the same decision time.
- Use **Refresh** to test 400 ticks of 0.01 hour. The last passing tick is 1.14 hours. The first failed tick is 1.15 hours. Each tested time gets a fresh tree search. A longer hold widens the regions and cannot help. This monotonicity lets the solver skip intermediate ticks. Recheck the chosen plan and leave time for every delay. A passing tick alone does not establish the maximum in continuous time.
- In **Replay**, compare eight intervals using the original setting and the policy. Start every stock at its upper boundary and hold measured inputs at their first thresholds. The initial fixed pump setting of 1.5 sends the return above 48 kWh. Check **First limit breach** and compare the two integration step sizes. Move through the plot to inspect each change.
- In **Plan**, lower maximum depth to one. No tree remains. Use the displayed conflict as one example, then restore depth two. Test an error, drift, delay or tolerance change only when the new value has a defensible basis.

Keep a reviewed plan in a draft, then use the normal system version controls. This stores the measurement design. It does not install a selected pump command, stream observations or send instructions to equipment. Reopen an exported replay on the exact source version. The replay contains the design and result fingerprint. Fabric1 regenerates the policy and checks both. An ID establishes reproducibility, never authenticity or permission.

## Check the cooling calculation

Write `e` and `w` for the transfer efficiencies and `q` for the pump setting. Each efficiency is in [0.8, 1]. Ambient rise can reach 5.5 K. At the limiting faces the rack heat rates must point inward and the common return can remove at most 58.5 kWh per hour at the highest ambient temperature.

```text
32.4 ≤ 36 e q
15.84 ≤ 18 w q
(36 e + 18 w) q ≤ 58.5
```

Across the full range this requires at least 9/8 and at most 13/12. The two bounds conflict. For a command with tolerance ±0.005, move the lower bound up by 0.005 and the upper bound down by 0.005. Take the exact midpoint only when the resulting interval is nonempty. A displayed approximation can be unusable where the interval is narrow. Recheck any rounding separately.

Absolute sensor error is 0.005. Drift is at most 0.02 per hour. After a quarter hour the radius is 0.01. Each child covers every true value compatible with its reading, including ambiguous values in the overlap. Unmeasured inputs and all stocks keep their declared ranges.

| Measurements | East covered | West covered | Required actual setting before actuator tolerance | Read cost |
| --- | --- | --- | --- | ---: |
| East ≤ 0.9 | 0.8 to 0.91 | 0.8 to 1 | 9/8 to 58.5/50.76 | 2 |
| East > 0.9, west ≤ 0.9 | 0.89 to 1 | 0.8 to 0.91 | 11/10 to 58.5/52.38 | 3 |
| Both > 0.9 | 0.89 to 1 | 0.89 to 1 | 90/89 to 13/12 | 3 |

The middle row is tightest. For a refresh horizon H its upper setting is bounded by `58.5 / (36 + 18 (0.905 + 0.02 H))`. The actuator consumes 0.01 of interval width. This explains why a few extra minutes invalidate the plan even when the two other commands remain feasible.

## What the calculation covers

Use explicit stocks, multi-affine rates and bounded output equations. Each varying quantity must appear at most linearly after substitution. One shared setting is free. A state bound, an initial value and a rate face are distinct requirements. See [Operating limits](operating-limits.md) for the exact corner argument and restrictions on delays, switching, tables and nonlinearities.

A measurement is one cached value of an independent input. For each cut c and radius r, the low child intersects the current true interval with `x ≤ c + r`. The high child intersects it with `x ≥ c − r`. The high test uses a strict reading, with a conservative closed bound on truth. Radius equals absolute error plus drift times the whole horizon. The setting must be valid for all remaining truths for the full hold. Reusing the same reading at later cuts costs nothing. A reading outside the declared input interval expanded only by sensor error is withheld. Time already spent waiting counts against the horizon.

Every terminal region gets its own intersection of exact affine bounds across all installed components. For a feasible region the additional cost is zero. Otherwise, with depth remaining, the solver minimizes the cost of the next reading plus the larger cost of its two children. It then searches again under the root cost budget, minimizing the number of terminal decisions. Allowing both children the entire remaining budget matters. A slightly more expensive branch can simplify the tree without increasing the maximum. Ties use the given sensor and threshold order.

The search supports eight sensors, ten cuts in total, integers from 1 to 100,000 for cost and depth zero to six. It memoizes at most 4,096 distinct regions and stops after 60,000 search visits. Operating checks share a corner and arithmetic budget. A budget error is incomplete analysis. An unresolved completed search means this family has no covering policy. Other instruments, thresholds, state-dependent feedback or a different physical design may still work.

The continuous conclusion assumes bounded drift at all times, an uninterrupted sequence of valid decisions, no unmodeled switch transients, and instantaneous application within tolerance. It does not include quantization, inertia, network faults, hysteresis or the effect of missed refreshes. A zero horizon is instantaneous. If an input changes faster than promised or a reading expires, the analysis withholds its suggestion. A separate engineered fallback is needed.

The finite replay holds the true inputs fixed. Unmeasured inputs stay high. Synthetic sensor errors change sign according to a reflected binary code. Applied settings alternate between the tolerance endpoints. Original and adaptive traces use fourth-order Runge–Kutta with 8 and 16 steps per interval. The period is bounded by the horizon, ten model steps and one eighth of the modeled duration. Both sides of each change are sampled. The chart shows one stock. First breach considers all declared stocks and outputs with a relative numerical tolerance of 1e−9 against the larger of one and the bound magnitudes. The comparison never establishes all-time safety.

## Use through MCP

Start with `simulate_assembly` and `systems:read`. Request `{"source":"adaptive","adaptive":{}}`. Keep the returned expected ID for the reviewed design. The agent [skill](../../src/skills/design-a-measurement-policy/SKILL.md) gives the full sequence including the only allowed revision patch. Use top-level limit and offset on list views. The result is paged and includes `external_action_authorized:false`. The gateway adds the registered product prefix to the tool name.

| adaptive.show | Use |
| --- | --- |
| summary | Check status, source, cost, horizon and number of decisions. |
| sensors, tree, node | Inspect one layer of evidence. Use id r for the root. Append 0 for the low child or 1 for the high child. |
| read | Supply expected, samples and optional hold. Ask for just the next sensor. Stop on hold. |
| duration | Pass grid with tick and count. Inspect last, first and tested points. |
| trace, phases | Compare numerical results. Optional replay fields select path, input and start. |
| file | Retrieve the checked design and replay fingerprint. |

## Evidence

- [Independent Python arithmetic](../../scripts/verify-adaptive.py) checks 2,304 corners over nine regions and enumerates the two-sensor family under 288 combinations. The [comparison](../../tests/unit/adaptive-reference.test.ts) also checks the refresh grid. The [unit suite](../../tests/unit/adaptive.test.ts) checks repeated cuts, equality, extra precision, expiration, invalid plans, numerical replay and stale artifacts.
- [Lean 4](../../kernels/adaptive/Policy.lean) proves interval erosion, the measurement drift allowance and branch coverage by induction. It assumes valid leaf conditions and a common positive integer scale after clearing denominators. It does not verify the TypeScript implementation, the optimizer or the physical model.
- [Cosner et al.](https://arxiv.org/abs/2104.14030) study measurement uncertainty in barrier-function control. Here a rectangular uncertainty set is carried through each test and checked on the declared stock faces. No barrier function is learned.
- [Subramanyam, Gounaris and Wiesemann](https://arxiv.org/abs/1706.07097) analyze finite recourse in robust optimization. Here all admissible settings at a leaf form an interval, with a specific measurement protocol selecting that leaf.
- [Lin et al.](https://proceedings.mlr.press/v119/lin20g.html) study exact sparse decision trees. Here a subproblem is indexed by reading bands, depth and cost allowance. The objective uses worst-case acquisition cost and a continuous feasibility check. There is no training distribution.
