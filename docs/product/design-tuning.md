# Tune a nested design

[Open the crane](https://docs.admetos.si/pipes/lab#/studio?example=crane&view=tuning) · [Packing network](https://docs.admetos.si/pipes/lab#/studio?example=packing&view=tuning) · [Fleet dispatcher](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=tuning) · [Agent procedure](../../src/skills/tune-a-system/SKILL.md)

A cart can reach its target while its load is still moving. A packing station can run faster while the same carrier limits deliveries. The study changes several installed settings together and measures the resulting behavior of the whole system.

## Run a study

1. In **Checks → Tuning**, expand **Settings**. Select up to twelve continuous settings and enter the largest allowed decrease and increase in their own units. The two bounds always start from the original value. An allowance of zero prevents movement in that direction.
2. Select **Targets** to tighten a saved limit or give an unbounded measurement a test limit. The whole study keeps every saved limit. For example, you cannot reduce a missed target by making the requirement easier. Changing a target here does not edit the original model.
3. Select **Cases**. The base and up to four design cases guide the search. Keep up to eight other inputs in reserve. Each case can override up to sixteen installed controls. A case must have a distinct name and set of changes. Separate these inputs from the settings being tuned.
4. Choose **Run search**. Check the largest relative miss, the work used and the disposition of each replay. Open any cell for before and after readings. **Rounds** shows which proposals survived simulation, including joint changes tested on a plateau. A proposed change that still misses a requirement is held.
5. Check the actual list of changed installations. Save the named review before applying changes. On the same system revision, **Check file** repeats the computation and compares the exported content with the new result. The file cannot supply a draft. Editing even a recorded outcome invalidates the review.
6. Choose **Apply to draft** only if the settings are intended. This changes the working copy. The new targets and case inputs belong to the study. Save an explicit version if required. Keep review, release and physical operation separate.

If there is no independent input for a case, remove a tuned setting or narrow a group to one installation. Each design and reserved case represents one simultaneous assignment. Changing its name or rearranging its inputs does not create new evidence.

## Move a failure into the design

A 44 N drive pulls a 12 kg load through a one metre cable. Four nested systems represent the cart, the load and their controller and drive. The plant in this example has a fixed length cable, no hoist, no cable stretch, an idealized point load and simplified damping. The four allowed changes are position gain, cart damping, angle gain and angular rate gain. Only three change in the revised proposal.

| Step | Design cases | Reserved case | What happened |
| --- | --- | --- | --- |
| Original settings | 12 kg | 16 kg | Three of five requirements passed on the base. |
| First search | 12 kg | 16 kg | The base cleared both time steps. Integrated error at full load exceeded 2.9 m·s at both steps. The draft stayed blocked. |
| Second search | 12 and 16 kg | 14 kg | All 30 measured comparisons passed across six replays. The study offered three setting changes. |

Select a failing **Full load** cell and **Use for design**. The earlier failure becomes information the search can use. Choose **Reserve midpoint** and run again. A midpoint is a convenient distinct test. A separately chosen operating condition can provide stronger evidence than interpolation.

The second result used four rounds. Two initial cases, four proposals across those cases and forty reverse passes used 50 work units. The verification reserve added 16 for a total of 66. Check the new setting values before applying them.

| Installed setting | Original | Revised, rounded |
| --- | ---: | ---: |
| `gain` | 85 | 96.8109 |
| `policy.drag` | 118 | 109.9321 |
| `policy.sway` | 0 | 0 |
| `policy.lead` | 0 | 22.8333 |

The [independent replay](review/design-tuning.json) solves the cart and pendulum mass matrix directly and integrates the five states in a separate implementation. It compares 100 readings from the two studies within 8 × 10⁻¹⁵ in their respective units. The next test holds each design fixed and samples a load every 0.0625 kg at steps of 0.05, 0.025, 0.0125 and 0.00625 seconds. All four steps give the same counts.

| Frozen settings | All checks passed from 12 through 16 kg | First sampled miss |
| --- | ---: | ---: |
| Original | 0 of 65 | 12 kg |
| Base only | 25 of 65 | 13.5625 kg |
| Base and full load | 65 of 65 | 16.5 kg |

The last row clears seven more sampled loads above 16 kg and then misses the integrated error limit. These are finite simulations under a single set of assumptions. They establish neither a safe operating envelope nor suitability for operating machinery.

## Find a change when individual slopes are flat

In the packing network, all adjustable copies of `east.pack.limit` share a definition. Selecting **All copies** adds the same amount at each occurrence. This preserves any differences between their starting values. All four stations and the shared carrier participate in the model. Increasing the carrier alone or the stations alone leaves deliveries at 128. The first joint proposal adds 2.5 to each adjustable station and 4 to the carrier. Deliveries rise to 160. Insufficient resources, negative protected stocks, fewer timing triggers or changes to the recorded event sequence can still hold a proposed change.

Compare the [fleet dispatcher](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=tuning). The design case changes one installed queue while the search changes feedback gain. A second queue condition stays outside selection. The [drivetrain](https://docs.admetos.si/pipes/lab#/studio?example=drive&view=tuning) demonstrates an unresolved search within a smaller work allowance. Reaching the work limit leaves open the question of whether a better candidate exists.

## Use the agent interface

Use `inspect_assembly` directly or `pipes_inspect_assembly` through the Admetos gateway with `systems:read`. Keep the source ID, original request and returned `expected` value together. The summary is the default. No grant, address or connection belongs inside the request.

```json
{
  "source": "crane",
  "view": "structure",
  "structure": {
    "tuning": {
      "request": {
        "settings": [
          { "path": "gain", "down": 40, "up": 55 },
          { "path": "policy.drag", "down": 70, "up": 90 },
          { "path": "policy.sway", "down": 0, "up": 260 },
          { "path": "policy.lead", "down": 0, "up": 115 }
        ],
        "design": [{ "name": "Full load", "values": [{ "path": "payload", "value": 16 }] }],
        "reserved": [{ "name": "Intermediate", "values": [{ "path": "payload", "value": 14 }] }]
      }
    }
  },
  "limit": 4
}
```

Set `together:true` on a setting to address the same part of each adjustable installation of its definition. Use `targets:[{"goal":0,"max":2.85}]` to test a stricter maximum on the first reading. The index is zero based. These are explicit changes to the request and require new evidence.

| Question | Set `show` inside `tuning` |
| --- | --- |
| Is there a checked change? | `summary` |
| Which copies change, and by how much? | `settings` |
| Which limits apply and where did the study fail? | `checks`, `cases`, `findings` |
| Why did the system choose this step? | `rounds`, `attempts`, `pressure` |
| How much work was used and what was frozen? | `audit` |
| What data can go to the private tracker? | `tracking` |
| What can a separate designer save? | `patch` |

Use `expected` from the summary beside `request` for each subsequent call. Pass `next` as the outer `offset` for paged results. Request only the needed rows. The server recomputes the finite search when validating a receipt. Page limits reduce response size. They do not reduce the work of reproduction.

For an eligible result, a designer with `systems:design` may send only the same source ID and returned patch to `save_assembly`. The server repeats the study, verifies the receipt and saves a separate version. Compare the returned ID to the reviewed `draft`. Hold on any disagreement. A receipt records a deterministic calculation. It grants no authority.

## How the search spends its budget

Each requirement has one or two sides. Divide the signed distance outside each bound by the larger absolute bound, using the absolute original reading or one for a zero scale. The search minimizes the largest signed relative miss over the design cases. Eligibility always uses the actual readings in their original units.

For each round the solver differentiates up to sixteen stressed measurements, including both sides of a range where needed. Each setting has a dimensionless coordinate scaled by its larger allowed change. The solver limits each move by the remaining allowance and a local radius. It minimizes the largest affine estimate or a floor of −0.005, plus 0.02 times the squared length of the move. The floor encourages a modest margin. It does not change the requested limits.

A nonnegative mixture of rows with unit sum provides a lower bound after minimizing its quadratic cost over the box. The actual maximum of the modeled rows at a feasible step with the same penalty provides an upper bound. The solver transfers weight between active rows and corrects the active mixture. For difficult faces a second search solves the equalities of the tied rows and active walls directly. Both searches must supply the same kind of bound. A relative interval at most 10⁻⁸ at scale one or larger counts as settled for the local model. Missing rows, ties, a changed branch and the iteration limit can make this estimate less useful.

The optimizer replays the full design. It accepts only a strict improvement in the worst miss or a fully passing proposal, with protection checks intact. If that fails, it tries coordinated and individual changes, including deterministic sign patterns. It shrinks the radius after a poor prediction or a rejected move, and may expand it after a strong match. Local intervals cannot certify a global optimum or the nonlinear plant.

The default is twelve rounds with a maximum of 32. A study receives at most 128 work units and at most six million units of underlying sample work. Reserve four for the base at half step and six for each additional case. Verification compares the original and frozen designs with the same inputs. Saved scenarios run after selection. A failure on either time step, any uncomputed case or an inconsistency between installed and override readings prevents application.

## Reproduce the checks

```sh
node scripts/verify-tuning.mjs
node_modules/.bin/vitest run tests/unit/design-tuning.test.ts tests/unit/tuning-tracking.test.ts
lean -j1 -DwarningAsError=true kernels/structure/Tuning.lean
cd connectors/mlflow
python import_tuning.py examples/tuning-crane.json --check
```

The verifier compares the local model against direct enumeration of stationary points, boundary optima and intersections in 16,384 small problems. Another 20,480 problems have known solutions in three to twelve dimensions. They include 357,397 affine terms and 62,679 coordinates on interval endpoints. The verifier independently computes the largest penalized loss at each returned point and minimizes the returned mixture one coordinate at a time. The reported bounds contained every known optimum within the comparison tolerance. The largest excess cost divided by the larger of one and the absolute optimum was below 10⁻⁸ in the higher dimensional tests.

In a five-setting [regression case](../../tests/unit/design-tuning.test.ts), five requirements tie when one setting reaches its lower bound. Transferring weight between two rows at a time stalled. After 24 iterations the solver can now pivot between active constraints. It constructs an orthonormal basis for the equalities and checks the resulting feasible step and nonnegative weights against the same bounds. The remaining uncertainty in this example fell below 10⁻¹². Inspect iterations and pivots separately in **Rounds**.

The [Lean argument](../../kernels/structure/Tuning.lean) checks the lower bound using exact rational arithmetic. It assumes the supplied weights, coordinate conditions and feasibility. It does not check the TypeScript or its floating point behavior.

Keep the named review private. **Metrics JSON** and the agent tracking packet omit paths, labels, identifiers and commands. The [MLflow connector](../../connectors/mlflow/README.md#design-tuning) validates budget accounting, changes between rounds and case totals. It records a parent with histories and one child per case. A local audit checks stored numbers. Reproduce the system in Fabric1 for a design decision.

## Method references

- [Boyd, Sequential convex programming](https://web.stanford.edu/class/ee364b/lectures/seq_slides.pdf) explains the ratio of actual to predicted improvement and updating a trust region.
- [Jaggi, Revisiting Frank-Wolfe](https://proceedings.mlr.press/v28/jaggi13.html) develops a computable gap for conditional-gradient methods. Here the bound concerns a particular local model.
- [Mao and colleagues, Successive convexification of non-convex optimal control problems with state constraints](https://arxiv.org/abs/1701.00558) illustrates the need to revisit a changing dynamics approximation. This discrete study makes no claim to that paper’s convergence guarantees.
