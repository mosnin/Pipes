# Joint design

[Move the crane](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=architecture) · [Agent instructions](../../src/skills/compare-joint-designs/SKILL.md) · [Fixed protocol](review/crane-protocol.json) · [Independent check](review/crane-check.json)

A replacement can fail with the installed controller and pass once the controller changes. Searching each subsystem independently can discard a useful combination. In **Checks → Architecture**, compare component choices and shared numeric settings in one study. The same search works with nested models in any domain. Motion replay uses the specific position, angle and force measurements of the overhead crane.

## A decision about a suspended load

Move a point mass 1.6 m in 12 seconds. The drive, mounted inside the gantry, limits the force and adds moving inertia. The controller receives position error, speed, angle and angular rate. It sends the force request back to the gantry. Changing the drive also changes the dynamics the controller must stabilize.

1. Inspect the installed machine. Play the trajectory or drag the time trace. Switch between position, swing angle and drive force. The slider works with the keyboard. The two silhouettes use the same scale and simulation time. The cart and payload symbols are schematic.
2. Leave **Lowest installation cost**, eight cost units and 27 designs in place for the first run. The library has three drives (44, 70 and 110 N) and three controllers. The installed position gain of 85 N/m is always available alongside the two alternatives, 45 and 130.
3. Choose **Search designs**. The comparison screens 12 kg on 1 m of cable and 24 kg on 1.5 m. Each design runs on both cases with RK4 at 50 ms and 25 ms, for 108 screening runs. Freeze the selection. Compare only it and the baseline under 20 kg at 1.25 m and 26 kg at 1.35 m. The complete example takes 116 runs.
4. Inspect the frontier and each detail panel. Choose a reserved case in Motion for design 17. A screening alternative has no reserved motion. Select **Effects** and expand a failed case. Open the design missing that change. Use **Return to selection** to restore the comparison.
5. Export the evidence. Save the source library before applying the result. **Apply selection as draft** installs the new subsystem choices and gain in a separate draft, without the library. Undo restores the previous model.

| Candidate | Drive | Feedback | Gain (N/m) | Cost | Worst tracking error (m·s) | Outcome |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Installed | 44 N | Cart | 85 | 0 | 3.1411 | Fails screening |
| 17 | 70 N | Cart, angle and rate | 130 | 6 | 2.8057 | Selected and confirmed |
| 26 | 110 N | Cart, angle and rate | 130 | 8 | 2.5912 | Screening only |

A passing design must satisfy **all** five limits. The integral of absolute payload error must be at most 2.9 m·s. The peak absolute sway and payload speed limits are 0.2 radians and 1.3 m/s. From 9 to 12 seconds the error must remain within 5 mm and speed within 3 mm/s at the recorded samples. Absolute drive work is reported separately. The two integration steps must also agree within the specified drift tolerance. Out of the 27 designs, two passed screening. Design 17 trades a higher error for two units of installation savings compared with 26.

The public loads have now been examined. Define fresh cases before using further iterations as independent evidence. Values are illustrative. They do not establish equipment safety, account for structural flexibility, certify rigging or guarantee continuous-time constraints.

## Inspect the dependency

A change is required for this pass when the selected design passes the screening pairs and reverting that change alone produces a reliable failure. This is local to the chosen combination. A different controller or a different design may also meet the requirements. Reverting the drive gives design 8, which fails the integral limit on the second load. Reverting the controller gives design 11, which misses the sway, settling, final speed and peak speed limits on the first load. Reverting the gain gives design 15, which misses the integral limit on both loads.

Effects uses only the matched screening cases, including both step sizes. For each changed position or setting, consider the chosen value and its original value. A design using a third value does not belong to this comparison. All eight matched combinations are present here.

* Let `f(S)` be the worst objective reading over both clocks and all screening cases when the changes in S are installed. Minimize uses the largest reading. Maximize uses the smallest. The sign is always new value minus original.
* The combined change is `f(all) − f(empty)`. Interaction subtracts the sum of the individual changes from the combined change. Here the combined change is −0.335423 m·s and interaction is −0.434301 m·s.
* Each average is a Shapley value on this finite table. Average the marginal change over all orders of installation. For a subset of size k that omits this change, its weight is `k! (n−1−k)! / n!`. In position order the effects are −0.32733, +0.17505 and −0.18315 m·s. They sum to the joint change before rounding.
* The controller can worsen tracking on average while still being necessary to satisfy sway and speed limits. A single ranking metric does not define feasibility. No causal claim about real equipment follows from a simulation.

For incomplete tables, inspect the observed removals. Missing measurements and numerical disagreements are unknown. Any such gap suppresses the average contribution and interaction. With no objective, pair outcomes still work. The implementation counts possible combinations with exact integers and only stores those observed.

## Reuse with another system

Follow [Architecture search](architectures.md) to supply variants and non-overlapping positions. Each candidate uses the same measurement contract, state rules and capacity limits. Expose a setting across varying components through a stable input port controlled by a parent. The setting can live inside another nested instance. Add up to six distinct controls, each with 1 to 64 supplied numbers. The search keeps the installed value first and deduplicates levels. Settings cannot belong to a replaceable subtree or double as operating conditions.

Prices apply to installed components, per occurrence. A changed setting counts in the tie breaker but adds no cost. Represent a setting with a real equipment cost as a priced variant. Candidate rank enumerates position indices followed by setting indices in declared order, skipping over-budget designs. The example exhausts the affordable set. For large spaces the solver can use a bounded adaptive sample. The search covers at most 60 proposals and 128 integrations, subject to the model work budget. Do not claim the best possible design from an incomplete sample.

### Agent calls

Use the studio profile with a scoped identity. Create an immutable version using `save_assembly` with `{"source":"crane"}`. A read-only agent can quote work, page existing results and check replay. Writing a study or version needs systems:design.

| Tool | Inputs |
| --- | --- |
| `inspect_experiment` | `{"view":"plan","release":"R","spec":{"preset":"crane"}}` |
| `run_experiment` | `{"release":"R","expected":"P","spec":{"preset":"crane"}}` |
| `inspect_experiment` | `{"study":"S","view":"effects","candidate":17,"limit":3}` |
| `inspect_experiment` | `{"study":"S","view":"cases","index":I}` |
| `inspect_experiment` | `{"study":"S","view":"frontier"}` |
| `inspect_experiment` | `{"study":"S","view":"replay"}` |
| `derive_assembly` | `{"study":"S"}` |

Use R for the release, P for the plan's expected study ID, S for the recorded study ID and I for a numeric `without.failed.index`. The plan quotes a maximum. In the effects response `expected` is the number of matching combinations as a decimal string. The first four failed measurement ordinals are in `criteria`, with the full count in `total`. Additional failure categories appear in `other`. Read the full case for remaining details. Each page includes at most four changes. Use the returned next offset. Omit candidate to inspect the selection.

Use the preset by itself on the unmodified example. To change it, use the explicit request from the fixed protocol against your saved release. Record a new plan. Project review assigns a separate task to check removals, failures and missing combinations before synthesis and human approval. Saving a version does not deploy a machine.

### Reproduce and audit

1. Inspect the coupled equations in [crane.ts](../../src/domain/studio/examples/crane.ts). With cart coordinate x, length L and swing θ, the attachment is at x and the load is at `(x + L sin θ, L cos θ)` in downward coordinates. The horizontal force saturates before a first-order actuator lag. Cart drag and pivot damping dissipate energy.
2. From the repository root run `python3 scripts/verify-crane.py` with NumPy and SciPy. It reads the frozen protocol and [numeric example](../../connectors/mlflow/examples/crane.json). It uses the coupled mass matrix with DOP853, integrates net work independently and samples the result on both grids. The [record](review/crane-check.json) covers all 696 readings, all 580 limit decisions and both frontier designs. The largest discrepancy between mechanical energy and integrated net work was below 2 × 10⁻¹⁰ J in the reference calculation. Agreement at sampled times does not bound behavior between samples.
3. Run `npx vitest run tests/unit/studio-codesign.test.ts`. The tests include alternative held loads, direct averaging over all six installation orders, unreliable and absent trials, zero-cost settings, huge indices and exact replay.
4. Use [the MLflow connector](../../connectors/mlflow/README.md) to validate the v9 evidence packet. It verifies price, rank, level assignment, baseline, paired choice and frontier, then recomputes contributions from numeric rows. The packet contains no system names or equations. Measurements, limits and version fingerprints may still be sensitive. Use a private tracker.

### Design references

* [Docimo et al., integrated design](https://arxiv.org/abs/2010.07415) informed the choice to evaluate plant and feedback together.
* [Gantry crane sway](https://doi.org/10.9790/1684-0123646) informed the physical example. The model, parameter grid and operating cases are illustrative.
* [Lundberg and Lee, A Unified Approach to Interpreting Model Predictions](https://arxiv.org/abs/1705.07874) discusses additive explanations and Shapley values. Fabric1 measures every supported subset directly. No surrogate model or background distribution is used.
