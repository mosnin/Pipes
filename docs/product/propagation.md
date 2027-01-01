# Feedback propagation

Two teams send work through a common relay. Each team clears work on its own, yet the combined system can exceed its limits. Open [Rework network](https://docs.admetos.si/pipes/lab#/studio?example=rework&view=stability&panel=propagation) or select **Checks → Stability → Propagation** in an affine system.

## Set the question first

A disturbance is an added rate. A limit is the largest allowed **absolute difference** between the disturbed system and the system running normally from the same initial conditions. Compare the same model with and without the disturbance. Editing a setting can also change its normal trajectory. Simulate its nominal targets separately.

Choose **Edit loads** and specify a nonnegative rate per time unit for each affected state. The rate may change continuously or switch between its positive and negative bounds. Every source may vary independently. Other state rates receive no additional input. An omitted limit leaves the state unmonitored. A limit of zero allows no deviation. Negative deviations might be impossible for physical equipment. Check whether a mathematical counterexample is meaningful for the intended system.

In the example the normal rework simulation already applies the three constant rates. The displayed simulation compares naturally with a zero-work baseline because the equations are linear, initial offsets are zero and the bias vector equals the upper rate vector. This coincidence need not hold in your model.

## Follow a nested return

| State | Added rate in tasks/h | Bound in tasks | Limit | Margin |
|---|---:|---:|---:|---:|
| East intake | 2 | 9.6 | 8 | −1.6 |
| East review | 0 | 7.2 | 6 | −1.2 |
| West intake | 1 | 4.8 | 6 | 1.2 |
| West review | 0 | 3.6 | 4 | 0.4 |
| Shared relay | 0.5 | 5.9 | 5 | −0.9 |

1. Select east intake. The response chart encloses 33 comparison samples and connects them for reading. Drag or arrow through the samples. **Fractions** displays exact interval endpoints. The time brackets below the chart apply to the whole system.
2. Open **Paths**. Of the 9.6 tasks at east intake, its own added rate contributes 44/7, west intake contributes 12/7 and the relay contributes 8/5. The return fraction is 15/22. Closing the return paths multiplies the local response by 22/7.
3. Switch among the contribution matrix, direct rate coefficients and signed equilibrium gain. The column is the originating state and the row is the receiving state. A direct coefficient can be zero even when a source contributes through other subsystems.
4. Choose **Changes**. Reducing relay share from 1 to 8/9 satisfies the five limits. Taking west retries all the way to zero still fails. Each proposed value is checked as its stored decimal. **Preview setting** rebuilds the complete model. Compare the forecast and use the change only if justified.
5. **Export report** saves the model and exact evidence as JSON. Keep the original before making a change. Use **Open report** to recompute it and inspect the result before replacing a draft. A matching identifier does not authenticate the author.

All five limits in this example hold at 5/6 of the original rate vector indefinitely. At full load, the modeled first crossing falls between 16.500563435 and 16.500563439 hours. This precision belongs to the equations. It does not quantify uncertainty in a team's actual workload.

## Interpret the verdict

| Verdict | Evidence |
|---|---|
| Within limits | The upper envelope meets every declared limit for all time. |
| Breach possible | A particular allowed constant rate vector eventually exceeds at least one limit. Other inputs may be safe. |
| Unresolved | The comparison envelope is too high but the constructed input cannot establish a breach. |
| No limits | Bounds are available, with no declared threshold to decide. |
| Nondecaying | A change of signs and an explicit direction establish failure of unforced decay. This alone does not predict a breach from the stated rates. |
| Unproved | Comparison has a nondecaying direction. Cancellations could still stabilize the signed equations. Use [feedback stability](stability.md) on the original system. |

A safe time applies to every admissible rate history. A crossing time above it requires a particular witness. Different states can require different signs. An earliest witness need not identify the only binding state. If no witness exists, the comparison crossing is never presented as an actual failure. For changes between modes, use [regime analysis](switching.md).

## Ask an agent

Load [bound-feedback](../../src/skills/bound-feedback/SKILL.md) with `get_skill` where available. An installation needs to support the propagation query. The discovery manifest alone cannot establish support. With read access, call `inspect_assembly` with the following argument.

```json
{"source":"rework","view":"structure","structure":{"propagation":{}}}
```

Use a saved version for a workspace system. For a system with no plan, set `show` to `coordinates` first. To propose your own plan set `structure.propagation.plan` to an object like the one below. A plan replaces the entire load list and setting ranges. Include the identical plan when requesting details or previewing a change.

```json
{
  "loads": [
    {"state":"east.intake.work","rate":2,"limit":8},
    {"state":"east.review.work","rate":0,"limit":6},
    {"state":"west.intake.work","rate":1,"limit":6},
    {"state":"west.review.work","rate":0,"limit":4},
    {"state":"relay.work","rate":0.5,"limit":5}
  ],
  "options": [{"path":"share","to":0}]
}
```

Start with the summary. Preserve `base` for the original system, `source` for the current result and `expected` for this proof. To inspect evidence, add `expected` to the inner query and use outer `offset` and `limit`. Each page has up to 12 rows. State and option indices start at zero.

| Inner show value | Additional input | Returned evidence |
|---|---|---|
| `states` | None | Rate, bound, constant-load value, limit, margin and return fraction |
| `inputs` | None | Load plan and proposed settings |
| `effects` | `state` | Gains, individual contributions and the target’s constant forcing pattern |
| `trace` | `state` | Time and lower and upper fractions of the comparison peak |
| `options` | None | Threshold, candidate value or a reason the option cannot be used |
| `forecast` | `option` | Bounds at the endpoint and, if available, at the suggested value |
| `proof` | None | Elimination pivots, contraction weights where available and orientation |
| `counter` | None | Failed comparison direction and its initial rate |

Use the summary's `suggestion` as `choice` for a fresh preview. It includes the original evidence identifier and an option index. Omit the outer evidence identifier on this new query. Only the share of the offered range is minimized among verified single-setting choices. Costs, business risk and changes to the nominal trajectory are separate criteria.

With design access, call `save_assembly` with the original `source` and just one `patch.propagation` object. Supply the original `base`, the same `plan` if proposing one, the same `choice` if selecting an option and `checked` equal to the preview's `expected`. The service rechecks the complete candidate and writes a separate draft. A preview, report or saved draft never authorizes execution.

## Calculation and limits

Use up to 96 stock and finite lag states and 12 candidate settings. Apply the same settings throughout. Pipeline history, nonlinear branch changes and nondeterministic agent decisions need separate analysis. Provide fixed settings and explicitly bounded rate changes. All coordinates should use consistent units. A finite material delay contributes inventory stages and an information delay contributes signal stages. These coordinates are distinct even when the enclosing system reuses a definition.

For the deviation equation `x′ = A x + u` with `x(0) = 0` and componentwise `|u| ≤ b`, form M by keeping the diagonal and replacing the other entries with magnitudes. Check the exact inverse `G = (−M)⁻¹ ≥ 0` and the positive vector `w = G 1`. Then `r = G b` bounds the absolute deviation, while `|(−A)⁻¹| b` gives the largest constant-input equilibrium magnitude per state. A consistent diagonal change of signs makes the comparison attainable simultaneously in magnitude. Without that orientation the two bounds can differ.

With `d = max(−Mᵢᵢ)`, the nonnegative operator `P = I + M/d` keeps the sequence `v₀ = 0`, `vₖ₊₁ = P vₖ + b/d` inside the interval from zero to r. The comparison response at elapsed time t is its Poisson average of mean dt. The worker uses outward rounding on a 120-bit fractional grid, encloses the omitted tail with a geometric sum and searches a grid with step `1/(2²⁸ d)` up to `128/d`. Past that horizon a separate contraction estimate may still prove a later crossing. The sample grid is for inspection. Crossing tests evaluate the equations between samples independently.

For a setting changing one rate equation without reversing a link or increasing its magnitude, write `M(t) = M − t eᵢ qᵀ`, where t now means the fraction of the proposed move. The new bound is `r − G eᵢ t (qᵀ r)/(1 + t qᵀ G eᵢ)`. Intersect every threshold in that same t. When a fraction cannot be stored exactly, use a qualifying decimal and verify again. The solver also checks that the offset is unchanged. A failed change can still provide a useful endpoint. It is never offered as a verified fix.

Reports contain the full system. Treat the JSON as workspace data. Keep proofs under 2 MiB and complete reports under 3 MiB. Excess precision, invalid paths, stale previews and unsupported models fail closed. A changed graph may need a new plan.

## Research and verification

- [Dashkovskiy, Rüffer and Wirth](https://arxiv.org/abs/math/0506434) describe stability of interconnected systems through small gain. [Rantzer](https://arxiv.org/abs/1203.0047) gives positive-system stability and gain conditions. Fabric1 uses a positive comparison of the assembled affine dynamics.
- [Fox and Glynn](https://web.stanford.edu/~glynn/papers/1988/FG88.pdf) motivate normalization and explicit Poisson truncation error. This bounded implementation starts at zero and uses a different geometric tail estimate.
- [Lean statements](../../kernels/structure/Propagation.lean) check the comparison recurrence, interval rules, threshold algebra and return identity. The continuous-time identities, compiler and browser remain outside the proof.
- Run `python3 -B scripts/verify-feedback.py` with mpmath for independent rational substitution and high-precision matrix exponential checks. The default is 512 systems. Increase the run with `--cases 4096`.
