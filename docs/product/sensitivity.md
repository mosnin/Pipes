# Trace a measurement through a nested system

[Open the drivetrain](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=sensitivity) · [Compare two identical tanks](https://docs.admetos.si/pipes/lab#/studio?example=tanks&view=sensitivity) · [Agent skill](../../src/skills/check-sensitivity/SKILL.md) · [Local tracking](../../connectors/mlflow/README.md#sensitivity-reviews)

One change can improve a target and quietly break another one. The drivetrain meets three of four targets before and after the test below. The checks that pass are different.

## Check a proposed gain

1. In **Checks**, select **Peak current**. Clicking the name of any measurement opens its sensitivity review. The separate **Plot** action still opens the time trace. Opening **Sensitivity** directly prioritizes a missed root requirement, then any missed requirement, a root reading and finally the first available reading. Without a saved goal, start with a custom quantity.
2. Select **Instance** and find `control.regulator.kp`. The selected quantity lives in the motor armature. Its peak of 64.019 A exceeds the 56 A limit. The review follows the current through the simulated plant, the speed feedback and the controller.
3. Read the slope and repeat at half the integration step. One unit of proportional gain changes the local estimate by 122.21 A on the original grid and 118.43 A at half step. The two-sided check holds the original grid fixed. Agreement there can coexist with a change in peak time on a finer grid.
4. Enter `-0.08` under **Add to setting** and choose **Test change**. The gain drops from 0.34 to 0.26. The local estimate predicts 54.24 A. Full simulation gives 55.29 A. Select a case to see which measurements were restored, newly missed or still missed. Select **Tracking error** to trace that reading at the base operating point.
5. Keep the original design. A second setting or a different control scheme may be needed. The variant never receives a checked patch.

| Original base grid | Before | After | Requirement | Result |
| --- | ---: | ---: | --- | --- |
| Peak armature current | 64.019 A | 55.292 A | At most 56 A | Restored |
| Mean absolute tracking error, 14 to 19 s | 1.5735 s⁻¹ | 2.1904 s⁻¹ | At most 2 s⁻¹ | Newly missed |
| Checks met | 3 of 4 | 3 of 4 | All four | Held |

The replay tests the original and half step for the base and all three saved scenarios. The model includes saturation and protection logic. These are illustrative simulations without live equipment.

## Test a whole family of installations

Open **Twin balancing tanks**. Select **Definition**, then **Initial volume**. The two tanks share a local setting. **Contributions by copy** shows the installed values, including overrides. A shared change adds the same signed amount to every adjustable copy of that part. It preserves differences between the copies. A driven input belongs to its source and cannot be changed here. The separate library definition stays intact.

The maximum of the common header is 100 m³ at every sample. The first of 321 tied samples is the opening value, so its selected slope is zero. A small decrease leaves that maximum unchanged. A small increase shifts it to a later sample. The two-sided check exposes the disagreement.

Choose **Custom measurement**, select `header`, choose **Final** and keep the full interval. Select **Initial volume** again. The shared slope is about 0.18933. Each tank contributes half. Add `0.25` to each copy and replay both grids. The final header rises to 100.04733 m³. **Apply to draft** changes the open revision. **Undo** recovers both earlier settings. **Save version** explicitly saves to the selected library. In the public sample, export a definition before leaving the tab.

Custom measurements allow an installed numerical path, a statistic and optional time bounds. Use final, change, minimum, maximum, trapezoidal mean or integral. The window must include a sample. The half step may expose additional samples. A custom measurement supplies a quantity to investigate and adds no requirement to the book.

## Read the ranking and time chart

- **Slope** is the derivative of one sampled reading per unit of one setting. It uses the selected branch and exact saved seed. A sign indicates direction, independent of which direction would be preferable.
- **Effect of +1%** multiplies that slope by 1% of the absolute installed value. For a family, use the largest magnitude for every member. Negative settings receive a positive increment. Zero settings have no natural percentage scale. Their raw slope remains available. An integer allocation requires a whole-unit test.
- **Initial state** accounts for stock initializers and the solver’s delay warmup, including initial pipeline contents. Each time column adds contributions from observation and integration steps indexed by their opening samples. Empty leading and trailing intervals are omitted. Up to 32 intervals are displayed. Move with the arrow keys or select a column to inspect its signed parts.
- **Cancellation** separates positive and negative contributions before adding across both copies and time. The cancelled fraction equals one minus the absolute total divided by the sum of the absolute terms. Zero total magnitude has no cancellation signal.
- **Finite changes** compare the left and right slopes at a probe step of `max(scale, 0.0001) × 0.00001` and again at half that amount when the budget permits. A shifted extremum counts as a disagreement. A probe with little signal can be flat or below resolution. Changes in branch, saturation, threshold, table interval or event ordering can invalidate a local estimate.

A test uses additive settings at the installed addresses. Every checked case must meet its saved readings and timing contracts, preserve trigger coverage, respect resource limits and protected stocks, and pass scenario requirements without changing the recorded command, event, step and result sequence relative to its own reference grid. A held result can still be reviewed. A clear result shows the measured outcomes. It does not certify an improvement, stability, safety or behavior outside the tested conditions.

## Work through MCP

Discover `pipes_inspect_assembly` through the Admetos gateway or use direct `inspect_assembly` with `systems:read`. Begin with one simulated assembly ID or an example name. Keep the request inside `structure.sensitivity`. The following example uses a short source alias.

```json
{
  "source": "compute",
  "view": "structure",
  "structure": {
    "sensitivity": {
      "request": { "setting": "pool.base", "change": 0.05 }
    }
  },
  "limit": 4
}
```

This base case rises from 25,200 to 25,560 simulated completions. Omit the change for a read-only local review. Use `target:0` for the first saved measurement, or `target:{"path":"pool.completed","reading":"end"}`. For a shared setting use `together:true`. Omit `setting` to select the first ranked setting when no change is requested.

| `show` | Returned evidence |
| --- | --- |
| `summary` | Reading, setting, copies, direction, half step, cautions and decision |
| `ranking` or `members` | Settings or contributions for one installed family |
| `time` | Initial term, signed time windows, absolute magnitude and gap |
| `checks` or `audit` | One-sided differences or replay counts, source and request |
| `trial` | Paired case readings, passed and tested counts, changes and first blocker |
| `findings` | Individual missed or restored measurements with units and limits. Case numbers begin at zero. |
| `tracking` | A bounded numerical packet for [local MLflow](../../connectors/mlflow/README.md#sensitivity-reviews) |
| `patch` | A checked recipe after a complete passing replay with a matching receipt |

For subsequent pages, keep `request` and add `expected` and `show` beside it. Pass `next` as the outer `offset`. A new change needs a new review. The separate designer calls `save_assembly` with that source and only the returned patch, using `systems:design`. The server reconstructs the proposal, repeats the checks and verifies the expected receipt. Compare the saved ID with `draft`. A receipt identifies evidence. It conveys no authority to publish, run or operate a device.

## Reproduce the numerical checks

Run from the Pipes checkout.

```sh
npx vitest run tests/unit/adjoint*.test.ts
node scripts/verify-adjoint.mjs > comparison.json
lean -DwarningAsError=true kernels/structure/Sensitivity.lean
```

The [comparison script](../../scripts/verify-adjoint.mjs) tests closed-form derivatives of a decaying inventory for both integration methods. It checks each example and each continuous setting using two independent finite perturbations, including zero-effect directions. Integer reservations are counted separately. The first continuous pair per example is also compared with fresh compilation. Disputed and unresolved directions remain visible in the [results](review/sensitivity.json).

The checked run covers 45 systems, 985 settings and 1,172,587 accepted sample values. Every sample replayed exactly. The largest absolute error across 90 closed-form slope checks was below `1.6e-13`. Of the 903 continuous directions, 277 matched, 566 showed zero effect, 23 were below numerical resolution and 37 disagreed. In the last group the extremum moved in 11, nine had tied samples, 16 carried a branch warning and one involved the queue time constant in the regulator. For that last direction the two one-sided slopes straddle the reverse slope. A close central estimate alone does not clear the warning.

The [reverse pass](../../src/domain/studio/adjoint/reverse.ts) differentiates Euler or the actual four-stage Runge–Kutta update along the nominal trajectory. It reuses accepted stocks, checkpoints hidden delay states, and records only one interval of arithmetic at a time. A pipeline tap sends its weight to the accepted input samples used in interpolation. Any normalized replay gap above `1e-10` stops the calculation. Additional limits apply at 200,000 local slots, 8 million arithmetic slots per grid and 2 million history cells, alongside the model and study budgets. An incomplete second grid blocks a checked change.

[Lean 4](../../kernels/structure/Sensitivity.lean) proves the exact rational pairing identity for a finite list of linearized steps, including repeated operands and overwritten registers. It also proves that one increment applied across a family adds the individual effects. It assumes the local rules and their branches. It does not prove the TypeScript implementation or the validity of any physical model.

## Method references

- [Baydin et al., Automatic Differentiation in Machine Learning](https://jmlr.org/papers/v18/17-468.html), section 3.2. Reverse accumulation is useful for one reading and many parameters.
- [Sanz-Serna, Symplectic Runge–Kutta schemes for adjoint equations](https://arxiv.org/abs/1503.04021), section 3.5. The order and coefficients of the discrete stages matter for reverse differentiation.
- [Zhuang et al., Adaptive Checkpoint Adjoint Method](https://arxiv.org/abs/2006.02493). Retaining accepted states lets the reverse pass replay a local step. Fabric1 uses the fixed grid already in the installed model.
- [Ma et al., A Comparison of Automatic Differentiation and Continuous Sensitivity Analysis](https://arxiv.org/abs/1812.01892). Cost depends on problem size and solver. The comparison above records work and discrepancies for the included examples.
