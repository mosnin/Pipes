# Resilience search

[Run the five-design study](https://docs.admetos.si/pipes/lab#/studio?example=supply&view=resilience) · [Operator guide](https://docs.admetos.si/pipes/resilience) · [Agent procedure](../../src/skills/challenge-designs/SKILL.md)

The smallest change that works for a known disturbance can fail under a slightly different disturbance. This study makes the failure reproducible. One nested fulfillment system supplies four installations, three independent parameters, four stocks and three existing measurements. The new criteria measure the distance from fixed targets across all four sites.

## Reproduce the decision

Open Checks → Resilience. In the public example the search runs in the tab. With any other assembly choose **Edit search** or start from **Feedback → Shock response → Compare designs** to reuse a measured mix. Review the targets, clocks and operating settings. The suggested values are starting points, especially for a system with a moving nominal trajectory.

| Design | Store | Depot | Factory | Peak on initial cases | Peak after refinement | Passed design pairs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 3 | 3 | 3 | 6.7843 | 6.7843 | 1 of 5 |
| 1 | 3 | 1.35 | 3 | 3.1108 | 3.1250 | 1 of 5 |
| 2 | 3 | 1.35 | 1.65 | 1.9979 | 2.0082 | 3 of 5 |
| 3 | 1.35 | 1.35 | 3 | 1.6095 | 1.6534 | 5 of 5 |
| 4 | 1.35 | 1.35 | 1.65 | 1.0375 | 1.0674 | 5 of 5 |

The table uses the larger fine-step observation over the applicable design cases. Each pair requires both simulation steps and their comparison to pass. A challenge of the final selection is reported separately.

1. Hold each backlog to a target of 100 items. A change of 10 items contributes one unit of scaled distance. At day 2, test a nominal case and both signs of the original peak direction from [Shock response](transients.md).
2. Limit the distance to 2 from day 2 through day 16. Require a distance at most 0.1 from day 12 through day 16 with a minimum observable dwell of one day. Existing system obligations also apply.
3. Design 2 is the smallest relative change among passing designs. Probe that candidate at the nominal settings. Its own largest sampled local response yields a different direction. Replay the physical shock with both signs. The positive change is approximately 9.278, 3.280, 1.736 and 0.386 items across the four sites. Design 2 reaches 2.00818 on day 4.275. The coarse replay also fails.
4. Add both cases. Every design sees the new pair of shocks at both time steps. Design 3 now wins. A second search against this design peaks at 1.82024 on day 4.05, returning inside the band by day 10.425.
5. Freeze the selection. Test both signs of a reserved shock of 8 items at the depot and 6 at the factory. The baseline peaks at 2.60886 and the selection at 1.51156. Opposite signs count as one direction. The results cannot trigger reselection.
6. Change **Max rounds** to 1 to see a provisional choice held back by a failed challenge. Choose **Use fixed tests** to see why the original three conditions alone would have missed it. Prefer **Lowest peak** to see the effect of a different objective. These are different experiments.

There are 50 design simulations, eight separate validation simulations and 60 runs for the two challenges. The chart makes fresh on-demand replays for inspection. Chart interactions do not alter the archived counts or decision.

## Define the contract

A request follows the [study schema](../../src/domain/studio/study.ts) and [resilience schema](../../src/domain/studio/resilience/spec.ts). Download the original request from the result or edit JSON. All indices on the wire start at zero. The UI starts case numbers at one.

- `axes` holds up to six independently adjustable parameter paths and finite choices. The unchanged assembly is always design 0. Distinct copies of the same definition may have different settings.
- `design` and `validation` contain operating overrides. Their corresponding rows inside `resilience` are physical stock changes in source order. A parameter cannot be a choice and an operating override. A zero vector represents nominal operation.
- Each source is a stock with a path, exact model unit and strictly positive scale. Each watched signal has the same fields plus a fixed target. The model supports up to eight sources and sixteen outputs per search. The lists may differ. Each signal occurs once per list.
- At every sample from `at` onward, calculate the square root of the sum of squared differences from targets divided by the respective scales. The maximum must stay at or below `limit`. The maximum from `recoverBy` to the end must stay at or below `band`. Returning briefly and then leaving the band fails. The measurement window must cover `dwell` after the deadline. Times and units use the assembly clock.
- `priority` is `change`, `peak` or `tail`. Rank on design data at both steps by failed pair count, calculation failures, worst and total violations, normalized shortfall, objective and relative change. Relative change sums the absolute change in each parameter divided by the larger absolute value before and after, with zero cost for unchanged zeros. Candidate order resolves exact ties.
- `challenge` contains a design condition, a maximum of six rounds, probe fraction and tolerance. Omitting this object runs just the fixed cases. An explicit scenario activates its event checks. The contract excludes random forcing, calibration, architecture search, filter synthesis and separate study objectives.

## How the search works

```mermaid
flowchart TD
  A[User or agent request] --> P[Check scales, case families and cost bound]
  P --> G[Compare all candidates on design cases]
  G --> S[Select on design results]
  S --> C[Probe selected response and replay both signs]
  C -->|New failure with budget| G
  C -->|Clear or held| F[Freeze selection and status]
  F --> V[Compare baseline and selection on reserved cases]
  V --> E[Record evidence and review]
  E --> R[Minimum regression test]
  E --> H[Separate human approval]
```

[The response solver](../../src/domain/studio/response/run.ts) estimates a local input to output map at each sample using centered differences. It repeats probes at half the step and half the probe size. The largest sampled singular gain supplies one direction. A zero map still gets a joint replay. The signed runs are checked against the fixed targets at both steps using unrounded outputs. Discrepancies in the controller, probe, resources, numerical resolution and precision are retained. A single failed pair is a counterexample. The search appends only new physical cases at that operating point and recomputes the ranking.

The response estimate measures change from the candidate's own nominal trajectory. Acceptance measures distance from fixed targets. The two can differ. A successful challenge is a bounded falsification attempt. It cannot rule out every nonlinear combination, sequence of changes or unsampled excursion. A fixed study does not perform a challenge. An exhausted budget, repeat without progress, absence of a feasible design or unresolved final warning blocks confirmation.

A family is keyed by effective operating controls and the nonzero physical direction, normalized by its largest signed component and rounded to one part in a billion. Distinct scales and sign reversals of the same displacement repeat the family. The search rejects validation overlap with design cases, the nominal probe, individual source probes and every tested joint direction, even the final passing direction. The ledger also records these exposures across recent experiments on the same source and scenario. A validation failure is evidence. Choose genuinely new conditions for later independent evaluation.

## Cost and verification

For `D` designs, `I` initial design rows, `V` reserved rows and `R` rounds, the worst case consists of

```text
pairs = D * (I + 2 * max(0, R - 1)) + min(2, D) * V
runs  = 2 * pairs + R * probes
```

Probes normally require six baseline and signed joint replays plus six runs per source. For a single source with unit probe size the full probe and signed replay coincide, requiring eight runs altogether. Both clocks, active controller work and the watched signals count toward preflight. The current bounds are 128 simulations, 32 design rows including additions, 32 validation rows and six million sampled values. No worker is dispatched from the public lab.

**Minimum regression test** uses the pass and fail matrix on design pairs. Each case supplies a bit mask of rejected designs. A dynamic program finds a smallest set of cases with the same union of masks, resolving ties by the earliest index sequence. At most 64 pairs imply at least one matrix dimension is at most eight, so there are at most 256 reachable unions. The example has masks `[0,3,3,7,7]`. Case 4 alone rejects designs 0, 1 and 2. The shorter study runs ten simulations. It has no validation and cannot confirm a change.

Download **Lean proof** and run `lean Screen.lean` with Lean 4.37.1. [The generated source](../../src/domain/studio/resilience/proof.ts) includes an induction proof covering every sublist followed by a kernel check of the concrete matrix and selected rows. It establishes sufficiency and minimum cardinality for these failure masks. A different [Pion kernel and Lean proof](../../kernels/resource/README.md) handle integer resource reservations. Neither proof establishes the physical interpretation, input provenance or accuracy of a numerical simulation.

## Agents and operators

Use the [challenge-designs skill](../../src/skills/challenge-designs/SKILL.md) with the studio profile. Read access covers planning, inspection, replay and proof export. Recording and deriving require authorized writes. Use a saved release and keep the idempotency key from planning.

| Operation | Arguments |
| --- | --- |
| Save the example with `save_assembly` | `{"source":"supply"}` |
| Price with `inspect_experiment` | `release`, `view:"plan"`, `spec:{"preset":"supply"}` |
| Record with `run_experiment` | Same `release` and `spec` plus the returned `expected` |
| Inspect with `inspect_experiment` | `study`, `view:"challenges"`, optional round `index` |
| Diagnose a failed pair | `view:"cases"`, candidate and phase, then `view:"resolution"` using its returned index |
| Inspect the regression test | `view:"screen"` for masks and a compact `spec` usable on the same release. `view:"proof"` for Lean source |
| Verify provenance | `view:"spec"` for the original request. `view:"replay"` to recompute the stored decision |
| Save a child | `derive_assembly` with the study after replay. A draft has no deployment authority |

Experiment identity includes the source, workspace, engine and original request. Generated cases stay in the archived result. The Admetos event carries counts and status. The [MLflow connector](../../connectors/mlflow/README.md) accepts the numeric v6 packet and rechecks the history in order. Use **Evidence → Create review system** for a separate review of the selected design, search procedure and reserved tests.

## Independent checks and reading

Run `node scripts/verify-resilience.mjs` from the repository root with Python, NumPy, the pinned Structures Pro checkout and Lean. Set `STRUCTURES_PRO` and `LEAN` to override their locations. The [recorded run](review/resilience.json) covers 24 searches, 1,732 simulations, 1,056 checked trajectories, 444,576 sample points and 2,072 independent minimum-case comparisons using the Structures Pro exact separator. The analytical reference uses the closed-form exponential of a four-stage weighted shift and NumPy SVD. Ten Lean certificates passed. An insufficient and a sufficient but redundant choice were both rejected.

- [Solar-Lezama and colleagues, Combinatorial Sketching for Finite Programs, §5.4](https://people.csail.mit.edu/asolar/papers/asplos06-final.pdf) describes alternating synthesis and verification. Fabric1 uses the counterexample loop with a numerical search over chosen disturbances.
- [Anderson, Doyle, Low and Matni, System Level Synthesis](https://arxiv.org/abs/1904.01634) motivates evaluating closed-loop responses under constraints. This implementation searches finite design choices.
- [Tedrake, Robust Control](https://underactuated.mit.edu/robust.html) discusses uncertainty descriptions and worst-case disturbance performance. A single scaled shock over a finite horizon has a narrower scope.
