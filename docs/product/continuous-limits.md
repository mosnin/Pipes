# Check continuous limits in a nested system

[Open a rotating instrument](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=continuous&panel=alias) · [Follow the guide](https://docs.admetos.si/pipes/continuous-limits) · [Give an agent the same job](../../src/skills/check-continuous-limits/SKILL.md)

A monitor can report zero on every sample while the machine repeatedly goes outside its operating limits. A second problem occurs when the limit holds today and fails tomorrow. Use **Checks → Continuous** to ask what every permitted initial condition, held value and rate history could do to an installed system through a specified time. Record a separate result for each measured value. Keep the release immutable.

## Experiments to repeat

| System | Change one assumption | What to check |
| --- | --- | --- |
| [Rotating instrument](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=continuous&panel=alias) | Four equal intervals in two turns, then eight | The coarse readings miss the extremes. The first result stays open. Doubling the grid exposes a realizable crossing of 0.96 m/s. |
| Same instrument | Ask for a first window at most 0.015 s wide | The bracket after 1,024 intervals is inside 1.2762–1.2886 s. The analytic crossing at `asin(0.96)` is inside that bracket. |
| [Regional queues](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=continuous&panel=short) | Keep gain 8.926219649139105 and both reporting offsets in [−0.55, 0.25] tasks | Both queues remain below 1.5 tasks through 24 hours. |
| [Same dispatch rule](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=continuous&panel=long) | Extend to 26 hours | A queue can reach at least 1.69779 tasks. Narrow time puts the earliest possible crossing inside 25.1113–25.1368 hours. |
| [Shared signal](https://docs.admetos.si/pipes/lab#/studio?example=regulator&view=continuous&panel=opposite) | Compare opposite signed rates on one signal with independent signals | Identical opposite terms cancel in the aggregate. A small mismatch leaves a residual. Independent disturbances need their own bounds. |
| [Disturbed frames](https://docs.admetos.si/pipes/lab#/studio?example=drift&view=continuous) | Vary the multiplier on all rate channels | Replay above the upper failure threshold and below the lower safe threshold. The intervening range may still need refinement. |

**Interpret a result.** Within limits covers every modeled input and every instant in the finite horizon. A violation comes with a realizable history and at least one reading strictly outside the limit. An open interval means the enclosure reaches past the limit but the solver has no decisive witness there. A confirmed crossing at a later time does not resolve an earlier open interval. The first possible window starts at the earliest unresolved or crossing interval and ends at a confirmed violation. Only use the separate all-time result for a claim beyond the horizon.

**Replay a decision.** Pick one output and one driver. Play its history through *all* outputs. Each output can require a different maximizing history, so combining their separate extrema can describe an impossible state. Inspect starting values, channel levels in chronological order, terminal stocks and the first confirmed reading. A finer replay can detect an earlier violation on that same input. It cannot establish the earliest possible time over all other inputs.

## Conditions and limits

- Resolve the installed hierarchy and its connections. Use 1–40 explicit stocks. The continuous equations, initial conditions and requested outputs must reduce to affine expressions in the remaining variables with a fixed state matrix. Expose any lag as stocks. Hidden subsystems, tables, varying gains, unresolved switches and active nonlinear clamps can prevent a check.
- Set a positive duration up to 1,000,000 in the system clock and 4–4,096 equal intervals in powers of two. The default is 256. Observations include the initial instant. Set lower, upper or both bounds on 1–8 distinct outputs in their declared units.
- `settings` fixes up to 128 controls for this experiment. `inputs` ranges up to 16 independent constants. Each constant has **one** unknown value shared by every downstream use. `starts` adds up to 16 independent stock errors *after* all initial equations have been evaluated. Include a calibration offset as a held input when dependent initialization must see it.
- `rates` contains up to 32 signed stock rates on up to 16 channels. A channel is any measurable signal in [−1, 1]. Its rate is in stock units per clock unit. Reuse a channel name only when the corresponding disturbances share the same time history. Blank names create separate channels by stock. Timing constraints, slew limits and correlations outside this model require separate justification.
- Each pass is bounded at 14 million estimated work units. The refinement sequence has a 28 million unit budget and at most ten doublings. `maxGap` is a request in elapsed clock units. Check the actual bracket and stop reason. Split outputs or shorten the horizon if necessary. Preserve open findings when a budget, precision or model limit prevents a conclusion.

## How the bound is constructed

The [projection](../../src/domain/studio/continuous/model.ts) expands the installed equations and converts the represented decimal values to rational coefficients. For a particular scalar observation write

```text
x' = A x + b + B p + D u(t)        x(0) = a + F p
 y = cᵀ x + d + gᵀ p                p ∈ [−1,1]ᵏ
h(t) = cᵀ exp(t A)                   G(t) = ∫₀ᵗ h(s) ds
```

The box coordinates in `p` include both centered held ranges and centered initial errors. Their midpoints contribute to the fixed terms. Normalize each rate signal independently. For a fixed time the center is `h(t) a + G(t) b + d`. The radius is the sum of

1. `‖h(t) F + G(t) B + gᵀ‖₁` for held quantities. Combine all uses of a symbol before taking its absolute value.
2. `N(t) = Σⱼ ∫₀ᵗ |h(s) Dⱼ| ds` for rate channels. Sum terms driven by the same channel before taking the absolute value.

[Interval arithmetic](../../src/domain/studio/continuous/algebra.ts) uses integer endpoints in units of 2⁻¹²⁸, rounding outwards. Scale the exponential until the infinity norm of the scaled argument is at most 1/4. Bound the degree 28 Taylor remainder by `2/(4²⁹ · 29!)` in that norm. Apply the corresponding integral series and compose both by doubling. Preserve unreachable entries and exactly vanishing powers. Evaluate grid responses using powers of two to avoid thousands of successive roundings. The optional [exact cancellation check](../../src/domain/studio/continuous/filter.ts) tests `cᵀ Aⁱ v = 0` for every integer i from 0 to n−1. Cayley–Hamilton then gives zero response for all time. When exact simplification runs out of budget the ordinary interval calculation remains available.

The [sweep](../../src/domain/studio/continuous/sweep.ts) bounds deviation from each chord by `Δt²/8` times a bound on the absolute second derivative. The [derivative calculation](../../src/domain/studio/continuous/curvature.ts) uses the exponential of the entrywise absolute matrix and, within budget, local Taylor coefficients to tighten that bound. A sign-definite lag response can be integrated directly. Across a possible sign change, bound the integral of the absolute response from above using the chord and its error. The absolute value of the signed integral gives an attainable lower bound using one constant channel level per lag interval. For intermediate times combine the held enclosure with both monotonicity of N and a bound on the Lipschitz constant of its derivative. Keep the tighter valid bound on each side.

The [witness](../../src/domain/studio/continuous/solver.ts) reverses the lag intervals. The contribution at lag s comes from the input at time t−s. A [separate forward replay](../../src/domain/studio/continuous/play.ts) propagates stocks in time order. The [rate multiplier](../../src/domain/studio/continuous/scale.ts) inverts the two upper bounds and a separate witness bound. Read `safeThrough` inclusively and `failsAbove` strictly. Threshold rounding is directional. A missing value can mean an unavailable guarantee. Check the finding at zero before inferring usable headroom.

For [longer times](../../src/domain/studio/continuous/prepare.ts), bound each additional horizon by a block of the absolute response propagated with the entrywise absolute transition matrix. Restrict to the closed set of coordinates influencing the observation. If relevant future contributions vanish, there is no extra radius. Otherwise require contraction in the infinity norm, bound twelve blocks directly and bound the remainder with a geometric series. Failure of this sufficient condition leaves the extension open even for some stable matrices.

## Evidence for people and agents

Use the read-only [skill](../../src/skills/check-continuous-limits/SKILL.md) with `inspect_assembly` or `pipes_inspect_assembly` through the Admetos gateway. Start small.

```json
{"source":"drift","view":"structure","structure":{"continuous":{"case":"alias","refinements":10,"maxGap":0.015}}}
```

Keep the returned source and `expected`. Repeat the same choices with that identifier inside `continuous`. Request `show` set to `passes`, `bounds`, `windows` or `points` only where a decision needs investigation. Use `show:"play"` and `driver:"first"` for a replay, then `series` with `observe` for a related measurement on the same input. Use the returned pagination cursor. A new plan or source requires a new review.

In Record, save the JSON and use **Check file** on the same revision. [Verification](../../src/domain/studio/continuous/record.ts) rebuilds every pass and compares the complete export including trace digests. It rejects altered or stale results, duplicate keys and files over 6 MiB. The digest records reproducibility. It does not authenticate the author. Keep files, CSV traces and identifiers within the approved workspace.

[MLflow](../../connectors/mlflow/README.md) accepts the smaller numerical packet. It omits installed paths and schedules. Thresholds and times can still be confidential. The importer checks packet consistency and stored rows. Recompute the source review to check equations. The following checks use the checkout and a local tracking directory.

```sh
npx vitest run tests/unit/continuous.test.ts
python3 -B scripts/verify-continuous.py
cd connectors/mlflow
python3 import_continuous.py examples/continuous-refined.json --check
python3 import_continuous.py examples/continuous-refined.json --directory ./local
python3 import_continuous.py examples/continuous-refined.json --directory ./local --audit
```

The [independent oracle](../../scripts/verify-continuous.py) requires mpmath and the project's JavaScript dependencies. It compares a family of driven rotations with analytic solutions at 90 decimal digits. A seeded run of 96 cases checked 78,704 points. The first pass gave 38 within limits, 52 violations and 6 unresolved cases. This is regression evidence on that family. Review dimensional consistency, deployment assumptions, actual sensor error, controller limits and physical safety independently before acting on a result.
